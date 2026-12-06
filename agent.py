from dotenv import load_dotenv
from google import genai
from google.genai import types

# Load GEMINI_API_KEY from .env and initialize the Gemini client
load_dotenv()
client = genai.Client()
MODEL = "gemini-3.5-flash-lite"

SAMPLE_ORDERS = {
    "QDF-8821": {"status": "In Transit", "eta": "Tomorrow by 4:00 PM", "amount_ngn": 45000},
    "QDF-9004": {"status": "Delivered", "eta": "Delivered yesterday", "amount_ngn": 18500},
}


def check_order_status(order_id: str) -> dict:
    """Look up an e-commerce order's delivery status, ETA, and amount by order ID."""
    print(f"[TOOL CALLED] check_order_status(order_id='{order_id}')")
    return SAMPLE_ORDERS.get(order_id.upper(), {"error": "Order not found"})


def run_support_agent(user_question: str) -> str:
    # The SDK inspects the function signature and docstring to generate the tool schema,
    # then automatically executes check_order_status and feeds the result back to Gemini
    response = client.models.generate_content(
        model=MODEL,
        contents=user_question,
        config=types.GenerateContentConfig(
            tools=[check_order_status],
            system_instruction=(
                "You are a helpful e-commerce support agent. "
                "Use your tools whenever a customer asks about an order status."
            ),
            temperature=0.1,
        ),
    )
    return response.text or ""


if __name__ == "__main__":
    for question in [
        "Hi, can you check where my order QDF-8821 is?",
        "What is 2 + 2?",
    ]:
        print(f"Question: {question}")
        print(f"Answer: {run_support_agent(question)}\n")