"""
Unified AI document processing pipeline service.

Runs: OCR -> Classification -> Quality -> Similarity -> Anomaly -> Field
Extraction -> Verification recommendation, in one call. Every stage degrades
gracefully; the pipeline never fabricates results and never declares a document
authentic/fake/forged.
"""
import logging
from typing import Any, Dict, List, Optional

from ..utils.classification_rules import DOCUMENT_TYPES
from .anomaly_service import anomaly_service
from .classification_service import classification_service
from .ocr_service import ocr_service
from .quality_service import quality_service
from .similarity_service import similarity_service
from .verification_service import verification_service

logger = logging.getLogger(__name__)


def _embedding_available() -> bool:
    """True ONLY if the sentence-transformers model is truly loaded in memory.
    Never a config flag, never a hardcoded value. Uses the cheap, side-effect
    free reader — this must NOT trigger a load/download inside a health probe."""
    try:
        from .embedding_service import available
        return available()
    except Exception:  # noqa: BLE001
        return False


class PipelineService:
    def __init__(self) -> None:
        # Do NOT hardcode availability here — the REAL state is owned by
        # ocr_service/embedding_service/ollama_client. health() reads them.
        self._ocr_error: Optional[str] = None

    async def process(self, payload: Dict[str, Any]) -> Dict[str, Any]:
        """
        payload: {contentBase64, mimeType, fileName, sha256, documentId, caseId,
                  sensitivity, version, documentNumber, similarityCandidates[]}
        Returns the full advisory pipeline result.
        """
        content = payload.get("contentBase64", "")
        mime = payload.get("mimeType", "")
        file_name = payload.get("fileName", "")
        sha256 = payload.get("sha256", "")
        document_id = payload.get("documentId", "")
        declared_type = payload.get("documentType") or ""
        candidates = payload.get("similarityCandidates") or []

        # ---- Stage 1: OCR ----
        ocr_text = ""
        ocr_confidence = 0.0
        pages: list = []
        ocr_failed = False
        try:
            ocr_result = await ocr_service.process_base64(content, mime, file_name)
            ocr_text = ocr_result.get("text", "")
            ocr_confidence = ocr_result.get("confidence", 0.0)
            pages = ocr_result.get("pages", [])
        except Exception as exc:  # noqa: BLE001
            ocr_failed = True
            self._ocr_error = str(exc)
            logger.warning("OCR stage failed for document %s: %s", document_id, exc)
            # Continue with empty text; classification/quality will reflect that.

        # ---- Stage 2: Classification ----
        classification = classification_service.classify(ocr_text, {"documentType": declared_type})

        # ---- Stage 3: Quality ----
        quality = quality_service.analyze(ocr_text, ocr_confidence, pages, file_name)

        # ---- Stage 4: Similarity (authorized candidates only) ----
        similarity = similarity_service.analyze(sha256, ocr_text, candidates, document_id)

        # ---- Stage 5: Anomaly ----
        anomaly = anomaly_service.analyze(ocr_text, {}, classification, similarity)

        # ---- Stage 6: Field extraction + verification ----
        extracted = verification_service.extract_and_verify(
            ocr_text, ocr_confidence, classification, quality, similarity, anomaly
        )
        # Re-run anomaly with fields now that extraction is available.
        anomaly = anomaly_service.analyze(ocr_text, extracted["fields"], classification, similarity)

        result = {
            "documentId": document_id,
            "ocrText": ocr_text,
            "ocrConfidence": round(ocr_confidence, 4),
            "pages": pages,
            "classification": classification,
            "qualityScore": quality["qualityScore"],
            "qualityIssues": quality["issues"],
            "similarityScore": similarity["similarityScore"],
            "exactDuplicate": similarity.get("exactDuplicate", False),
            "duplicateCandidates": similarity.get("duplicateCandidates", []),
            "anomaly": anomaly,
            "fields": extracted["fields"],
            "verification": extracted["verification"],
            "modelVersion": "ai-pipeline-v1",
            "documentVersion": payload.get("version"),
            "ocrAvailable": not ocr_failed,
            "ocrError": None if not ocr_failed else (self._ocr_error or "OCR_FAILED"),
            "success": True,
        }
        return result

    def health(self) -> Dict[str, bool]:
        from .ollama_client import ollama_client
        from .ocr_service import ocr_service
        from .embedding_service import embed_text
        return {
            "paddleocr": ocr_service.available(),
            "ollama": ollama_client.available(),
            "sentence_transformers": _embedding_available(),
        }


pipeline_service = PipelineService()
