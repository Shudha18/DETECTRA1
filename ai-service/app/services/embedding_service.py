"""
Embedding Service — real SentenceTransformers implementation.

Singleton model lifecycle. Loads the model once on first use.
"""
import logging
from typing import List, Optional

import numpy as np

logger = logging.getLogger(__name__)

_model = None
_model_name = None
_init_error: Optional[str] = None


def _get_model(model_name: str = "all-MiniLM-L6-v2"):
    """Lazy-load the SentenceTransformer model as a singleton."""
    global _model, _model_name, _init_error
    if _model is not None and _model_name == model_name:
        return _model
    try:
        from sentence_transformers import SentenceTransformer
        _model = SentenceTransformer(model_name)
        _model_name = model_name
        _init_error = None
        logger.info(f"Loaded embedding model: {model_name}")
        return _model
    except Exception as e:
        logger.warning(f"Failed to load embedding model {model_name}: {e}")
        _model = None
        _model_name = None
        _init_error = str(e)
        return None


def available(model_name: str = "all-MiniLM-L6-v2") -> bool:
    """Honest availability: reports whether THIS process holds the real
    SentenceTransformer model in memory right now (not a config flag)."""
    from .embedding_service import _model, _model_name
    return _model is not None and _model_name == model_name


def last_error() -> Optional[str]:
    """Return the last load-failure reason (None if the model is loaded)."""
    from .embedding_service import _init_error, _model
    if _model is not None:
        return None
    return _init_error


def embed_text(text: str, model_name: str = "all-MiniLM-L6-v2") -> List[float]:
    """Encode a single text into an embedding vector."""
    model = _get_model(model_name)
    if model is None:
        dim = 384
        return [0.0] * dim
    try:
        embedding = model.encode([text], normalize_embeddings=True)
        return embedding[0].tolist()
    except Exception as e:
        logger.warning(f"Embedding failed: {e}")
        dim = 384
        return [0.0] * dim


def embed_texts(texts: List[str], model_name: str = "all-MiniLM-L6-v2") -> List[List[float]]:
    """Encode multiple texts into embedding vectors."""
    model = _get_model(model_name)
    dim = 384
    if model is None:
        return [[0.0] * dim for _ in texts]
    if not texts:
        return []
    try:
        embeddings = model.encode(texts, normalize_embeddings=True, show_progress_bar=False)
        return [emb.tolist() for emb in embeddings]
    except Exception as e:
        logger.warning(f"Batch embedding failed: {e}")
        return [[0.0] * dim for _ in texts]


def compute_similarity(vec_a: List[float], vec_b: List[float]) -> float:
    """Compute cosine similarity between two vectors (assumed normalized)."""
    try:
        a = np.array(vec_a, dtype=np.float32)
        b = np.array(vec_b, dtype=np.float32)
        if a.shape != b.shape or a.shape[0] == 0:
            return 0.0
        return float(np.dot(a, b))
    except Exception:
        return 0.0
