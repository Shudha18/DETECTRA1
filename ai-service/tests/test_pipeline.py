"""Tests for the unified AI pipeline and its staging services.

Heavy AI components (PaddleOCR, SentenceTransformer, Ollama) are mocked so the
suite runs in CI without a GPU, downloaded models, or an external LLM.
"""
import base64
import sys
import os

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

# ---- Mock expensive AIs before importing services ----
import types


def _make_fake_ocr():
    fake = types.ModuleType("paddleocr")
    recognized = []

    def _fake_page(*, text):
        # returns a list of lists: [ [ [box], (conf, text) ], ...]
        return [[[[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]], (0.95, text)]]

    class FakeOCR:
        def __init__(self, *a, **k):
            self.ocr = lambda img: recognized

        def run(self, img):
            return [ _fake_page(text=line)[0] for line in recognized if line.strip() ] or []

    fake.PaddleOCR = FakeOCR
    sys.modules["paddleocr"] = fake
    return fake


def _make_fake_sentence_transformer():
    fake = types.ModuleType("sentence_transformers")
    class FakeSentenceTransformer:
        def __init__(self, *a, **k):
            pass
        def encode(self, texts, **k):
            import hashlib
            out = []
            for t in texts:
                h = hashlib.sha256((t or "").encode()).digest()
                out.append([float(b) / 255.0 for b in h[:8]])
            return out
    fake.SentenceTransformer = FakeSentenceTransformer
    sys.modules["sentence_transformers"] = fake
    return fake


_make_fake_ocr()
_make_fake_sentence_transformer()


# Ollama: not installed -> ollama_client.available() returns False; requests are no-op.
try:
    import requests  # noqa: F401
except ImportError:
    pass


from app.services.anomaly_service import anomaly_service
from app.services.classification_service import classification_service
from app.services.quality_service import quality_service
from app.services.similarity_service import similarity_service
from app.utils.field_extraction import extract_fields
from app.services.verification_service import verification_service
from app.services.pipeline_service import pipeline_service


SAMPLES = {
    "passport": (
        "REPUBLIC OF TESTLAND PASSPORT\nName: Jane Doe\nDocument No: PAS12345678\n"
        "Date of Birth: 12/05/1990\nIssue Date: 01/01/2023\nExpiry Date: 01/01/2033\n"
        "Issuing Authority: Passport Office\nAddress: 12 Main Street, Testville"
    ),
    "invoice": (
        "Invoice\nInvoice Number: INV-2024-00123\nAccount Number: 9876543210\n"
        "Date: 01/06/2024\nAmount: $1,234.56\n"
    ),
}


def test_classification_identity_document():
    result = classification_service.classify(SAMPLES["passport"], {})
    assert result["documentType"] == "IDENTITY_DOCUMENT"
    assert result["confidence"] > 0.5


def test_classification_fallback_other():
    result = classification_service.classify("nothing to see here", {})
    assert result["documentType"] == "OTHER"


def test_quality_low_text():
    # A blank scanned page with no text should be flagged as low quality.
    result = quality_service.analyze("", 0.0, [{"index": 0, "text": ""}], "scan.png")
    assert result["qualityScore"] <= 40
    issue_types = [i["type"] for i in result["issues"]]
    assert "NO_TEXT_EXTRACTED" in issue_types or "BLANK_PAGE" in issue_types


def test_quality_good_text():
    result = quality_service.analyze(SAMPLES["passport"], 0.9, [{"index": 0}], "passport.png")
    assert result["qualityScore"] >= 70


def test_similarity_exact_duplicate():
    sha = "abc123"
    result = similarity_service.analyze(sha, SAMPLES["passport"], [
        {"documentId": "d1", "sha256": sha, "text": SAMPLES["passport"]},
    ], "current")
    assert result["exactDuplicate"] is True
    assert result["similarityScore"] >= 0.9


def test_similarity_no_candidates():
    result = similarity_service.analyze("sha", SAMPLES["passport"], [], "current")
    assert result["exactDuplicate"] is False
    assert result["duplicateCandidates"] == []


def test_anomaly_low_when_clean():
    result = anomaly_service.analyze(SAMPLES["passport"], {}, {"documentType": "IDENTITY_DOCUMENT"}, {})
    assert result["riskLevel"] in ("LOW", "MEDIUM")


def test_anomaly_date_inconsistency():
    expired = {"issueDate": {"value": "01/01/2030"}, "expiryDate": {"value": "01/01/2020"}}
    result = anomaly_service.analyze(SAMPLES["passport"], expired, {}, {})
    types_ = [i["type"] for i in result["indicators"]]
    assert "DATE_INCONSISTENCY" in types_
    assert result["riskLevel"] in ("MEDIUM", "HIGH")


def test_field_extraction_passport():
    fields = extract_fields(SAMPLES["passport"], "IDENTITY_DOCUMENT")
    assert fields["name"]["value"] == "Jane Doe"
    assert fields["documentNumber"]["value"] == "PAS12345678"


def test_verification_no_issue():
    classification = {"documentType": "IDENTITY_DOCUMENT", "confidence": 0.9}
    quality = {"qualityScore": 90, "issues": []}
    anomaly = {"riskLevel": "LOW", "indicators": [{"type": "NONE", "severity": "LOW"}]}
    out = verification_service.extract_and_verify(
        SAMPLES["passport"], 0.9, classification, quality, {}, anomaly
    )
    assert out["verification"]["recommendation"] == "NO_ISSUE_DETECTED"
    assert out["verification"]["overallRisk"] == "LOW"


def test_verification_never_yields_authentic_label():
    # Guard: the AI result must not contain authenticity claims.
    classification = {"documentType": "IDENTITY_DOCUMENT", "confidence": 0.9}
    quality = {"qualityScore": 90, "issues": []}
    anomaly = {"riskLevel": "LOW", "indicators": [{"type": "NONE", "severity": "LOW"}]}
    out = verification_service.build(
        ocr_text=SAMPLES["passport"], ocr_confidence=0.9, classification=classification,
        quality=quality, similarity={}, anomaly=anomaly, document_type="IDENTITY_DOCUMENT", fields={},
    )
    assert "is_valid" not in out
    assert str(out).lower().find("authentic") == -1
    assert str(out).lower().find("forged") == -1
