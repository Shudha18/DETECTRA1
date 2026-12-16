"""
OCR service using PaddleOCR.

Extracts text from common document/image formats with page, block, bounding-box
and confidence information. If PaddleOCR is unavailable or a file cannot be
processed, the service raises a controlled error (never crashes the pipeline);
the backend then marks OCR as failed gracefully.

OCR output is advisory. No results are ever fabricated.
"""
import base64
import io
import logging
from typing import Any, Dict, List, Optional

from ..config import settings

logger = logging.getLogger(__name__)


class OCRService:
    def __init__(self) -> None:
        self._ocr = None
        self._initialized = False
        self._init_error: Optional[str] = None

    def initialize(self) -> None:
        """Lazily load the PaddleOCR model (language-agnostic with angle cls)."""
        if self._initialized:
            return
        if not settings.PADDLEOCR_ENABLED:
            self._init_error = "PaddleOCR disabled by configuration"
            logger.warning(self._init_error)
            return
        try:
            from paddleocr import PaddleOCR  # type: ignore
            self._ocr = PaddleOCR(
                use_textline_orientation=True,
                lang="en",
            )
            self._initialized = True
            logger.info("PaddleOCR initialized.")
        except Exception as exc:  # noqa: BLE001
            self._init_error = f"PaddleOCR unavailable: {exc}"
            logger.warning(self._init_error)

    def available(self) -> bool:
        """Real OCR availability: the engine is actually loaded and usable.

        This is the single honest source of truth for the OCR status. It does
        NOT trust the PADDLEOCR_ENABLED config flag — it reflects whether the
        PaddleOCR instance was truly initialized on this process. Health checks
        must read this, never a config flag.
        """
        return self._initialized and self._ocr is not None

    def init_error(self) -> Optional[str]:
        """Return the real init failure reason (or None if OCR is working)."""
        return self._init_error

    def _decode_content(self, content_base64: str) -> bytes:
        try:
            return base64.b64decode(content_base64)
        except Exception as exc:  # noqa: BLE001
            raise ValueError(f"Invalid base64 content: {exc}") from exc

    def _render_pdf(self, data: bytes) -> List[bytes]:
        """Convert each PDF page to a PNG buffer for OCR."""
        try:
            import fitz  # PyMuPDF  # type: ignore
        except Exception as exc:  # noqa: BLE001
            raise ValueError(f"PDF support unavailable: {exc}") from exc

        pages: List[bytes] = []
        try:
            doc = fitz.open(stream=data, filetype="pdf")
            for page in doc:
                pix = page.get_pixmap(dpi=150)
                import PIL.Image
                from io import BytesIO
                image = PIL.Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
                buf = BytesIO()
                image.save(buf, format="PNG")
                pages.append(buf.getvalue())
            doc.close()
        except Exception as exc:  # noqa: BLE001
            raise ValueError(f"PDF rendering failed: {exc}") from exc
        return pages

    async def process_base64(self, content_base64: str, mime_type: str, file_name: str = "") -> Dict[str, Any]:
        """Run OCR over a base64-encoded document and return the full result."""
        data = self._decode_content(content_base64)

        pages: List[bytes] = []
        if (mime_type or "").lower() == "application/pdf":
            pages = self._render_pdf(data)
        else:
            pages = [data]

        if pages is None or len(pages) == 0:
            raise ValueError("No pages to process.")

        results: Dict[str, Any] = {
            "text": "",
            "confidence": 0.0,
            "pages": [],
            "blocks": [],
        }

        if self._init_error and self._ocr is None:
            # PaddleOCR not available — raise so backend marks OCR status FAILED.
            raise RuntimeError(self._init_error or "OCR engine unavailable")

        self.initialize()
        if self._ocr is None:
            raise RuntimeError(self._init_error or "OCR engine unavailable")

        all_conf: List[float] = []
        for idx, page_data in enumerate(pages, start=1):
            page_text, page_conf, blocks = self._ocr_page(page_data)
            results["pages"].append(
                {"page": idx, "blocks": blocks, "text": page_text, "confidence": round(page_conf, 4)}
            )
            results["blocks"].extend(blocks)
            if page_text.strip():
                results["text"] += ("" if not results["text"] else "\n") + page_text
            all_conf.append(page_conf)

        results["confidence"] = round(
            sum(all_conf) / len(all_conf) if all_conf else 0.0, 4
        )
        results["modelVersion"] = "paddleocr"
        return results

    def _ocr_page(self, img_bytes: bytes) -> tuple:
        """Run PaddleOCR on a single image buffer. Returns (text, confidence, blocks)."""
        image = self._load_image(img_bytes)
        try:
            raw = self._ocr.ocr(image, cls=True)
        except TypeError:
            # Some PaddleOCR versions return a list for a single call.
            try:
                raw = self._ocr.ocr(image)
            except Exception as exc:  # noqa: BLE001
                return ("", 0.0, [])
        except Exception as exc:  # noqa: BLE001
            logger.warning("OCR page error: %s", exc)
            return ("", 0.0, [])

        lines: List[str] = []
        confs: List[float] = []
        blocks: List[Dict[str, Any]] = []

        # Normalise the output shape: [[bbox, (text, conf)], ...] or nested.
        page_lines = raw
        if page_lines and isinstance(page_lines[0], list) and len(page_lines) == 1:
            page_lines = page_lines[0]
        if not page_lines:
            page_lines = []

        for item in page_lines:
            if not isinstance(item, (list, tuple)) or len(item) < 2:
                continue
            coords, textinfo = item[0], item[1]
            text = ""
            conf = 0.0
            if isinstance(textinfo, (list, tuple)):
                text = str(textinfo[0] or "")
                try:
                    conf = float(textinfo[1])
                except (TypeError, ValueError):
                    conf = 0.0
            else:
                text = str(textinfo or "")

            if not text:
                continue

            bbox = self._coords_to_rect(coords)
            lines.append(text)
            confs.append(conf)
            blocks.append(
                {"page": None, "text": text, "confidence": round(conf, 4), "bbox": bbox}
            )

        page_conf = sum(confs) / len(confs) if confs else 0.0
        return ("\n".join(lines), page_conf, blocks)

    @staticmethod
    def _load_image(img_bytes: bytes):
        from PIL import Image as PILImage
        import numpy as np
        image = PILImage.open(io.BytesIO(img_bytes))
        image = image.convert("RGB")
        return np.array(image)

    @staticmethod
    def _coords_to_rect(coords) -> List[float]:
        try:
            xs = [float(p[0]) for p in coords]
            ys = [float(p[1]) for p in coords]
            return [round(min(xs)), round(min(ys)), round(max(xs)), round(max(ys))]
        except Exception:  # noqa: BLE001
            return []

    async def extract_text(self, image: Any) -> str:
        """Extract raw text from an image array/file."""
        raise NotImplementedError("extract_text is deprecated; use process_base64")

    async def get_confidence(self, results: List[Any]) -> float:
        if not results:
            return 0.0
        confs = []
        for r in results:
            if isinstance(r, (list, tuple)) and len(r) > 1:
                try:
                    confs.append(float(r[1][1]))
                except Exception:  # noqa: BLE001
                    pass
        return round(sum(confs) / len(confs), 4) if confs else 0.0


ocr_service = OCRService()
