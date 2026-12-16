import logging
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from ..models.schemas import SimilarityCandidate
from ..services.similarity_service import similarity_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/similarity", tags=["similarity"])


class SimilarityRequest(BaseModel):
    sha256: str
    text: str = ""
    documentId: str = ""
    candidates: List[SimilarityCandidate] = Field(default_factory=list)


@router.post("")
async def similarity_analysis(request: SimilarityRequest) -> Dict[str, Any]:
    try:
        return similarity_service.analyze(
            request.sha256,
            request.text,
            [c.model_dump() for c in request.candidates],
            request.documentId,
        )
    except HTTPException:
        raise
    except Exception:  # noqa: BLE001
        logger.exception("Similarity analysis failed")
        raise HTTPException(status_code=500, detail="Similarity analysis failed. Please try again.")
