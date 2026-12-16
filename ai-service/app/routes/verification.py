import logging

from fastapi import APIRouter, HTTPException

from ..models.schemas import VerifyRequest, VerifyResponse
from ..services.verification_service import VerificationService

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/verify", tags=["verification"])

verification_service = VerificationService()


@router.post("", response_model=VerifyResponse)
async def verify_document(request: VerifyRequest) -> VerifyResponse:
    try:
        result = await verification_service.verify_document(
            request.document_data, request.document_type
        )
        return VerifyResponse(**result)
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Verification failed for doc_type=%s", request.document_type)
        raise HTTPException(status_code=500, detail="Verification processing failed. Please try again.")
