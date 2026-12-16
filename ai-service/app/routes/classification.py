import logging

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from typing import Any, Dict, Optional

from ..services.classification_service import classification_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/classification", tags=["classification"])


class ClassificationRequest(BaseModel):
    text: str
    metadata: Optional[Dict[str, Any]] = None


@router.post("")
async def classify_document(request: ClassificationRequest) -> Dict[str, Any]:
    try:
        return classification_service.classify(request.text, request.metadata)
    except HTTPException:
        raise
    except Exception:  # noqa: BLE001
        logger.exception("Classification failed")
        raise HTTPException(status_code=500, detail="Classification failed. Please try again.")
