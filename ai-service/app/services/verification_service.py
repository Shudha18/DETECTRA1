"""
Unified AI verification result builder.

Aggregates OCR, classification, quality, similarity, and anomaly signals into a
single advisory result with an overall risk, confidence, recommendation, and
signal list.

IMPORTANT: this NEVER outputs "AUTHENTIC"/"FAKE"/"FORGED". The final legal /
verification decision is always made by an authorized human officer.
"""
import logging
from typing import Any, Dict, List

from ..utils.field_extraction import extract_fields, fields_for_type, refine_fields_with_llm
from .ollama_client import ollama_client

logger = logging.getLogger(__name__)

RECOMMENDATIONS = [
    "NO_ISSUE_DETECTED",
    "MANUAL_REVIEW",
    "CORRECTION_REQUIRED",
]


class VerificationService:
    def build(
        self,
        *,
        ocr_text: str,
        ocr_confidence: float,
        classification: Dict[str, Any],
        quality: Dict[str, Any],
        similarity: Dict[str, Any],
        anomaly: Dict[str, Any],
        document_type: str,
        fields: Dict[str, Any],
    ) -> Dict[str, Any]:
        signals: List[Dict[str, Any]] = []

        # Signal: OCR quality
        if ocr_confidence is not None:
            sev = self._sev(ocr_confidence, [0.85, 0.6])
            signals.append({"type": "OCR_QUALITY", "severity": sev, "confidence": round(ocr_confidence, 4)})

        # Signal: quality score
        qscore = quality.get("qualityScore")
        if qscore is not None:
            sev = self._sev(qscore / 100.0, [0.8, 0.5])
            signals.append({"type": "DOCUMENT_QUALITY", "severity": sev, "confidence": round(qscore / 100.0, 4)})

        # Signal: classification confidence
        class_conf = classification.get("confidence")
        if class_conf is not None:
            sev = self._sev(class_conf, [0.8, 0.5])
            signals.append({"type": "CLASSIFICATION_CONFIDENCE", "severity": sev, "confidence": round(class_conf, 4)})

        # Signal: anomaly risk
        anomaly_signals = anomaly.get("indicators") or []
        for ind in anomaly_signals:
            if ind.get("type") == "NONE":
                continue
            signals.append({
                "type": ind.get("type", "ANOMALY"),
                "severity": ind.get("severity", "LOW"),
                "confidence": self._severity_conf(ind.get("severity", "LOW")),
            })

        # Signal: similarity
        sim_score = similarity.get("similarityScore", 0.0)
        if similarity.get("exactDuplicate"):
            signals.append({"type": "EXACT_DUPLICATE", "severity": "HIGH", "confidence": 1.0})
        elif sim_score >= 0.9:
            signals.append({"type": "HIGH_SIMILARITY", "severity": "MEDIUM", "confidence": round(sim_score, 4)})

        # Overall risk: the highest non-LOW severity present.
        overall_risk, confidence = self._aggregate(signals)

        # Recommendation.
        recommendation = self._recommend(overall_risk, signals, quality)

        result = {
            "overallRisk": overall_risk,
            "confidence": round(confidence, 4),
            "recommendation": recommendation,
            "signals": signals,
        }
        return result

    @staticmethod
    def _sev(value: float, thresholds: List[float]) -> str:
        # thresholds: [good, medium]
        if value is None:
            return "LOW"
        if value >= thresholds[0]:
            return "LOW"
        if value >= thresholds[1]:
            return "MEDIUM"
        return "HIGH"

    @staticmethod
    def _severity_conf(sev: str) -> float:
        return {"HIGH": 0.5, "MEDIUM": 0.72, "LOW": 0.9}.get(sev, 0.7)

    @staticmethod
    def _aggregate(signals: List[Dict[str, Any]]):
        order = {"LOW": 0, "MEDIUM": 1, "HIGH": 2}
        worst = "LOW"
        confs = []
        for s in signals:
            if order.get(s.get("severity", "LOW"), 0) > order[worst]:
                worst = s.get("severity", "LOW")
            if s.get("confidence") is not None:
                confs.append(s["confidence"])
        # Combine: start at worst severity, scale down confidence by uncertainty.
        confidence = 0.95
        if worst == "HIGH":
            confidence = 0.55
        elif worst == "MEDIUM":
            confidence = 0.72
        if confs:
            confidence = confidence * (0.5 + 0.5 * (sum(confs) / len(confs)))
        return worst, max(0.0, min(1.0, confidence))

    @staticmethod
    def _recommend(overall_risk: str, signals: List[Dict[str, Any]], quality: Dict[str, Any]) -> str:
        qscore = quality.get("qualityScore")
        if overall_risk == "HIGH":
            return "MANUAL_REVIEW"
        if overall_risk == "MEDIUM":
            # If the issue is purely low OCR quality, request correction.
            if qscore is not None and qscore < 45:
                return "CORRECTION_REQUIRED"
            return "MANUAL_REVIEW"
        # LOW risk
        if qscore is not None and qscore < 45:
            return "CORRECTION_REQUIRED"
        if qscore is not None and qscore < 65:
            return "MANUAL_REVIEW"
        return "NO_ISSUE_DETECTED"

    def extract_and_verify(
        self,
        ocr_text: str,
        ocr_confidence: float,
        classification: Dict[str, Any],
        quality: Dict[str, Any],
        similarity: Dict[str, Any],
        anomaly: Dict[str, Any],
    ) -> Dict[str, Any]:
        document_type = classification.get("documentType") or "OTHER"
        fields = extract_fields(ocr_text, document_type)
        # Optional LLM refinement.
        fields = refine_fields_with_llm(ocr_text, fields, document_type)

        verification = self.build(
            ocr_text=ocr_text,
            ocr_confidence=ocr_confidence,
            classification=classification,
            quality=quality,
            similarity=similarity,
            anomaly=anomaly,
            document_type=document_type,
            fields=fields,
        )
        return {"fields": fields, "verification": verification}

    async def verify_document(self, document_data: Dict[str, Any], doc_type: str) -> Dict[str, Any]:
        # Compatibility path used by the legacy /verify endpoint.
        ocr_text = document_data.get("text") or document_data.get("ocrText") or ""
        ocr_confidence = document_data.get("confidence")
        classification = document_data.get("classification") or {"documentType": doc_type, "confidence": 0.5, "indicators": []}
        quality = document_data.get("quality") or {"qualityScore": 80, "issues": []}
        similarity = document_data.get("similarity") or {}
        anomaly = document_data.get("anomaly") or {}
        out = self.extract_and_verify(ocr_text, ocr_confidence, classification, quality, similarity, anomaly)
        return {
            "is_valid": None,  # AI never declares validity
            "confidence": out["verification"]["confidence"],
            "issues": [s["type"] for s in out["verification"]["signals"]],
            "extracted_fields": out["fields"],
            "recommendation": out["verification"]["recommendation"],
            "overallRisk": out["verification"]["overallRisk"],
            "signals": out["verification"]["signals"],
        }


verification_service = VerificationService()
