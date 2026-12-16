import logging
import os
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from ..models.schemas import OCRResponse
from ..services.ocr_service import ocr_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/ocr", tags=["ocr"])

ALLOWED_OCR_DIRECTORIES = ("/uploads/", "/tmp/", "/data/")


class OCRBase64Request(BaseModel):
    contentBase64: str
    mimeType: str
    fileName: str = ""


class OCRFileRequest(BaseModel):
    file_url: str
    document_type: Optional[str] = None


def _is_safe_path(file_url: str) -> bool:
    """Resolve symlinks and reject anything outside the allowed OCR directories.

    The path is normalized with realpath so that `../` escapes and symlink
    indirection (e.g. /uploads/link -> /etc) cannot read arbitrary host files.
    """
    import os
    candidate = os.path.realpath(file_url)
    for d in ALLOWED_OCR_DIRECTORIES:
        allowed = os.path.realpath(d)
        if candidate == allowed or candidate.startswith(allowed.rstrip(os.sep) + os.sep):
            if os.path.isfile(candidate):
                return True
    return False


@router.post("", response_model=OCRResponse)
async def ocr_document(request: OCRFileRequest) -> OCRResponse:
    """Legacy OCR endpoint (file path based) — returns page/block structure."""
    try:
        if not request.file_url or not _is_safe_path(request.file_url):
            raise HTTPException(status_code=400, detail="Invalid file path")

        with open(os.path.realpath(request.file_url), "rb") as fh:
            data = fh.read()
        content_base64 = __import__("base64").b64encode(data).decode()
        mime = _guess_mime(request.file_url)
        result = await ocr_service.process_base64(content_base64, mime, request.file_url)
        return OCRResponse(
            text=result["text"],
            confidence=result["confidence"],
            bounding_boxes=result["blocks"],
            metadata={"pages": result["pages"], "modelVersion": result.get("modelVersion")},
        )
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        logger.exception("OCR failed for file_url")
        raise HTTPException(status_code=500, detail="OCR processing failed. Please try again.")


@router.post("/base64", response_model=OCRResponse)
async def ocr_base64(request: OCRBase64Request) -> OCRResponse:
    """OCR from a base64-encoded document (used by the backend pipeline)."""
    try:
        result = await ocr_service.process_base64(request.contentBase64, request.mimeType, request.fileName)
        return OCRResponse(
            text=result["text"],
            confidence=result["confidence"],
            bounding_boxes=result["blocks"],
            metadata={"pages": result["pages"], "modelVersion": result.get("modelVersion")},
        )
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        logger.exception("OCR failed for base64 document")
        raise HTTPException(status_code=500, detail="OCR processing failed. Please try again.")


def _guess_mime(path: str) -> str:
    low = (path or "").lower()
    if low.endswith(".pdf"):
        return "application/pdf"
    if low.endswith((".png",)):
        return "image/png"
    if low.endswith((".jpg", ".jpeg")):
        return "image/jpeg"
    if low.endswith((".tif", ".tiff")):
        return "image/tiff"
    return "application/octet-stream"
