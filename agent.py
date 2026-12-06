import os
import uuid
from datetime import datetime, timezone

from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv()

MODEL = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")

SAMPLE_ORDERS = {
    "QDF-8821": {
        "status": "In Transit",
        "eta": "Tomorrow by 4:00 PM",
        "amount_ngn": 45000,
        "city": "Lagos",
    },
    "QDF-9004": {
        "status": "Delivered",
        "eta": "Delivered yesterday",
        "amount_ngn": 18500,
        "city": "Abuja",
    },
}

ESCALATION_TICKETS: list[dict] = []


def _get_client() -> genai.Client:
    if not os.getenv("GEMINI_API_KEY"):
        raise RuntimeError(
            "GEMINI_API_KEY is not configured. Add it to your .env file to enable the Support Agent."
        )
    return genai.Client()


def check_order_status(order_id: str) -> dict:
    """Look up an e-commerce order's delivery status, ETA, and amount by order ID."""
    return SAMPLE_ORDERS.get(order_id.upper(), {"error": "Order not found"})


def check_refund_eligibility(order_id: str, days_since_delivery: int) -> dict:
    """Check whether an order is eligible for a refund under the 7-day return policy."""
    order = SAMPLE_ORDERS.get(order_id.upper())
    if not order:
        return {"eligible": False, "reason": f"Order {order_id.upper()} was not found."}
    if days_since_delivery < 0:
        return {"eligible": False, "reason": "days_since_delivery cannot be negative."}
    if days_since_delivery <= 7:
        return {
            "eligible": True,
            "order_id": order_id.upper(),
            "refundable_amount_ngn": order["amount_ngn"],
            "reason": "Within the 7-day refund window with proof of purchase.",
        }
    return {
        "eligible": False,
        "order_id": order_id.upper(),
        "reason": f"Order was delivered {days_since_delivery} days ago, outside the 7-day refund policy.",
    }


def estimate_delivery_time(city: str) -> dict:
    """Estimate standard delivery duration and fee based on the destination city."""
    normalized = city.strip().lower()
    if "lagos" in normalized:
        return {"city": city, "estimated_window": "24-48 hours", "shipping_fee_ngn": 2500}
    if any(hub in normalized for hub in ("abuja", "port harcourt", "ibadan")):
        return {"city": city, "estimated_window": "2-4 business days", "shipping_fee_ngn": 4500}
    return {"city": city, "estimated_window": "3-5 business days", "shipping_fee_ngn": 6000}


def create_escalation_ticket(order_id: str, reason: str, priority: str = "high") -> dict:
    """Create a human support escalation ticket for complex or urgent customer issues."""
    ticket = {
        "ticket_id": f"ESC-{uuid.uuid4().hex[:6].upper()}",
        "order_id": order_id.upper(),
        "reason": reason,
        "priority": priority.lower(),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    ESCALATION_TICKETS.append(ticket)
    return ticket


AGENT_TOOLS = [
    check_order_status,
    check_refund_eligibility,
    estimate_delivery_time,
    create_escalation_ticket,
]


def get_available_tools() -> list[dict[str, str]]:
    return [
        {
            "name": fn.__name__,
            "description": (fn.__doc__ or "").strip(),
        }
        for fn in AGENT_TOOLS
    ]


def run_support_agent_detailed(user_question: str) -> dict:
    tools_used: list[str] = []

    def _tracked_check_order_status(order_id: str) -> dict:
        """Look up an e-commerce order's delivery status, ETA, and amount by order ID."""
        tools_used.append("check_order_status")
        return check_order_status(order_id)

    def _tracked_check_refund_eligibility(order_id: str, days_since_delivery: int) -> dict:
        """Check whether an order is eligible for a refund under the 7-day return policy."""
        tools_used.append("check_refund_eligibility")
        return check_refund_eligibility(order_id, days_since_delivery)

    def _tracked_estimate_delivery_time(city: str) -> dict:
        """Estimate standard delivery duration and fee based on the destination city."""
        tools_used.append("estimate_delivery_time")
        return estimate_delivery_time(city)

    def _tracked_create_escalation_ticket(
        order_id: str, reason: str, priority: str = "high"
    ) -> dict:
        """Create a human support escalation ticket for complex or urgent customer issues."""
        tools_used.append("create_escalation_ticket")
        return create_escalation_ticket(order_id, reason, priority)

    client = _get_client()
    response = client.models.generate_content(
        model=MODEL,
        contents=user_question,
        config=types.GenerateContentConfig(
            tools=[
                _tracked_check_order_status,
                _tracked_check_refund_eligibility,
                _tracked_estimate_delivery_time,
                _tracked_create_escalation_ticket,
            ],
            system_instruction=(
                "You are a helpful e-commerce support agent. "
                "Use your tools whenever a customer asks about an order status, "
                "refund eligibility, delivery estimates, or needs a human escalation ticket."
            ),
            temperature=0.1,
        ),
    )
    return {
        "answer": response.text or "",
        "tools_used": list(dict.fromkeys(tools_used)),
    }


def run_support_agent(user_question: str) -> str:
    return run_support_agent_detailed(user_question)["answer"]


if __name__ == "__main__":
    for question in [
        "Hi, can you check where my order QDF-8821 is?",
        "What is 2 + 2?",
    ]:
        print(f"Question: {question}")
        print(f"Answer: {run_support_agent(question)}\n")
