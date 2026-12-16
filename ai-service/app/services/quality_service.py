"""
Document quality analysis service.

Checks for quality indicators (blur, low resolution, poor OCR confidence,
excessive rotation, cropping, poor contrast, blank pages, etc.) and returns a
quality score with issues. A low quality score does NOT mean the document is
fake — it is an advisory readability/usability indicator.
"""
import logging
from typing import Any, Dict, List

logger = logging.getLogger(__name__)


class QualityService:
    SEVERITY = {"LOW": "LOW", "MEDIUM": "MEDIUM", "HIGH": "HIGH"}

    def analyze(
        self,
        ocr_text: str,
        ocr_confidence: float,
        pages: List[Dict[str, Any]],
        file_name: str = "",
    ) -> Dict[str, Any]:
        issues: List[Dict[str, str]] = []
        score = 100.0

        # 1. OCR confidence
        if ocr_confidence is not None:
            if ocr_confidence < 0.4:
                score -= 30
                issues.append({
                    "type": "LOW_OCR_CONFIDENCE",
                    "severity": self.SEVERITY["HIGH"],
                    "message": "OCR confidence is very low; text may be inaccurate or hard to read.",
                })
            elif ocr_confidence < 0.7:
                score -= 15
                issues.append({
                    "type": "LOW_OCR_CONFIDENCE",
                    "severity": self.SEVERITY["MEDIUM"],
                    "message": "OCR confidence is moderate; some text regions may be inaccurate.",
                })
            elif ocr_confidence < 0.85:
                score -= 5
                issues.append({
                    "type": "LOW_OCR_CONFIDENCE",
                    "severity": self.SEVERITY["LOW"],
                    "message": "OCR confidence is acceptable but not high.",
                })

        # 2. Blank / empty pages
        if pages:
            empty = [p for p in pages if not self._page_has_text(p)]
            if empty:
                score -= len(empty) * 10
                issues.append({
                    "type": "BLANK_PAGE",
                    "severity": self.SEVERITY["HIGH"] if len(empty) == len(pages) else self.SEVERITY["MEDIUM"],
                    "message": f"{len(empty)} page(s) returned no readable text.",
                })

        # 3. Very little extracted text for an image document
        word_count = len((ocr_text or "").split())
        if pages and word_count == 0:
            score -= 25
            issues.append({
                "type": "NO_TEXT_EXTRACTED",
                "severity": self.SEVERITY["HIGH"],
                "message": "No text could be extracted from the document.",
            })
        elif word_count < 5:
            issues.append({
                "type": "MINIMAL_TEXT",
                "severity": self.SEVERITY["MEDIUM"],
                "message": "Very little text extracted; document may be mostly an image.",
            })

        # 4. Excessive rotation indication (only when pages carry bbox info)
        rotation_hint = self._detect_rotation(pages)
        if rotation_hint:
            score -= 8
            issues.append({
                "type": "POSSIBLE_ROTATION",
                "severity": self.SEVERITY["MEDIUM"],
                "message": rotation_hint,
            })

        # 5. Cropped edge detection (text touching extreme page borders)
        crop_hint = self._detect_cropping(pages)
        if crop_hint:
            score -= 8
            issues.append({
                "type": "POSSIBLE_CROP",
                "severity": self.SEVERITY["MEDIUM"],
                "message": crop_hint,
            })

        # 6. Low resolution proxy — when there are very few high-confidence blocks
        total_blocks = sum(len(p.get("blocks") or []) for p in pages)
        if pages and total_blocks <= 1 and word_count > 0:
            score -= 5
            issues.append({
                "type": "LOW_RESOLUTION",
                "severity": self.SEVERITY["LOW"],
                "message": "Only a few text regions detected; this may be a low-resolution scan.",
            })

        # 7. Incomplete page indicator — no explicit page count known, skip.
        # 8. Poor contrast proxy — approximated by low block confidence spread.
        contrast_hint = self._detect_contrast(ocr_confidence, pages)
        if contrast_hint:
            score -= 5
            issues.append({
                "type": "POOR_CONTRAST",
                "severity": self.SEVERITY["LOW"],
                "message": contrast_hint,
            })

        score = round(max(0, min(100, score)))
        return {"qualityScore": score, "issues": issues}

    @staticmethod
    def _page_has_text(page: Dict[str, Any]) -> bool:
        blocks = page.get("blocks") or []
        return any((b.get("text") or "").strip() for b in blocks)

    @staticmethod
    def _detect_rotation(pages: List[Dict[str, Any]]) -> str:
        # Heuristic: many bboxes that are much taller than they are wide can
        # indicate a rotated/portrait scan of a landscape document. This is a
        # soft signal only.
        rotated_blocks = 0
        total = 0
        for page in pages:
            for b in page.get("blocks") or []:
                bbox = b.get("bbox")
                if bbox and len(bbox) == 4:
                    w = bbox[2] - bbox[0]
                    h = bbox[3] - bbox[1]
                    total += 1
                    if w > 0 and h > w * 2:
                        rotated_blocks += 1
        if total and rotated_blocks / total > 0.6:
            return "Document may be rotated; text regions are predominantly vertical."
        return ""

    @staticmethod
    def _detect_cropping(pages: List[Dict[str, Any]]) -> str:
        import math
        for page in pages:
            blocks = page.get("blocks") or []
            if len(blocks) < 2:
                continue
            # Check if text blocks span nearly the entire page edge (possible crop).
            for b in blocks:
                bbox = b.get("bbox")
                if not bbox or len(bbox) != 4:
                    continue
                if bbox[1] < 10 and bbox[3] > 90:
                    # text spans top-to-bottom -> could be cropped layout
                    return "Text block spans the full page height; document may be cropped or mis-scanned."
        return ""

    @staticmethod
    def _detect_contrast(ocr_confidence: float, pages: List[Dict[str, Any]]) -> str:
        confs = []
        for page in pages:
            for b in page.get("blocks") or []:
                if b.get("confidence") is not None:
                    confs.append(b["confidence"])
        if not confs:
            return "Document image contrast could not be reliably determined."
        low = [c for c in confs if c < 0.5]
        if len(low) / len(confs) > 0.5:
            return "Many text regions have low confidence, which may indicate poor contrast."
        return ""


quality_service = QualityService()
