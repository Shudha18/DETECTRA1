from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    APP_NAME: str = "AI Service"
    VERSION: str = "1.0.0"
    HOST: str = "0.0.0.0"
    PORT: int = 5001
    MODEL_DIR: str = "./models"
    PADDLEOCR_ENABLED: bool = True
    OLLAMA_BASE_URL: str = "http://localhost:11434"
    OLLAMA_MODEL: str = "qwen2.5"
    SENTENCE_TRANSFORMER_MODEL: str = "all-MiniLM-L6-v2"
    MAX_FILE_SIZE: int = 52428800
    ALLOWED_EXTENSIONS: str = "jpg,jpeg,png,pdf,tiff"
    CORS_ORIGINS: List[str] = [
        "http://localhost:3000",
        "http://localhost:3001",
        "http://localhost:3002",
    ]
    CORS_ORIGIN_REGEX: str = r"http://(localhost|127\.0\.0\.1):\d+"
    LOG_LEVEL: str = "INFO"

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def allowed_extensions_list(self) -> List[str]:
        return [ext.strip() for ext in self.ALLOWED_EXTENSIONS.split(",") if ext.strip()]


settings = Settings()
