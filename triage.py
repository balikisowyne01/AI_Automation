from typing import Literal  # Allows restricting fields to exact allowed string values
from dotenv import load_dotenv  # Loads environment variables from a .env file
from google import genai  # Official Google GenAI SDK client
from google.genai import types  # Configuration and schema types for GenAI calls
from pydantic import BaseModel, Field  # Used to define structured output models

load_dotenv()  # Reads GEMINI_API_KEY from .env into the environment


class TicketAnalysis(BaseModel):  # Defines the expected JSON structure for a triaged ticket
    category: Literal["billing", "bug", "feature_request", "account"] = Field(
        description="Primary support topic"
    )  # Restricts topic to one of four categories
    urgency: Literal["low", "medium", "high"] = Field(
        description="How fast a human or workflow must respond"
    )  # Restricts urgency level to low, medium, or high
    summary: str = Field(
        description="One-sentence summary of the ticket"
    )  # Short plain-text summary of the issue
    requires_escalation: bool = Field(
        description="True when urgency is high or account/billing access is blocked"
    )  # Boolean flag for escalation routing


def analyze_customer_message(ticket_text: str) -> TicketAnalysis:  # Triages a raw ticket string
    client = genai.Client()  # Initializes the client using GEMINI_API_KEY
    response = client.models.generate_content(  # Requests structured output from Gemini
        model="gemini-3.5-flash-lite",  # Target Gemini model
        contents=f"Triage this support ticket:\n{ticket_text}",  # Prompt containing ticket text
        config=types.GenerateContentConfig(  # Enforces JSON matching TicketAnalysis
            response_mime_type="application/json",
            response_schema=TicketAnalysis,
            temperature=0.1,
        ),
    )
    return TicketAnalysis.model_validate_json(response.text)  # Parses and validates JSON


if __name__ == "__main__":  # Runs sample check when executing triage.py directly
    sample_ticket = "Checkout fails with 500 error for all customers since 5:00 PM."  # Test input
    result = analyze_customer_message(sample_ticket)  # Analyzes the sample ticket
    print(result.model_dump_json(indent=2))  # Pretty-prints the validated JSON result
    if result.urgency == "high":  # Checks if high urgency requires an alert
        print("ALERT: Trigger high-priority escalation workflow.")  # Prints escalation alert