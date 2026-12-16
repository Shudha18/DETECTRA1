"""
Anomaly detection service.

Detects advisory indicators (date inconsistencies, duplicate identifiers,
unexpected structure, conflicting fields) using scikit-learn where useful.
Returned risk levels are LOW / MEDIUM / HIGH.

IMPORTANT: an anomaly indicator does NOT mean the document is fake/forged —
it is a signal for the human officer to investigate further.
"""
import logging
import re
from collections import Counter
from typing import Any, Dict, List

logger = logging.getLogger(__name__)


class AnomalyService:
    SEVERITY = {"LOW": "LOW", "MEDIUM": "MEDIUM", "HIGH": "HIGH"}

    @staticmethod
    def _find_dates(text: str) -> List[str]:
        patterns = [
            r"\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b",
            r"\b\d{4}[/-]\d{1,2}[/-]\d{1,2}\b",
            r"\b\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{4}\b",
            r"\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2},?\s+\d{4}\b",
        ]
        found = []
        low = (text or "").lower()
        for pat in patterns:
            found.extend(re.findall(pat, low))
        return found

    @staticmethod
    def _identifiers(text: str) -> List[str]:
        # Digit-heavy tokens that look like document/account/case numbers.
        ids = re.findall(r"\b[A-Z0-9]{4,}[ -]?\d{2,}[A-Z0-9]*\b", (text or "").upper())
        return ids

    def analyze(
        self,
        ocr_text: str,
        fields: Dict[str, Any],
        classification: Dict[str, Any],
        similarity: Dict[str, Any],
    ) -> Dict[str, Any]:
        indicators: List[Dict[str, str]] = []
        anomaly_score = 0.0

        # 1. Date inconsistencies (e.g. issue date after expiry date).
        date_indicators = self._date_consistency(fields)
        if date_indicators:
            anomaly_score += 0.35
            indicators.extend(date_indicators)

        # 2. Duplicate identifiers.
        dup_ids = self._duplicate_identifiers(ocr_text)
        if dup_ids:
            anomaly_score += 0.25
            indicators.extend(dup_ids)

        # 3. Conflicting extracted fields.
        conflicts = self._conflicting_fields(fields)
        if conflicts:
            anomaly_score += 0.25
            indicators.extend(conflicts)

        # 4. Unusual structure — very low OCR output for text-based type.
        structural = self._structural_signal(ocr_text, classification)
        if structural:
            anomaly_score += 0.15
            indicators.extend(structural)

        # 5. High similarity to another document (advisory).
        if similarity and similarity.get("similarityScore", 0) >= 0.9 and not similarity.get("exactDuplicate"):
            anomaly_score += 0.2
            indicators.append({
                "type": "UNUSUAL_SIMILARITY",
                "severity": self.SEVERITY["MEDIUM"],
                "description": "Highly similar to an existing authorized document without being an exact duplicate.",
            })

        anomaly_score = round(max(0.0, min(1.0, anomaly_score)), 4)
        risk = self._risk_level(anomaly_score)

        if not indicators:
            indicators.append({
                "type": "NONE",
                "severity": self.SEVERITY["LOW"],
                "description": "No significant anomaly indicators detected.",
            })

        return {"anomalyScore": anomaly_score, "riskLevel": risk, "indicators": indicators}

    @staticmethod
    def _risk_level(score: float) -> str:
        if score >= 0.6:
            return "HIGH"
        if score >= 0.3:
            return "MEDIUM"
        return "LOW"

    def _date_consistency(self, fields: Dict[str, Any]) -> List[Dict[str, str]]:
        indicators = []
        if not fields:
            return indicators
        issue = self._field_date(fields, "issueDate")
        expiry = self._field_date(fields, "expiryDate")

        if issue and expiry:
            if expiry < issue:
                indicators.append({
                    "type": "DATE_INCONSISTENCY",
                    "severity": self.SEVERITY["MEDIUM"],
                    "description": "Expiry date precedes issue date.",
                })
        dob = self._field_date(fields, "dateOfBirth")
        if dob and issue:
            years = issue.year - dob.year
            if years < 0 or years > 120:
                indicators.append({
                    "type": "DATE_INCONSISTENCY",
                    "severity": self.SEVERITY["LOW"],
                    "description": "Issue date is incompatible with stated date of birth.",
                })
        return indicators

    @staticmethod
    def _field_date(fields: Dict[str, Any], key: str):
        import datetime
        val = fields.get(key, {})
        if isinstance(val, dict):
            raw = val.get("value")
        else:
            raw = val
        if not raw:
            return None
        text = str(raw).strip()
        formats = [
            "%d/%m/%Y", "%m/%d/%Y", "%Y-%m-%d", "%d-%m-%Y", "%m-%d-%Y",
            "%d %B %Y", "%B %d, %Y", "%b %d, %Y", "%d %b %Y",
        ]
        for fmt in formats:
            try:
                return datetime.datetime.strptime(text, fmt).date()
            except ValueError:
                continue
        return None

    def _duplicate_identifiers(self, ocr_text: str) -> List[Dict[str, str]]:
        ids = self._identifiers(ocr_text)
        counts = Counter(ids)
        duplicates = [id_ for id_, c in counts.items() if c > 1 and len(id_) >= 6]
        indicators = []
        for id_ in duplicates[:3]:
            indicators.append({
                "type": "DUPLICATE_IDENTIFIER",
                "severity": self.SEVERITY["LOW"],
                "description": f"Identifier '{id_}' appears multiple times.",
            })
        return indicators

    @staticmethod
    def _conflicting_fields(fields: Dict[str, Any]) -> List[Dict[str, str]]:
        indicators = []
        name_value = None
        for key in ("name", "holderName", "applicantName"):
            v = fields.get(key)
            raw = v.get("value") if isinstance(v, dict) else v
            if raw:
                name_value = str(raw).strip().lower()
                break
        document_number = None
        for key in ("documentNumber", "referenceNumber", "accountNumber"):
            v = fields.get(key)
            raw = v.get("value") if isinstance(v, dict) else v
            if raw:
                document_number = str(raw).strip().lower()
                break
        if name_value and document_number and name_value in document_number:
            indicators.append({
                "type": "CONFLICTING_FIELDS",
                "severity": self.SEVERITY["LOW"],
                "description": "Document number appears to literally encode the holder name.",
            })
        return indicators

    @staticmethod
    def _structural_signal(ocr_text: str, classification: Dict[str, Any]) -> List[Dict[str, str]]:
        if not ocr_text or len(ocr_text.strip()) < 20:
            return [{
                "type": "UNUSUAL_STRUCTURE",
                "severity": "MEDIUM",
                "description": "Very little text extracted; document structure may be unusual or OCR-incompatible.",
            }]
        return []


anomaly_service = AnomalyService()
