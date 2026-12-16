"""
Deterministic document classification rules.

These keyword/pattern rules provide advisory classification assistance and are
combined with optional Ollama assistance. They NEVER constitute a legal
determination — the type is a hint for the human officer.
"""
import re
from typing import Any, Dict, List, Tuple

# Reuse the backend's document types (kept in sync with backend constants).
DOCUMENT_TYPES = [
    "IDENTITY_DOCUMENT",
    "ADDRESS_PROOF",
    "EDUCATIONAL_DOCUMENT",
    "EMPLOYMENT_DOCUMENT",
    "LEGAL_DOCUMENT",
    "POLICE_REPORT",
    "MEDICAL_DOCUMENT",
    "COURT_DOCUMENT",
    "FINANCIAL_DOCUMENT",
    "EVIDENCE_DOCUMENT",
    "FIR",
    "COMPLAINT",
    "STATEMENT",
    "MEDICAL_REPORT",
    "FORENSIC_REPORT",
    "COURT_DOCUMENT",
    "EVIDENCE_REPORT",
    "INVESTIGATION_REPORT",
    "LEGAL_DOCUMENT",
    "OTHER",
]

# Rules: (documentType, weight, [patterns])
# Weight indicates relative strength of the signal.
RULES: List[Tuple[str, float, List[str]]] = [
    ("IDENTITY_DOCUMENT", 0.9, [
        r"\bpassport\b", r"\bdriver'?s? license\b", r"\bdriving licence\b",
        r"\bnational id\b", r"\baadhaar\b", r"\bvoter id\b", r"\bsocial security\b",
        r"\bdate of birth\b", r"\bid number\b", r"\bdocument number\b",
    ]),
    ("ADDRESS_PROOF", 0.8, [
        r"\butility bill\b", r"\belectricity bill\b", r"\baddress proof\b",
        r"\bproof of address\b", r"\bbank statement.*address\b", r"\brent agreement\b",
    ]),
    ("EDUCATIONAL_DOCUMENT", 0.85, [
        r"\btranscript\b", r"\bdiploma\b", r"\bdegree certificate\b",
        r"\bmarksheet\b", r"\bmark sheet\b", r"\bacademic\b", r"\bcertificate of completion\b",
        r"\bgpa\b", r"\bcgpa\b", r"\buniversity\b", r"\bschool leaving\b",
    ]),
    ("EMPLOYMENT_DOCUMENT", 0.8, [
        r"\bemployment letter\b", r"\boffer letter\b", r"\bappointment letter\b",
        r"\bpay slip\b", r"\bpayslip\b", r"\bsalary slip\b", r"\bwork experience\b",
        r"\bjoining letter\b", r"\bresignation\b", r"\bemployee id\b",
    ]),
    ("LEGAL_DOCUMENT", 0.75, [
        r"\bagreement\b", r"\bcontract\b", r"\baffidavit\b", r"\bnotar", r"\bdeed\b",
        r"\bpower of attorney\b", r"\blegal\b", r"\bindemnity\b", r"\bterms and conditions\b",
        r"\bjurisdiction\b", r"\bgoverning law\b",
    ]),
    ("POLICE_REPORT", 0.8, [
        r"\bfir\b", r"\bfirst information report\b", r"\bpolice report\b",
        r"\bcomplaint number\b", r"\bcrime number\b", r"\bstation diary\b",
        r"\binvestigating officer\b",
    ]),
    ("MEDICAL_DOCUMENT", 0.85, [
        r"\bmedical report\b", r"\bdischarge summary\b", r"\bdiagnosis\b",
        r"\bprescription\b", r"\bpathology\b", r"\bradiology\b", r"\blab result\b",
        r"\bblood test\b", r"\bdoctor\b", r"\bpatient\b", r"\bclinic\b",
    ]),
    ("COURT_DOCUMENT", 0.85, [
        r"\bcourt order\b", r"\bjudgment\b", r"\bverdict\b", r"\bcase no\b",
        r"\bhon'?ble court\b", r"\bcivil court\b", r"\bcriminal court\b",
        r"\bpetition\b", r"\bwrit\b", r"\bappeal\b", r"\bdistrict court\b",
    ]),
    ("FINANCIAL_DOCUMENT", 0.8, [
        r"\bbank statement\b", r"\btax\b", r"\bincome tax\b", r"\bbalance sheet\b",
        r"\bprofit and loss\b", r"\binvoice\b", r"\breceipt\b", r"\bfinancial\b",
        r"\btransaction\b", r"\baccount number\b", r"\bifsc\b", r"\bbe nef\b",
    ]),
    ("FORENSIC_REPORT", 0.85, [
        r"\bforensic\b", r"\bdna\b", r"\bfingerprint\b", r"\bballistics\b",
        r"\bautopsy\b", r"\bpost.?mortem\b", r"\btoxicology\b",
    ]),
    ("STATEMENT", 0.6, [
        r"\bwitness statement\b", r"\bstatement\b", r"\bdeposition\b",
        r"\binterview transcript\b", r"\btestimony\b",
    ]),
    ("INVESTIGATION_REPORT", 0.7, [
        r"\binvestigation report\b", r"\bcase summary\b", r"\binvestigation notes\b",
        r"\binvestigative\b", r"\bfindings\b",
    ]),
]

# Normalize a label to the closest recognized document type.
ALIASES = {
    "FIR": "FIR",
    "COMPLAINT": "COMPLAINT",
    "POLICE_REPORT": "POLICE_REPORT",
    "MEDICAL_REPORT": "MEDICAL_DOCUMENT",
    "MEDICAL_DOCUMENT": "MEDICAL_DOCUMENT",
    "FORENSIC_REPORT": "FORENSIC_REPORT",
    "COURT_DOCUMENT": "COURT_DOCUMENT",
    "COURT_ORDER": "COURT_DOCUMENT",
    "LEGAL_DOCUMENT": "LEGAL_DOCUMENT",
    "LEGAL_OPINION": "LEGAL_DOCUMENT",
    "CHARGE_SHEET": "LEGAL_DOCUMENT",
    "WITNESS_STATEMENT": "STATEMENT",
    "STATEMENT": "STATEMENT",
    "EDUCATIONAL_DOCUMENT": "EDUCATIONAL_DOCUMENT",
    "EMPLOYMENT_DOCUMENT": "EMPLOYMENT_DOCUMENT",
    "FINANCIAL_DOCUMENT": "FINANCIAL_DOCUMENT",
    "EVIDENCE_DOCUMENT": "EVIDENCE_DOCUMENT",
    "EVIDENCE_REPORT": "EVIDENCE_DOCUMENT",
    "INVESTIGATION_REPORT": "INVESTIGATION_REPORT",
    "IDENTITY_DOCUMENT": "IDENTITY_DOCUMENT",
    "ADDRESS_PROOF": "ADDRESS_PROOF",
}


def normalize_type(label: str) -> str:
    if not label:
        return "OTHER"
    key = label.strip().upper()
    if key in DOCUMENT_TYPES:
        return key
    if key in ALIASES:
        return ALIASES[key]
    return "OTHER"


def classify_by_keywords(text: str) -> Dict[str, Any]:
    """Return {documentType, confidence, indicators} using keyword rules."""
    if not text:
        return {"documentType": "OTHER", "confidence": 0.0, "indicators": [], "matched": []}

    low = text.lower()
    scores: Dict[str, float] = {}
    matched_labels: Dict[str, List[str]] = {}
    for doc_type, weight, patterns in RULES:
        for p in patterns:
            if re.search(p, low):
                scores[doc_type] = scores.get(doc_type, 0.0) + weight
                matched_labels.setdefault(doc_type, []).append(p)

    if not scores:
        return {"documentType": "OTHER", "confidence": 0.0, "indicators": [], "matched": []}

    best = max(scores.items(), key=lambda kv: kv[1])
    best_type, best_score = best
    second = max([s for t, s in scores.items() if t != best_type] or [0.0])
    # Confidence based on how much the best outranks the runner-up.
    if best_score <= 0.0:
        confidence = 0.0
    elif second <= 0.0:
        confidence = min(1.0, 0.5 + best_score / 3.0)
    else:
        confidence = min(1.0, 0.5 + (best_score - second) / (best_score + second) / 2.0)

    indicators = [f"keyword pattern matched: {m}" for m in (matched_labels.get(best_type) or [])[:5]]
    return {
        "documentType": best_type,
        "confidence": round(max(0.0, min(1.0, confidence)), 4),
        "indicators": indicators if indicators else [f"classified as {best_type} by keyword analysis"],
        "matched": matched_labels.get(best_type) or [],
        "scores": scores,
    }
