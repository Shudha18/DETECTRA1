"""
Contradiction detection API routes.
"""
import logging
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from typing import List
from ..services.contradiction_service import contradiction_service

logger = logging.getLogger(__name__)
router = APIRouter()


class DocumentForComparison(BaseModel):
    id: str
    title: str
    text: str


class ContradictionRequest(BaseModel):
    documents: List[DocumentForComparison]


class PairCompareRequest(BaseModel):
    statement_a: str
    statement_b: str


@router.post("/detect-contradictions")
async def detect_contradictions(request: ContradictionRequest):
    """Detect contradictions across multiple documents."""
    if len(request.documents) < 2:
        raise HTTPException(status_code=400, detail="At least two documents are required.")
    try:
        docs = [doc.model_dump() for doc in request.documents]
        result = contradiction_service.detect_contradictions(docs)
        return result
    except Exception:
        logger.exception("Contradiction detection failed")
        raise HTTPException(status_code=500, detail="Contradiction detection failed. Please try again.")


@router.post("/compare")
async def compare_statements(request: PairCompareRequest):
    """Compare two statements for contradictions."""
    try:
        result = contradiction_service.compare_statements(request.statement_a, request.statement_b)
        return result
    except Exception:
        logger.exception("Statement comparison failed")
        raise HTTPException(status_code=500, detail="Statement comparison failed. Please try again.")
