"""
Search Service — semantic search over indexed content.

Works with pre-computed embeddings provided by the backend.
The backend handles authorization BEFORE calling this service.
"""
import logging
from typing import List, Dict, Any, Optional

import numpy as np

from .embedding_service import embed_text, compute_similarity

logger = logging.getLogger(__name__)


class SearchService:
    # Cap how many candidates we embed per request so a large authorized set
    # can never turn a single semantic query into an unbounded encode loop.
    MAX_EMBED_CANDIDATES = 200

    def __init__(self):
        self._model_name = "all-MiniLM-L6-v2"

    def _ensure_candidate_embeddings(self, candidates: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
        """Fill in missing/zero candidate embeddings on the fly.

        The backend is expected to send pre-computed vectors, but when it does
        not (e.g. chunks indexed before embeddings were enabled) we compute
        them here so semantic/hybrid search is genuinely vector-based instead
        of silently degrading to token overlap.
        """
        if not candidates:
            return candidates
        missing = [
            c for c in candidates[: self.MAX_EMBED_CANDIDATES]
            if not c.get('embedding') or all(v == 0.0 for v in c.get('embedding', []))
        ]
        if not missing:
            return candidates
        try:
            from .embedding_service import embed_texts
            texts = [
                ((c.get('title') or '') + ' ' + (c.get('text') or '')).strip()
                for c in missing
            ]
            vectors = embed_texts(texts, self._model_name)
            for candidate, vector in zip(missing, vectors):
                if vector and not all(v == 0.0 for v in vector):
                    candidate['embedding'] = vector
        except Exception as exc:  # noqa: BLE001
            logger.warning(f"Candidate embedding failed: {exc}")
        return candidates

    def search(
        self,
        query: str,
        candidates: List[Dict[str, Any]],
        top_k: int = 10,
        min_score: float = 0.1,
    ) -> List[Dict[str, Any]]:
        """
        Search through pre-authorized candidates using semantic similarity.
        
        Each candidate must have: {chunkId, text, title, sourceType, sourceId, caseId, ...}
        Optionally candidates can have precomputed 'embedding' arrays.
        
        Authorization is NOT checked here — the backend must filter candidates
        to only include records the user is authorized to see.
        """
        if not query or not query.strip():
            return []

        if not candidates:
            return []

        candidates = self._ensure_candidate_embeddings(candidates)

        try:
            query_embedding = embed_text(query, self._model_name)
        except Exception as e:
            logger.warning(f"Query embedding failed: {e}")
            return self._keyword_fallback(query, candidates, top_k)

        scored = []
        for candidate in candidates:
            candidate_embedding = candidate.get('embedding', [])
            if not candidate_embedding or all(v == 0.0 for v in candidate_embedding):
                score = self._text_overlap_score(query, candidate.get('text', ''))
            else:
                score = compute_similarity(query_embedding, candidate_embedding)

            if score >= min_score:
                scored.append({
                    'chunkId': candidate.get('chunkId', ''),
                    'sourceType': candidate.get('sourceType', ''),
                    'sourceId': candidate.get('sourceId', ''),
                    'caseId': candidate.get('caseId', ''),
                    'title': candidate.get('title', ''),
                    'text': candidate.get('text', ''),
                    'score': round(float(score), 4),
                    'matchedBy': 'SEMANTIC',
                    'sensitivity': candidate.get('sensitivity', 'NORMAL'),
                    'metadata': candidate.get('metadata', {}),
                })

        scored.sort(key=lambda x: x['score'], reverse=True)
        return scored[:top_k]

    def keyword_search(
        self,
        query: str,
        candidates: List[Dict[str, Any]],
        top_k: int = 10,
    ) -> List[Dict[str, Any]]:
        """Pure keyword search using text overlap."""
        if not query or not candidates:
            return []

        scored = []
        query_lower = query.lower()
        query_terms = set(query_lower.split())

        for candidate in candidates:
            text = (candidate.get('text', '') + ' ' + candidate.get('title', '')).lower()
            score = 0.0
            for term in query_terms:
                if term in text:
                    score += 1.0
            if query_lower in text:
                score += 2.0
            
            if score > 0:
                scored.append({
                    'chunkId': candidate.get('chunkId', ''),
                    'sourceType': candidate.get('sourceType', ''),
                    'sourceId': candidate.get('sourceId', ''),
                    'caseId': candidate.get('caseId', ''),
                    'title': candidate.get('title', ''),
                    'text': candidate.get('text', ''),
                    'score': round(score / max(len(query_terms), 1), 4),
                    'matchedBy': 'KEYWORD',
                    'sensitivity': candidate.get('sensitivity', 'NORMAL'),
                    'metadata': candidate.get('metadata', {}),
                })

        scored.sort(key=lambda x: x['score'], reverse=True)
        return scored[:top_k]

    def hybrid_search(
        self,
        query: str,
        candidates: List[Dict[str, Any]],
        top_k: int = 10,
        min_score: float = 0.05,
        keyword_weight: float = 0.3,
        semantic_weight: float = 0.7,
    ) -> List[Dict[str, Any]]:
        """Combine keyword and semantic scores."""
        keyword_results = self.keyword_search(query, candidates, top_k=top_k * 2)
        semantic_results = self.search(query, candidates, top_k=top_k * 2, min_score=0.01)

        merged = {}
        for r in keyword_results:
            cid = r['chunkId']
            merged[cid] = {**r, 'keyword_score': r['score'] * keyword_weight, 'matchedBy': 'KEYWORD'}

        for r in semantic_results:
            cid = r['chunkId']
            if cid in merged:
                merged[cid]['semantic_score'] = r['score'] * semantic_weight
                merged[cid]['score'] = merged[cid]['keyword_score'] + merged[cid]['semantic_score']
                merged[cid]['matchedBy'] = 'HYBRID'
            else:
                merged[cid] = {**r, 'semantic_score': r['score'] * semantic_weight, 'keyword_score': 0.0, 'matchedBy': 'SEMANTIC'}

        results = list(merged.values())
        results = [r for r in results if r['score'] >= min_score]
        results.sort(key=lambda x: x['score'], reverse=True)
        return results[:top_k]

    def _text_overlap_score(self, query: str, text: str) -> float:
        """Fallback: Jaccard token overlap."""
        query_terms = set(query.lower().split())
        text_terms = set(text.lower().split())
        if not query_terms or not text_terms:
            return 0.0
        intersection = query_terms & text_terms
        union = query_terms | text_terms
        return len(intersection) / len(union) if union else 0.0

    def _keyword_fallback(self, query: str, candidates: List[Dict], top_k: int) -> List[Dict]:
        """Return keyword results when embedding fails."""
        return self.keyword_search(query, candidates, top_k)


search_service = SearchService()
