"""
Summary API routes — document and case summarization.
"""
import logging
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from typing import Optional, List
from ..services.summary_service import summary_service

logger = logging.getLogger(__name__)
router = APIRouter()


class SummaryRequest(BaseModel):
    text: Optional[str] = None
    document_id: Optional[str] = None


class RAGSummaryRequest(BaseModel):
    query: str
    context_chunks: List[str] = []
    case_id: Optional[str] = None


@router.post("/summarize")
async def summarize(request: SummaryRequest):
    """Summarize provided text."""
    if not request.text:
        raise HTTPException(status_code=400, detail="Text is required for summarization.")
    try:
        result = summary_service.summarize_document(request.text)
        return result
    except Exception:
        logger.exception("Summarization failed")
        raise HTTPException(status_code=500, detail="Summarization failed. Please try again.")


@router.post("/summarize/rag")
async def rag_summarize(request: RAGSummaryRequest):
    """Answer the query using ONLY the retrieved authorized context chunks."""
    if not request.context_chunks:
        raise HTTPException(status_code=400, detail="Context chunks are required.")
    try:
        combined = "\n\n".join(request.context_chunks)
        result = summary_service.answer_question(request.query, request.context_chunks)
        return {
            'query': request.query,
            'answer': result['answer'],
            # `summary` kept for backwards compatibility with older callers.
            'summary': result['answer'],
            'key_points': [],
            'word_count': len(combined.split()),
            'method': result['method'],
            'model': result['method'],
            'used_indices': result['used_indices'],
        }
    except Exception:
        logger.exception("RAG summarization failed")
        raise HTTPException(status_code=500, detail="Summarization failed. Please try again.")
