import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from .config import settings
from .models.schemas import HealthResponse
from .routes import (
    anomaly,
    classification,
    contradiction,
    ocr,
    process,
    quality,
    search,
    similarity,
    summary,
    verification,
)

logging.basicConfig(
    level=getattr(logging, settings.LOG_LEVEL.upper(), logging.INFO),
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger(__name__)


class RequestSizeLimitMiddleware(BaseHTTPMiddleware):
    MAX_BODY_BYTES = 50 * 1024 * 1024  # 50 MB

    async def dispatch(self, request, call_next):
        content_length = request.headers.get("content-length")
        if content_length and int(content_length) > self.MAX_BODY_BYTES:
            return JSONResponse(status_code=413, content={"detail": "Request body too large"})
        return await call_next(request)


class RateLimitMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, max_requests: int = 120, window_seconds: int = 60):
        super().__init__(app)
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._requests = {}

    async def dispatch(self, request, call_next):
        import time
        client_ip = request.client.host if request.client else "unknown"
        now = time.time()
        window_start = now - self.window_seconds

        if client_ip not in self._requests:
            self._requests[client_ip] = []

        self._requests[client_ip] = [t for t in self._requests[client_ip] if t > window_start]

        if len(self._requests[client_ip]) >= self.max_requests:
            return JSONResponse(
                status_code=429,
                content={"detail": "Too many requests. Please try again later."},
            )

        self._requests[client_ip].append(now)
        return await call_next(request)


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info(
        "Starting %s v%s on http://%s:%s",
        settings.APP_NAME,
        settings.VERSION,
        settings.HOST,
        settings.PORT,
    )

    def _warm_embeddings() -> None:
        try:
            from .services.embedding_service import _get_model
            _get_model(settings.SENTENCE_TRANSFORMER_MODEL)
            logger.info("Embedding model warmup complete: %s", settings.SENTENCE_TRANSFORMER_MODEL)
        except Exception as exc:  # noqa: BLE001
            logger.warning("Embedding model warmup failed: %s", exc)

    import threading
    threading.Thread(target=_warm_embeddings, name="embedding-warmup", daemon=True).start()

    yield
    logger.info("Shutting down %s", settings.APP_NAME)


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.VERSION,
    lifespan=lifespan,
)

app.add_middleware(RequestSizeLimitMiddleware)
app.add_middleware(RateLimitMiddleware)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_origin_regex=settings.CORS_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)

app.include_router(ocr.router, prefix="/api")
app.include_router(verification.router, prefix="/api")
app.include_router(quality.router, prefix="/api")
app.include_router(search.router, prefix="/api")
app.include_router(summary.router, prefix="/api")
app.include_router(contradiction.router, prefix="/api")
app.include_router(process.router, prefix="/api")
app.include_router(classification.router, prefix="/api")
app.include_router(similarity.router, prefix="/api")
app.include_router(anomaly.router, prefix="/api")

# Backend only reachable AI pipeline root.
@app.get("/api/process/health")
async def process_health():
    from .services.pipeline_service import pipeline_service
    return {
        "status": "ok",
        "version": settings.VERSION,
        "models_loaded": pipeline_service.health(),
    }


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=500,
        content={"detail": "An unexpected error occurred. Please try again later."},
    )


@app.get("/health", response_model=HealthResponse)
async def health_check() -> HealthResponse:
    from .services.pipeline_service import pipeline_service
    real = pipeline_service.health()
    logger.debug("Health check requested")
    return HealthResponse(
        status="ok",
        version=settings.VERSION,
        models_loaded=real,
    )
