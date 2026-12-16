"""
Local LLM client (Ollama).

The LLM runs locally and is used only for advisory assistance: OCR text
normalization, classification assistance, field extraction, anomaly explanation,
and summarization. Sensitive document contents are NEVER sent to public AI APIs.

When Ollama is unavailable the client degrades gracefully (returns None / empty)
so the deterministic parts of the pipeline still work.
"""
import logging
from typing import Any, Dict, List, Optional

import httpx

from ..config import settings

logger = logging.getLogger(__name__)


class OllamaClient:
    def __init__(self) -> None:
        self.base_url = (settings.OLLAMA_BASE_URL or "http://localhost:11434").rstrip("/")
        self.model = settings.OLLAMA_MODEL or "qwen2.5"
        self._timeout = 10.0

    def available(self) -> bool:
        try:
            resp = httpx.get(f"{self.base_url}/api/tags", timeout=2.0)
            return resp.status_code == 200
        except Exception as exc:  # noqa: BLE001
            logger.info("Ollama unavailable: %s", exc)
            return False

    def chat(self, prompt: str, system: Optional[str] = None, max_tokens: int = 300) -> Optional[str]:
        """Send a prompt to the local Ollama model. Returns None on any failure."""
        try:
            payload: Dict[str, Any] = {
                "model": self.model,
                "messages": [],
                "stream": False,
                "options": {"num_predict": max_tokens},
            }
            if system:
                payload["messages"].append({"role": "system", "content": system})
            payload["messages"].append({"role": "user", "content": prompt})
            resp = httpx.post(
                f"{self.base_url}/api/chat",
                json=payload,
                timeout=self._timeout,
            )
            if resp.status_code != 200:
                logger.warning("Ollama returned HTTP %s", resp.status_code)
                return None
            data = resp.json()
            return (data.get("message") or {}).get("content")
        except Exception as exc:  # noqa: BLE001
            logger.info("Ollama chat failed: %s", exc)
            return None

    def classify_assistance(self, text: str, candidates: List[str]) -> Optional[Dict[str, Any]]:
        prompt = (
            "Classify the following document. Return ONLY a JSON object with keys "
            '"documentType" (one of the candidates) and "confidence" (0.0-1.0). '
            f"Candidates: {candidates}\n\nDocument text:\n{text[:2000]}"
        )
        raw = self.chat(prompt, system="You are a document classification assistant.")
        if not raw:
            return None
        return self._parse_json(raw)

    def explain_anomaly(self, indicators: List[Dict[str, Any]]) -> Optional[str]:
        if not indicators:
            return None
        prompt = (
            "Explain the following document anomaly indicators in plain language for " +
            "a human investigator. Do NOT claim the document is fake or forged. " +
            "Keep it under 3 sentences.\n\n" + str(indicators)
        )
        return self.chat(prompt, system="You are a cautious forensic document analysis assistant.")

    def summarize(self, text: str) -> Optional[str]:
        if not text:
            return None
        return self.chat(
            "Provide a concise neutral summary of this document (max 4 sentences).\n\n" + text[:3000],
            system="You are a document summarization assistant.",
        )

    @staticmethod
    def _parse_json(raw: str) -> Optional[Dict[str, Any]]:
        import json
        import re
        if not raw:
            return None
        match = re.search(r"\{[\s\S]*\}", raw)
        if not match:
            return None
        try:
            return json.loads(match.group(0))
        except Exception:  # noqa: BLE001
            return None


ollama_client = OllamaClient()
