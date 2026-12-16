from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class OCRRequest(BaseModel):
    file_url: str
    document_type: Optional[str] = None


class OCRResponse(BaseModel):
    text: str
    confidence: float
    bounding_boxes: List[Dict[str, Any]] = Field(default_factory=list)
    metadata: Dict[str, Any] = Field(default_factory=dict)


class VerifyRequest(BaseModel):
    document_data: Dict[str, Any]
    document_type: str


class VerifyResponse(BaseModel):
    # The AI service never declares a document "valid" — a human officer makes
    # the final decision. `is_valid` is therefore always None and is typed as
    # Optional so the advisory payload validates instead of raising a 500.
    is_valid: Optional[bool] = None
    confidence: float
    issues: List[str] = Field(default_factory=list)
    extracted_fields: Dict[str, Any] = Field(default_factory=dict)
    recommendation: Optional[str] = None
    overallRisk: Optional[str] = None
    signals: List[Dict[str, Any]] = Field(default_factory=list)


class SearchRequest(BaseModel):
    query: str
    filters: Optional[Dict[str, Any]] = None


class SearchResponse(BaseModel):
    results: List[Dict[str, Any]] = Field(default_factory=list)
    total: int = 0


class SummaryRequest(BaseModel):
    text: Optional[str] = None
    document_id: Optional[str] = None


class SummaryResponse(BaseModel):
    summary: str
    key_points: List[str] = Field(default_factory=list)
    word_count: int = 0


class ContradictionRequest(BaseModel):
    documents: List[Dict[str, Any]]


class ContradictionResponse(BaseModel):
    has_contradictions: bool
    contradictions_list: List[Dict[str, Any]] = Field(default_factory=list)
    confidence: float = 0.0


class HealthResponse(BaseModel):
    status: str
    version: str
    models_loaded: Dict[str, bool] = Field(default_factory=dict)


# ---------------- Module 6: AI OCR + Document Verification ----------------

class SimilarityCandidate(BaseModel):
    documentId: str
    sha256: Optional[str] = None
    text: Optional[str] = None


class ProcessRequest(BaseModel):
    documentId: str
    documentNumber: Optional[str] = None
    mimeType: str
    fileName: Optional[str] = None
    contentBase64: str
    sha256: Optional[str] = None
    caseId: Optional[str] = None
    sensitivity: Optional[str] = None
    version: Optional[int] = None
    documentType: Optional[str] = None
    similarityCandidates: List[SimilarityCandidate] = Field(default_factory=list)


class ProcessResponse(BaseModel):
    documentId: str
    ocrText: str
    ocrConfidence: float
    pages: List[Dict[str, Any]] = Field(default_factory=list)
    classification: Dict[str, Any] = Field(default_factory=dict)
    qualityScore: float
    qualityIssues: List[Dict[str, Any]] = Field(default_factory=list)
    similarityScore: float
    exactDuplicate: bool = False
    duplicateCandidates: List[Dict[str, Any]] = Field(default_factory=list)
    anomaly: Dict[str, Any] = Field(default_factory=dict)
    fields: Dict[str, Any] = Field(default_factory=dict)
    verification: Dict[str, Any] = Field(default_factory=dict)
    modelVersion: Optional[str] = None
    documentVersion: Optional[int] = None
    ocrAvailable: bool = True
    ocrError: Optional[str] = None
    success: bool = True


class ProcessHealthResponse(BaseModel):
    status: str
    version: str
    models_loaded: Dict[str, bool] = Field(default_factory=dict)
