"""
Duplicate / similarity detection service.

Exact duplicates are detected by SHA-256. Semantic similarity is computed with
Sentence Transformers embeddings over extracted OCR text.

Important: the backend supplies only the AUTHORIZED comparison candidates (the
documents the requesting officer is cleared to see). This service never queries
a global corpus, so it can never leak the existence of confidential/highly
classified documents. The threshold is advisory.
"""
import logging
from typing import Any, Dict, List, Optional

logger = logging.getLogger(__name__)


class SimilarityService:
    def __init__(self) -> None:
        self._model = None
        self._model_error: Optional[str] = None

    def _load_model(self):
        if self._model is not None or self._model_error:
            return
        try:
            from sentence_transformers import SentenceTransformer
            from ..config import settings
            self._model = SentenceTransformer(settings.SENTENCE_TRANSFORMER_MODEL)
        except Exception as exc:  # noqa: BLE001
            self._model_error = f"SentenceTransformer unavailable: {exc}"
            logger.warning(self._model_error)

    def _embed(self, texts: List[str]):
        if not texts:
            return []
        if self._model is None:
            return []
        try:
            return self._model.encode(texts, normalize_embeddings=True)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Embedding failed: %s", exc)
            return []

    def analyze(
        self,
        current_sha256: str,
        current_text: str,
        candidates: List[Dict[str, Any]],
        current_id: str,
    ) -> Dict[str, Any]:
        """
        candidates: [{documentId, sha256, text}] — already authorized by backend.
        Returns exact-dup flag, similarity score, and top candidates.
        """
        result: Dict[str, Any] = {
            "exactDuplicate": False,
            "similarityScore": 0.0,
            "duplicateCandidates": [],
        }
        if not candidates:
            return result

        current_id_norm = str(current_id)
        sha = (current_sha256 or "").lower()

        # 1. Exact duplicate by SHA-256.
        exact = None
        for c in candidates:
            cid = str(c.get("documentId"))
            if cid == current_id_norm:
                continue
            if sha and (c.get("sha256") or "").lower() == sha:
                exact = c
                break
        if exact:
            result["exactDuplicate"] = True
            result["duplicateCandidates"].append({
                "documentId": str(exact["documentId"]),
                "score": 1.0,
                "reason": "Exact duplicate (identical SHA-256 hash)",
            })
            result["similarityScore"] = 1.0
            return result

        # 2. Semantic similarity over OCR text.
        self._load_model()
        texts = [current_text or ""]
        cand_texts = [(c.get("text") or "") for c in candidates]
        all_texts = texts + cand_texts
        if not all_texts or all(len(t.strip()) == 0 for t in all_texts):
            return result

        embeddings = self._embed(all_texts)
        if not embeddings:
            # Fallback: token-overlap similarity (deterministic).
            return self._token_similarity(current_text, candidates, current_id_norm)

        import numpy as np
        cur_vec = np.asarray(embeddings[0])
        scored = []
        for i, c in enumerate(candidates):
            cid = str(c.get("documentId"))
            if cid == current_id_norm:
                continue
            vec = np.asarray(embeddings[i + 1])
            try:
                score = float(np.dot(cur_vec, vec))
            except Exception:  # noqa: BLE001
                score = 0.0
            scored.append((c, max(0.0, min(1.0, score))))

        scored.sort(key=lambda kv: kv[1], reverse=True)
        top = scored[0] if scored else (None, 0.0)
        result["similarityScore"] = round(top[1], 4) if top[0] else 0.0

        for cand, score in scored[:5]:
            if score < 0.5:
                continue
            reason = "Highly similar extracted text" if score >= 0.8 else (
                "Moderately similar extracted text" if score >= 0.6 else "Loosely similar text"
            )
            result["duplicateCandidates"].append({
                "documentId": str(cand["documentId"]),
                "score": round(score, 4),
                "reason": reason,
            })
        return result

    def _token_similarity(self, current_text, candidates, current_id_norm):
        import re
        cur_tokens = self._tokens(current_text)
        result = {"exactDuplicate": False, "similarityScore": 0.0, "duplicateCandidates": []}
        if not cur_tokens:
            return result
        scored = []
        for c in candidates:
            cid = str(c.get("documentId"))
            if cid == current_id_norm:
                continue
            cand_tokens = self._tokens(c.get("text") or "")
            if not cand_tokens:
                continue
            intersection = len(set(cur_tokens) & set(cand_tokens))
            union = set(cur_tokens) | set(cand_tokens)
            score = intersection / len(union) if union else 0.0
            scored.append((c, score))
        scored.sort(key=lambda kv: kv[1], reverse=True)
        top = scored[0] if scored else (None, 0.0)
        result["similarityScore"] = round(top[1], 4) if top[0] else 0.0
        for cand, score in scored[:5]:
            if score < 0.5:
                continue
            result["duplicateCandidates"].append({
                "documentId": str(cand["documentId"]),
                "score": round(score, 4),
                "reason": "Similar extracted text (token overlap)",
            })
        return result

    @staticmethod
    def _tokens(text: str) -> List[str]:
        import re
        return re.findall(r"[a-z0-9]+", (text or "").lower())


similarity_service = SimilarityService()
