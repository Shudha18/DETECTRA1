import logging
from typing import Any, Dict, Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from ..services.anomaly_service import anomaly_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/anomaly", tags=["anomaly"])


class AnomalyRequest(BaseModel):
    ocrText: str = ""
    fields: Optional[Dict[str, Any]] = None
    classification: Optional[Dict[str, Any]] = None
    similarity: Optional[Dict[str, Any]] = None


@router.post("")
async def anomaly_analysis(request: AnomalyRequest) -> Dict[str, Any]:
    try:
        return anomaly_service.analyze(
            request.ocrText,
            request.fields or {},
            request.classification or {},
            request.similarity or {},
        )
    except HTTPException:
        raise
    except Exception:  # noqa: BLE001
        logger.exception("Anomaly analysis failed")
        raise HTTPException(status_code=500, detail="Anomaly analysis failed. Please try again.")
