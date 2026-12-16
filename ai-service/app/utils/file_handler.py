import os
import shutil
from pathlib import Path
from typing import List, Optional, Set, Union

from fastapi import UploadFile

MAX_FILENAME_LENGTH = 255


def get_file_extension(filename: str) -> str:
    """Return the file extension without the leading dot, lowercased."""
    return Path(filename).suffix.lstrip(".").lower()


def validate_file_type(filename: str, allowed_types: Union[List[str], Set[str]]) -> bool:
    """Check that a filename's extension is in the allowed set."""
    ext = get_file_extension(filename)
    return ext in set(allowed_types)


async def save_uploaded_file(file: UploadFile, upload_dir: str) -> str:
    """Persist an uploaded file to disk and return its path."""
    Path(upload_dir).mkdir(parents=True, exist_ok=True)

    safe_name = Path(file.filename or "upload").name[:MAX_FILENAME_LENGTH]
    destination = Path(upload_dir) / safe_name

    with destination.open("wb") as buffer:
        shutil.copyfileobj(file.file, buffer)

    return str(destination)


def get_file_size(file_path: str) -> int:
    """Return the file size in bytes."""
    return os.path.getsize(file_path)


def cleanup_temp_files(directory: str) -> None:
    """Remove all files under the given directory."""
    target = Path(directory)
    if target.exists():
        shutil.rmtree(target, ignore_errors=True)
        target.mkdir(parents=True, exist_ok=True)
