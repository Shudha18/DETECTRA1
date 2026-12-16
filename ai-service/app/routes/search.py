"""
Search API routes — semantic and hybrid search.

IMPORTANT: Authorization is handled by the Node.js backend BEFORE
calling these endpoints. The backend sends only pre-authorized candidates.
"""
import logging
from fastapi import APIRouter, HTTPException
from ..models.schemas import SearchRequest, SearchResponse
from ..services.search_service import search_service

logger = logging.getLogger(__name__)
router = APIRouter()


@router.post("/search", response_model=SearchResponse)
async def search_content(request: SearchRequest):
    """Semantic search over pre-authorized content."""
    try:
        candidates = []
        if request.filters and isinstance(request.filters, dict):
            candidates = request.filters.get('candidates', [])

        results = search_service.search(
            query=request.query,
            candidates=candidates,
            top_k=10,
        )

        return SearchResponse(
            results=results,
            total=len(results),
        )
    except Exception as e:
        logger.exception("Search failed")
        raise HTTPException(status_code=500, detail="Search processing failed. Please try again.")


@router.post("/search/keyword")
async def keyword_search(request: SearchRequest):
    """Keyword search over pre-authorized content."""
    try:
        candidates = []
        if request.filters and isinstance(request.filters, dict):
            candidates = request.filters.get('candidates', [])

        results = search_service.keyword_search(
            query=request.query,
            candidates=candidates,
            top_k=10,
        )

        return SearchResponse(
            results=results,
            total=len(results),
        )
    except Exception as e:
        logger.exception("Keyword search failed")
        raise HTTPException(status_code=500, detail="Search processing failed. Please try again.")


@router.post("/search/hybrid")
async def hybrid_search(request: SearchRequest):
    """Hybrid search combining keyword and semantic over pre-authorized content."""
    try:
        candidates = []
        if request.filters and isinstance(request.filters, dict):
            candidates = request.filters.get('candidates', [])

        results = search_service.hybrid_search(
            query=request.query,
            candidates=candidates,
            top_k=10,
        )

        return SearchResponse(
            results=results,
            total=len(results),
        )
    except Exception as e:
        logger.exception("Hybrid search failed")
        raise HTTPException(status_code=500, detail="Search processing failed. Please try again.")
