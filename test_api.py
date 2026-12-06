from unittest.mock import patch

from fastapi.testclient import TestClient

from api import TRIAGE_HISTORY, app
from triage import TicketAnalysis

client = TestClient(app)


def setup_function() -> None:
    TRIAGE_HISTORY.clear()


def test_health_check() -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_system_status() -> None:
    response = client.get("/api/v1/status")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    assert "available_tools" in body
    assert len(body["available_tools"]) >= 4


def test_triage_validation_error() -> None:
    response = client.post("/api/v1/triage", json={"message": "hi"})
    assert response.status_code == 422


@patch("api.analyze_customer_message")
def test_triage_high_urgency(mock_analyze) -> None:
    mock_analyze.return_value = TicketAnalysis(
        category="bug",
        urgency="high",
        summary="Checkout returns 500.",
        requires_escalation=True,
        sentiment="angry",
        confidence=0.96,
        suggested_reply="We are investigating the checkout error immediately.",
        tags=["checkout", "500-error"],
    )
    response = client.post(
        "/api/v1/triage",
        json={"message": "Checkout is broken", "customer_email": "ada@example.com"},
    )
    body = response.json()
    assert response.status_code == 200
    assert body["auto_escalated"] is True
    assert body["analysis"]["category"] == "bug"
    assert body["analysis"]["sentiment"] == "angry"

    analytics = client.get("/api/v1/analytics").json()
    assert analytics["total_triaged"] == 1
    assert analytics["escalated_count"] == 1
    assert analytics["escalation_rate"] == 100.0


@patch("api.analyze_customer_message")
def test_batch_triage(mock_analyze) -> None:
    mock_analyze.side_effect = [
        TicketAnalysis(
            category="billing",
            urgency="high",
            summary="Double charged on card.",
            requires_escalation=True,
        ),
        TicketAnalysis(
            category="feature_request",
            urgency="low",
            summary="Requesting dark mode.",
            requires_escalation=False,
        ),
    ]
    response = client.post(
        "/api/v1/triage/batch",
        json={
            "tickets": [
                {"message": "I was charged twice for my subscription."},
                {"message": "Please add dark mode to the dashboard."},
            ]
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 2
    assert body["escalated_count"] == 1
    assert body["by_category"]["billing"] == 1
    assert body["by_category"]["feature_request"] == 1


def test_knowledge_base_crud() -> None:
    initial = client.get("/api/v1/knowledge-base").json()
    initial_count = initial["total"]

    created = client.post(
        "/api/v1/knowledge-base",
        json={"content": "Express delivery is available for orders placed before 2pm WAT."},
    )
    assert created.status_code == 200
    new_index = created.json()["index"]

    after_add = client.get("/api/v1/knowledge-base").json()
    assert after_add["total"] == initial_count + 1

    deleted = client.delete(f"/api/v1/knowledge-base/{new_index}")
    assert deleted.status_code == 200


@patch("api.run_support_agent_detailed")
def test_agent_endpoint(mock_agent) -> None:
    mock_agent.return_value = {
        "answer": "Order QDF-8821 is In Transit and arrives tomorrow by 4:00 PM.",
        "tools_used": ["check_order_status"],
    }
    response = client.post(
        "/api/v1/agent",
        json={"question": "Where is order QDF-8821?"},
    )
    assert response.status_code == 200
    body = response.json()
    assert "QDF-8821" in body["answer"]
    assert body["tools_used"] == ["check_order_status"]


def test_agent_tools_endpoint() -> None:
    response = client.get("/api/v1/agent/tools")
    assert response.status_code == 200
    names = [t["name"] for t in response.json()["tools"]]
    assert "check_order_status" in names
    assert "check_refund_eligibility" in names
    assert "estimate_delivery_time" in names
    assert "create_escalation_ticket" in names


def test_pdf_upload_rejects_non_pdf() -> None:
    response = client.post(
        "/api/v1/documents/upload",
        files={"file": ("notes.txt", b"hello world", "text/plain")},
    )
    assert response.status_code == 400
