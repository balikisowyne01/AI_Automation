from unittest.mock import patch

from fastapi.testclient import TestClient

from api import app
from triage import TicketAnalysis

client = TestClient(app)


def test_health_check() -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_triage_validation_error() -> None:
    response = client.post("/api/v1/triage", json={"message": "hi"})
    assert response.status_code == 422


# Mocking avoids real AI network calls so tests stay fast, free, and deterministic
@patch("api.analyze_customer_message")
def test_triage_high_urgency(mock_analyze) -> None:
    mock_analyze.return_value = TicketAnalysis(
        category="bug",
        urgency="high",
        summary="Checkout returns 500.",
        requires_escalation=True,
    )
    response = client.post("/api/v1/triage", json={"message": "Checkout is broken"})
    body = response.json()
    assert response.status_code == 200
    assert body["auto_escalated"] is True
    assert body["analysis"]["category"] == "bug"