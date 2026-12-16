"""
Structured field extraction from OCR text.

Extraction is pattern-based (deterministic) and optionally refined by the local
LLM. Extracted values are NEVER assumed correct — they carry a confidence score
and are advisory.
"""
import logging
import re
from typing import Any, Dict

from ..services.ollama_client import ollama_client

logger = logging.getLogger(__name__)

# Map document type -> fields relevant to that type. Kept generic/advisory.
FIELD_SCHEMA_BY_TYPE: Dict[str, list] = {
    "IDENTITY_DOCUMENT": ["name", "dateOfBirth", "documentNumber", "address", "issueDate", "expiryDate", "authority"],
    "ADDRESS_PROOF": ["name", "address", "issueDate"],
    "EDUCATIONAL_DOCUMENT": ["name", "institution", "degree", "issueDate"],
    "EMPLOYMENT_DOCUMENT": ["name", "employer", "designation", "issueDate"],
    "LEGAL_DOCUMENT": ["name", "documentNumber", "referenceNumber", "issueDate"],
    "POLICE_REPORT": ["caseNumber", "referenceNumber", "name", "date"],
    "MEDICAL_DOCUMENT": ["name", "date", "doctor", "referenceNumber"],
    "COURT_DOCUMENT": ["caseNumber", "documentNumber", "name", "issueDate"],
    "FINANCIAL_DOCUMENT": ["name", "accountNumber", "referenceNumber", "issueDate"],
    "EVIDENCE_DOCUMENT": ["referenceNumber", "name", "date"],
    "OTHER": ["referenceNumber", "name", "date"],
}


PARSERS = {
    "name": [
        r"(?:name\s*[:#]?\s*)([A-Z][A-Za-z.'\- ]{2,50})",
        r"(?:full\s*name\s*[:#]?\s*)([A-Z][A-Za-z.'\- ]{2,50})",
    ],
    "dateOfBirth": [
        r"(?:date\s*of\s*birth|dob|born)\s*[:#]?\s*([\d]{1,2}[/\-]\d{1,2}[/\-]\d{2,4}|\d{4}[/\-]\d{1,2}[/\-]\d{1,2})",
    ],
    "documentNumber": [
        r"(?:document\s*no|doc\s*no|document\s*number|id\s+number|ref\s*no)\s*[:#]?\s*([A-Z0-9\-/]{4,})",
        r"(?:license\s*no\.?|aadhaar\s*(?:no\.?|number))\s*[:#]?\s*([0-9]{4,})",
    ],
    "accountNumber": [
        r"(?:account\s*(?:no\.?|number)|a/c\s*no\.?)\s*[:#]?\s*([0-9\-]{6,})",
    ],
    "address": [
        r"(?:address\s*[:#]?\s*)(.{5,80})",
    ],
    "issueDate": [
        r"(?:issue\s*date|date\s*of\s*issue|issued\s*on)\s*[:#]?\s*([\d]{1,2}[/\-]\d{1,2}[/\-]\d{2,4}|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{4}|\d{4}[/\-]\d{1,2}[/\-]\d{1,2})",
    ],
    "expiryDate": [
        r"(?:expiry\s*date|date\s*of\s*expiry|expires(?:\s*on)?)\s*[:#]?\s*([\d]{1,2}[/\-]\d{1,2}[/\-]\d{2,4}|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{4}|\d{4}[/\-]\d{1,2}[/\-]\d{1,2})",
    ],
    "authority": [
        r"(?:authority|issuing\s*authority|issued\s*by)\s*[:#]?\s*([A-Z][A-Za-z.\- ]{3,60})",
    ],
    "caseNumber": [
        r"(?:case\s*(?:no\.?|number)|case\s*id)\s*[:#]?\s*([A-Z0-9\-/]{3,})",
    ],
    "referenceNumber": [
        r"(?:ref(?:erence)?\s*(?:no\.?|number)|reference\s*no\.?)\s*[:#]?\s*([A-Z0-9\-/]{3,})",
    ],
    "institution": [
        r"(?:institution|university|college|institute|school)\s*[:#]?\s*([A-Z][A-Za-z.\-& ]{3,60})",
    ],
    "degree": [
        r"(?:degree|qualification|certificate)\s*[:#]?\s*([A-Z0-9.\- ]{2,40})",
    ],
    "employer": [
        r"(?:employer|company|organization)\s*[:#]?\s*([A-Z][A-Za-z.\-& ]{2,60})",
    ],
    "designation": [
        r"(?:designation|position|job\s*title|role)\s*[:#]?\s*([A-Za-z.\- ]{2,40})",
    ],
    "doctor": [
        r"(?:doctor|physician|treated\s*by)\s*[:#]?\s*([A-Za-z.\-' ]{2,50})",
    ],
    "date": [
        r"(?:date\s*[:#]?\s*)([\d]{1,2}[/\-]\d{1,2}[/\-]\d{2,4}|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{4}|\d{4}[/\-]\d{1,2}[/\-]\d{1,2})",
    ],
}


def fields_for_type(document_type: str) -> list:
    return FIELD_SCHEMA_BY_TYPE.get(document_type, FIELD_SCHEMA_BY_TYPE["OTHER"])


def extract_fields(text: str, document_type: str) -> Dict[str, Any]:
    """Deterministic pattern-based field extraction with confidence scores."""
    text = (text or "").strip()
    fields: Dict[str, Any] = {}
    if not text:
        return fields

    target_fields = fields_for_type(document_type)
    for field in target_fields:
        patterns = PARSERS.get(field, [])
        value = None
        for pat in patterns:
            m = re.search(pat, text, re.IGNORECASE)
            if m and m.group(1):
                candidate = m.group(1).strip().strip(":").strip()
                if candidate:
                    value = candidate
                    break
        if value:
            # Heuristic confidence based on pattern match cleanliness.
            conf = 0.55
            if re.match(r"^[A-Z0-9][A-Z0-9\-/]{2,}$", value):
                conf = 0.7
            if re.fullmatch(r"\d{1,2}[/\-]\d{1,2}[/\-]\d{4}", value):
                conf = 0.85
            fields[field] = {"value": value, "confidence": round(min(1.0, conf), 4)}
    return fields


def refine_fields_with_llm(text: str, fields: Dict[str, Any], document_type: str) -> Dict[str, Any]:
    """Ask the local LLM to refine/complete extracted fields (degraded safely)."""
    if not fields:
        return fields
    prompt = (
        "Extract structured fields from the document text. Return ONLY a JSON object where "
        f"keys are from {list(fields.keys())} and values are strings. Skip fields not present.\n\n"
        f"Document text:\n{text[:2500]}"
    )
    raw = ollama_client.chat(prompt, system="You are a careful field-extraction assistant.")
    if not raw:
        return fields
    parsed = ollama_client._parse_json(raw)
    if not parsed:
        return fields
    for key, value in parsed.items():
        if key in fields and isinstance(value, str) and value.strip():
            fields[key] = {"value": value.strip(), "confidence": round(max(fields[key].get("confidence", 0.5), 0.6), 4)}
    return fields
