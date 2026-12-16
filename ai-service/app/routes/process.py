import logging

from fastapi import APIRouter, HTTPException

from ..models.schemas import ProcessRequest, ProcessResponse
from ..services.pipeline_service import pipeline_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/process", tags=["process"])


@router.post("", response_model=ProcessResponse)
async def process_document(request: ProcessRequest) -> ProcessResponse:
    """Run the full AI pipeline (OCR/classify/quality/similarity/anomaly/verify).

    Results are advisory. The backend authorizes access and supplies only the
    comparison candidates the requesting officer is cleared to see.
    """
    try:
        result = await pipeline_service.process(request.model_dump())
        return ProcessResponse(**result)
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        logger.exception("Pipeline failed for documentId=%s", request.documentId)
        raise HTTPException(status_code=500, detail="AI pipeline processing failed. Please try again.")
