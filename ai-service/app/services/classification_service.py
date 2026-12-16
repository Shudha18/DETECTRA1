"""
Document classification service.

Combines deterministic keyword analysis with optional local LLM (Ollama)
assistance. The result is advisory — classification is NOT a legal decision.
"""
import logging
from typing import Any, Dict

from ..utils.classification_rules import classify_by_keywords, normalize_type
from .ollama_client import ollama_client

logger = logging.getLogger(__name__)


class ClassificationService:
    def classify(self, text: str, metadata: Dict[str, Any] = None) -> Dict[str, Any]:
        metadata = metadata or {}
        rule_result = classify_by_keywords(text)

        doc_type = rule_result["documentType"]
        confidence = rule_result["confidence"]
        indicators = list(rule_result["indicators"])

        # Factor in the user-declared document type when present (weak prior).
        user_type = metadata.get("documentType")
        if user_type:
            norm = normalize_type(user_type)
            if norm != "OTHER":
                indicators.append(f"upload metadata indicates {norm}")
                # Slight boost if the user's declared type agrees.
                if norm == doc_type:
                    confidence = min(1.0, confidence + 0.05)

        # Optional LLM assistance (degraded gracefully when Ollama is down).
        llm_result = ollama_client.classify_assistance(text, [])
        if not llm_result:
            llm_result = ollama_client.classify_assistance(
                text, ["LEGAL_DOCUMENT", "MEDICAL_DOCUMENT", "IDENTITY_DOCUMENT", "OTHER"]
            )
        if llm_result:
            llm_type = normalize_type((llm_result.get("documentType") or ""))
            try:
                llm_conf = float(llm_result.get("confidence", 0.0))
            except (TypeError, ValueError):
                llm_conf = 0.0
            if llm_type and llm_type != "OTHER":
                # Weighted blend: keep the deterministic result primary.
                if llm_type == doc_type:
                    confidence = min(1.0, confidence + 0.1 * llm_conf)
                    indicators.append("local LLM agreed with keyword classification")
                elif llm_conf > 0.6:
                    candidates = [doc_type, llm_type]
                    # Only switch to the LLM if it is significantly more confident.
                    if llm_conf - confidence > 0.2:
                        doc_type = llm_type
                        indicators.append("local LLM suggested alternative type")

        return {
            "documentType": doc_type,
            "confidence": round(max(0.0, min(1.0, confidence)), 4),
            "indicators": indicators[:8],
        }


classification_service = ClassificationService()
