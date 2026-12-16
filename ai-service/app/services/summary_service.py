"""
Summary Service — document/case summarization and context-grounded answers.

Uses a local Ollama LLM when it is available. When Ollama is not running the
service degrades to a deterministic *extractive* summary/answer: it only quotes
sentences that exist in the supplied source text, so the output is grounded and
never fabricated. Results remain advisory and require human review.
"""
import logging
import re
from collections import Counter
from typing import Any, Dict, List, Optional

from .ollama_client import ollama_client

logger = logging.getLogger(__name__)

SYSTEM_PROMPT = """You are a neutral document analysis assistant. 
Summarize the provided content factually. 
Do not invent information not present in the source. 
Use clear, professional language. 
If the content is insufficient for a summary, say so."""

PROMPT_TEMPLATE = """Provide a clear, factual summary of the following content. 
Include key facts, dates, names, and events mentioned.
Limit to 5 sentences maximum.

Content:
{text}

Summary:"""

_SENTENCE_RE = re.compile(r"(?<=[.!?])\s+")
_WORD_RE = re.compile(r"[a-zA-Z]{3,}")


def _split_sentences(text: str) -> List[str]:
    if not text:
        return []
    return [s.strip() for s in _SENTENCE_RE.split(text) if s.strip()]


def _extractive_summary(text: str, max_sentences: int = 5, max_chars: int = 1200) -> str:
    """Return the most representative sentences that appear verbatim in `text`."""
    sentences = _split_sentences(text)
    if not sentences:
        trimmed = (text or "").strip()
        return trimmed[:max_chars] + ("..." if len(trimmed) > max_chars else "")
    if len(sentences) <= max_sentences:
        return " ".join(sentences)[:max_chars]

    freq = Counter(_WORD_RE.findall(text.lower()))
    scored = []
    for index, sentence in enumerate(sentences):
        words = _WORD_RE.findall(sentence.lower())
        if not words:
            continue
        score = sum(freq[w] for w in words) / (len(words) + 1)
        scored.append((score, index, sentence))

    top = sorted(scored, key=lambda item: (-item[0], item[1]))[:max_sentences]
    ordered = [sentence for _, _, sentence in sorted(top, key=lambda item: item[1])]
    result = " ".join(ordered)
    return result[:max_chars] + ("..." if len(result) > max_chars else "")


def _extractive_key_points(text: str, max_points: int = 5) -> List[str]:
    sentences = _split_sentences(text)
    if not sentences:
        return []
    freq = Counter(_WORD_RE.findall(text.lower()))
    scored = []
    for index, sentence in enumerate(sentences):
        words = _WORD_RE.findall(sentence.lower())
        if not words:
            continue
        score = sum(freq[w] for w in words) / (len(words) + 1)
        scored.append((score, index, sentence))
    top = sorted(scored, key=lambda item: (-item[0], item[1]))[:max_points]
    ordered = [sentence for _, _, sentence in sorted(top, key=lambda item: item[1])]
    return [f"- {sentence}" for sentence in ordered]


class SummaryService:
    def _llm_available(self) -> bool:
        try:
            return bool(ollama_client.available())
        except Exception:  # noqa: BLE001
            return False

    def _summarize(self, text: str, use_llm: bool, max_length: int = 3000) -> Optional[str]:
        if not text or not text.strip():
            return None
        truncated = text[:max_length]
        if use_llm:
            try:
                response = ollama_client.chat(
                    PROMPT_TEMPLATE.format(text=truncated),
                    system=SYSTEM_PROMPT,
                    max_tokens=500,
                )
                if response and response.strip():
                    return response.strip()
            except Exception as e:  # noqa: BLE001
                logger.warning(f"Summary generation failed: {e}")
        return _extractive_summary(truncated)

    def _key_points(self, text: str, use_llm: bool, max_length: int = 3000) -> List[str]:
        if not text or not text.strip():
            return []
        truncated = text[:max_length]
        if use_llm:
            prompt = f"""Extract the key points from the following content as a numbered list.
Return only the list, no extra commentary.

Content:
{truncated}

Key points:"""
            try:
                response = ollama_client.chat(prompt, system=SYSTEM_PROMPT, max_tokens=500)
                if response:
                    lines = [line.strip() for line in response.split("\n") if line.strip()]
                    if lines:
                        return lines[:10]
            except Exception as e:  # noqa: BLE001
                logger.warning(f"Key point extraction failed: {e}")
        return _extractive_key_points(truncated)

    def generate_summary(self, text: str, max_length: int = 3000) -> Optional[str]:
        return self._summarize(text, self._llm_available(), max_length)

    def extract_key_points(self, text: str, max_length: int = 3000) -> list:
        return self._key_points(text, self._llm_available(), max_length)

    def summarize_document(self, text: str) -> dict:
        """Full summarization pipeline (LLM when available, else extractive)."""
        if not text or not text.strip():
            return {"summary": None, "key_points": [], "word_count": 0, "method": "none"}
        use_llm = self._llm_available()
        summary = self._summarize(text, use_llm)
        key_points = self._key_points(text, use_llm)
        return {
            "summary": summary,
            "key_points": key_points,
            "word_count": len(text.split()) if text else 0,
            "method": "ollama" if use_llm else "extractive",
        }

    def answer_question(self, query: str, context_chunks: List[str], max_length: int = 6000) -> Dict[str, Any]:
        """Answer a question using only the supplied authorized context chunks.

        Returns an advisory answer plus the indices of the chunks that informed
        it (0-based, relative to `context_chunks`) so the caller can attach
        source citations.
        """
        question = (query or "").strip()
        chunks = [c for c in (context_chunks or []) if c and c.strip()]
        if not question or not chunks:
            return {"answer": "", "used_indices": [], "method": "none"}

        combined = "\n\n".join(chunks)[:max_length]
        use_llm = self._llm_available()
        if use_llm:
            prompt = (
                "Answer the question using ONLY the numbered context below. "
                "If the answer is not present, say you could not find it. "
                "Cite the context number in square brackets like [1].\n\n"
                f"Question: {question}\n\nContext:\n{combined}\n\nAnswer:"
            )
            try:
                response = ollama_client.chat(prompt, system=SYSTEM_PROMPT, max_tokens=400)
                if response and response.strip():
                    return {
                        "answer": response.strip(),
                        "used_indices": list(range(len(chunks))),
                        "method": "ollama",
                    }
            except Exception as e:  # noqa: BLE001
                logger.warning(f"Grounded answer generation failed: {e}")

        # Extractive fallback: rank sentences by query-term overlap, quote only.
        query_terms = set(_WORD_RE.findall(question.lower()))
        scored = []
        for chunk_index, chunk in enumerate(chunks):
            for sentence in _split_sentences(chunk):
                terms = set(_WORD_RE.findall(sentence.lower()))
                overlap = len(query_terms & terms)
                if overlap:
                    scored.append((overlap, chunk_index, sentence))

        scored.sort(key=lambda item: (-item[0], item[1]))
        selected: List[tuple] = []
        seen = set()
        used_indices = set()
        for _, chunk_index, sentence in scored:
            key = sentence.lower()
            if key in seen:
                continue
            seen.add(key)
            selected.append((chunk_index, sentence))
            used_indices.add(chunk_index)
            if len(selected) >= 5:
                break

        if not selected:
            first = chunks[0].strip()
            return {
                "answer": first[:400] + "\n\n(Extractive answer — advisory, requires human review.)",
                "used_indices": [0],
                "method": "extractive",
            }

        selected.sort(key=lambda item: item[0])
        answer = " ".join(sentence for _, sentence in selected)
        cited = ", ".join(f"[{index + 1}]" for index in sorted(used_indices))
        return {
            "answer": f"{answer}\n\nSources used: {cited}. (Extractive answer — advisory, requires human review.)",
            "used_indices": sorted(used_indices),
            "method": "extractive",
        }


summary_service = SummaryService()
