"""Live smoke test for the AI service (/api/process pipeline).

Boots the real FastAPI app through an ASGI test client (real routers, schemas,
settings). PaddleOCR / sentence-transformers / Ollama are not installed in the
venv, so OCR and embeddings fall back gracefully — which is exactly the degraded
behaviour the pipeline must handle. Asserts the unified endpoint returns a valid
advisory process result that never claims authenticity.
"""
import base64
import sys
import os

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)

print("== health ==")
r = client.get("/health")
print(r.status_code, r.json())

print("\n== /api/process (degraded OCR fallback) ==")
payload = {
    "documentId": "doc-smoke-1",
    "documentNumber": "DOC-SMOKE-0001",
    "fileName": "passport.png",
    "mimeType": "image/png",
    "contentBase64": base64.b64encode(b"\x89PNG fake image bytes").decode(),
    "sha256": "deadbeef" * 8,
    "documentType": "DOCUMENT_TYPE_FOR_FALLBACK",
    "sensitivity": "NORMAL",
}
r = client.post("/api/process", json=payload)
print("status:", r.status_code)
body = r.json()
assert r.status_code == 200, body
assert body["success"] is True
assert body["documentId"] == "doc-smoke-1"
assert "verification" in body
assert body["verification"]["recommendation"] in (
    "NO_ISSUE_DETECTED", "MANUAL_REVIEW", "CORRECTION_REQUIRED",
)
low = str(body).lower()
assert "authentic" not in low and "forged" not in low and "fake" not in low
print("ocrAvailable:", body["ocrAvailable"])
print("ocrConfidence:", body["ocrConfidence"])
print("classification:", body["classification"]["documentType"], body["classification"]["confidence"])
print("qualityScore:", body["qualityScore"])
print("overallRisk:", body["verification"]["overallRisk"])
print("recommendation:", body["verification"]["recommendation"])
print("anomaly.riskLevel:", body["anomaly"]["riskLevel"])

print("\n== /api/process/health ==")
r = client.get("/api/process/health")
print(r.status_code, r.json())

print("\nSMOKE TEST PASSED")