"""
Document quality analysis endpoint.

Advisory readability/usability scoring for an already-extracted document.
A low score is never a statement that a document is fake or forged.
"""
import logging
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from ..services.quality_service import quality_service

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/quality", tags=["quality"])


class QualityRequest(BaseModel):
    ocrText: str = ""
    ocrConfidence: Optional[float] = None
    pages: List[Dict[str, Any]] = Field(default_factory=list)
    fileName: str = ""


@router.post("")
async def analyze_quality(request: QualityRequest) -> Dict[str, Any]:
    try:
        result = quality_service.analyze(
            request.ocrText,
            request.ocrConfidence,
            request.pages,
            request.fileName,
        )
        return {"qualityScore": result["qualityScore"], "issues": result["issues"]}
    except Exception:  # noqa: BLE001
        logger.exception("Quality analysis failed")
        raise HTTPException(status_code=500, detail="Quality analysis failed. Please try again.")
