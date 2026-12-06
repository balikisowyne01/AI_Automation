import os
from typing import Literal

from dotenv import load_dotenv
from google import genai
from google.genai import types
from pydantic import BaseModel, Field

load_dotenv()

GENERATION_MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")


def _get_client() -> genai.Client:
    if not os.getenv("GEMINI_API_KEY"):
        raise RuntimeError(
            "GEMINI_API_KEY is not configured. Add it to your .env file to enable AI triage."
        )
    return genai.Client()


class TicketAnalysis(BaseModel):
    category: Literal["billing", "bug", "feature_request", "account"] = Field(
        description="Primary support topic"
    )
    urgency: Literal["low", "medium", "high"] = Field(
        description="How fast a human or workflow must respond"
    )
    summary: str = Field(description="One-sentence summary of the ticket")
    requires_escalation: bool = Field(
        description="True when urgency is high or account/billing access is blocked"
    )
    sentiment: Literal["positive", "neutral", "frustrated", "angry"] = Field(
        default="neutral",
        description="Detected emotional tone of the customer message",
    )
    confidence: float = Field(
        default=0.9,
        ge=0.0,
        le=1.0,
        description="Model confidence score between 0.0 and 1.0",
    )
    suggested_reply: str = Field(
        default="",
        description="Concise, empathetic draft reply a support agent can send to the customer",
    )
    tags: list[str] = Field(
        default_factory=list,
        description="Up to 4 short lowercase keyword tags describing the issue",
    )


def analyze_customer_message(ticket_text: str) -> TicketAnalysis:
    client = _get_client()
    response = client.models.generate_content(
        model=GENERATION_MODEL,
        contents=(
            "Triage this customer support ticket. Classify its category, urgency, "
            "sentiment, confidence (0-1), tags (up to 4 short keywords), whether it "
            "requires escalation, provide a one-sentence summary, and draft a concise, "
            "helpful suggested_reply.\n\n"
            f"Ticket:\n{ticket_text}"
        ),
        config=types.GenerateContentConfig(
            response_mime_type="application/json",
            response_schema=TicketAnalysis,
            temperature=0.1,
        ),
    )
    return TicketAnalysis.model_validate_json(response.text)


if __name__ == "__main__":
    sample_ticket = "Checkout fails with 500 error for all customers since 5:00 PM."
    result = analyze_customer_message(sample_ticket)
    print(result.model_dump_json(indent=2))
    if result.urgency == "high":
        print("ALERT: Trigger high-priority escalation workflow.")
