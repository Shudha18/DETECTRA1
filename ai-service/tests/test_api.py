"""API-level tests for the AI service using FastAPI TestClient.

Expensive stages (OCR/embeddings/LLM) are monkeypatched so tests are fast and
deterministic, and need no external network access.
"""
import base64
import sys
import os

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi.testclient import TestClient

from app.main import app
from app.services.pipeline_service import pipeline_service


@pytest.fixture(autouse=True)
def _stub_expensive_stages(monkeypatch):
    async def fake_ocr(content, mime, file_name):
        return {
            "text": ("REPUBLIC OF TESTLAND PASSPORT\nName: Jane Doe\n"
                     "Document No: PAS12345678\nDate of Birth: 12/05/1990\n"
                     "Issue Date: 01/01/2023\nExpiry Date: 01/01/2033\n"
                     "Issuing Authority: Passport Office"),
            "confidence": 0.9,
            "pages": [{"index": 0}],
            "blocks": [{"text": "PASSPORT"}],
        }

    from app.services import ocr_service
    async def _pb(content, mime, file_name):
        return await fake_ocr(content, mime, file_name)
    monkeypatch.setattr(ocr_service.ocr_service, "process_base64", _pb)

    from app.services.similarity_service import similarity_service as sim
    monkeypatch.setattr(sim, "_embed", lambda texts: [[0.5] * 8 for _ in texts])

    from app.services import ollama_client
    monkeypatch.setattr(ollama_client.ollama_client, "available", lambda: False)
    monkeypatch.setattr(ollama_client.ollama_client, "chat", lambda *a, **k: None)


client = TestClient(app)


def test_health():
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] in ("ok", "degraded", "unavailable")


def test_process_endpoint_full_pipeline():
    payload = {
        "documentId": "doc-1",
        "mimeType": "image/png",
        "fileName": "passport.png",
        "contentBase64": base64.b64encode(b"some image bytes").decode(),
        "sha256": "abc123",
        "documentType": "IDENTITY_DOCUMENT",
    }
    r = client.post("/api/process", json=payload)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["documentId"] == "doc-1"
    assert body["classification"]["documentType"] == "IDENTITY_DOCUMENT"
    assert "verification" in body
    assert "overallRisk" in body["verification"]
    assert body["success"] is True


def test_process_endpoint_rejects_missing_content():
    r = client.post("/api/process", json={"documentId": "d"})
    assert r.status_code == 422


def test_process_endpoint_result_has_no_authenticity_claim():
    payload = {
        "documentId": "doc-2",
        "mimeType": "image/png",
        "fileName": "scan.png",
        "contentBase64": base64.b64encode(b"x").decode(),
    }
    r = client.post("/api/process", json=payload)
    assert r.status_code == 200
    body = r.json()
    blob = str(body).lower()
    assert "authentic" not in blob
    assert "forged" not in blob
    assert "fake" not in blob
    assert body["verification"]["recommendation"] in (
        "NO_ISSUE_DETECTED", "MANUAL_REVIEW", "CORRECTION_REQUIRED",
    )


def test_classification_endpoint():
    r = client.post("/api/classification", json={"text": "PASSPORT Name: Jane Doe"})
    assert r.status_code == 200
    assert r.json()["documentType"] == "IDENTITY_DOCUMENT"


def test_similarity_endpoint_exact_dup():
    payload = {
        "sha256": "abc",
        "text": "passport text here",
        "documentId": "d",
        "candidates": [{"documentId": "x", "sha256": "abc", "text": "exact"}],
    }
    r = client.post("/api/similarity", json=payload)
    assert r.status_code == 200
    assert r.json()["exactDuplicate"] is True


def test_anomaly_endpoint():
    r = client.post("/api/anomaly", json={"ocrText": "passport"})
    assert r.status_code == 200
    assert "riskLevel" in r.json()


def test_ocr_base64_endpoint():
    payload = {
        "contentBase64": base64.b64encode(b"data").decode(),
        "mimeType": "image/png",
        "fileName": "a.png",
    }
    r = client.post("/api/ocr/base64", json=payload)
    assert r.status_code == 200
    assert "text" in r.json()


def test_verify_endpoint_advisory_no_authenticity_claim():
    payload = {
        "document_data": {
            "text": "PASSPORT Name: Jane Doe Document No: PAS12345678",
            "confidence": 0.9,
            "classification": {"documentType": "IDENTITY_DOCUMENT", "confidence": 0.9, "indicators": []},
            "quality": {"qualityScore": 90, "issues": []},
            "similarity": {},
            "anomaly": {},
        },
        "document_type": "IDENTITY_DOCUMENT",
    }
    r = client.post("/api/verify", json=payload)
    assert r.status_code == 200, r.text
    body = r.json()
    # AI must never declare validity/authenticity.
    assert body["is_valid"] is None
    assert body["recommendation"] in ("NO_ISSUE_DETECTED", "MANUAL_REVIEW", "CORRECTION_REQUIRED")
    blob = str(body).lower()
    assert "authentic" not in blob
    assert "forged" not in blob
    assert "fake" not in blob


def test_quality_endpoint():
    r = client.post("/api/quality", json={
        "ocrText": "Hello world this is a readable document",
        "ocrConfidence": 0.92,
        "pages": [{"blocks": [{"text": "Hello world", "confidence": 0.95}]}],
        "fileName": "sample.png",
    })
    assert r.status_code == 200, r.text
    body = r.json()
    assert "qualityScore" in body
    assert isinstance(body["issues"], list)
    assert 0 <= body["qualityScore"] <= 100


def test_summarize_returns_extractive_when_ollama_unavailable():
    r = client.post("/api/summarize", json={"text": "Alice met Bob on Monday. Bob gave Alice a receipt. The receipt showed a payment of 500 dollars. Alice confirmed the amount."})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["summary"]
    assert body["method"] == "extractive"
    assert body["word_count"] > 0


def test_rag_summarize_answers_query_from_context():
    r = client.post("/api/summarize/rag", json={
        "query": "How much was the payment?",
        "context_chunks": [
            "Alice met Bob on Monday.",
            "The receipt showed a payment of 500 dollars.",
            "Alice confirmed the amount.",
        ],
    })
    assert r.status_code == 200, r.text
    body = r.json()
    assert "500" in body["answer"] or "payment" in body["answer"].lower()
    assert body["method"] == "extractive"
    assert isinstance(body["used_indices"], list)
