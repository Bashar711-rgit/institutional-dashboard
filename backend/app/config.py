"""Application settings loaded from environment variables.

No secrets are hard-coded: SECRET_KEY must be supplied in production.
"""
from __future__ import annotations

import os
import secrets
from dataclasses import dataclass, field


def _bool(name: str, default: bool) -> bool:
    val = os.getenv(name)
    if val is None:
        return default
    return val.strip().lower() in {"1", "true", "yes", "on"}


def _normalize_db_url(url: str) -> str:
    # Render / Heroku style URLs use postgres:// ; SQLAlchemy 2 needs an explicit driver.
    if url.startswith("postgres://"):
        url = "postgresql+psycopg://" + url[len("postgres://"):]
    elif url.startswith("postgresql://"):
        url = "postgresql+psycopg://" + url[len("postgresql://"):]
    return url


@dataclass
class Settings:
    app_env: str = field(default_factory=lambda: os.getenv("APP_ENV", "development"))
    database_url: str = field(
        default_factory=lambda: _normalize_db_url(os.getenv("DATABASE_URL", "sqlite:///./idash.db"))
    )
    secret_key: str = field(default_factory=lambda: os.getenv("SECRET_KEY", ""))
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = field(default_factory=lambda: int(os.getenv("ACCESS_TOKEN_MINUTES", "480")))
    pbkdf2_iterations: int = field(default_factory=lambda: int(os.getenv("PBKDF2_ITERATIONS", "120000")))
    cors_origins: list[str] = field(
        default_factory=lambda: [o.strip() for o in os.getenv("CORS_ORIGINS", "http://localhost:5173").split(",") if o.strip()]
    )
    cors_origin_regex: str | None = field(default_factory=lambda: os.getenv("CORS_ORIGIN_REGEX") or None)
    max_upload_mb: float = field(default_factory=lambda: float(os.getenv("MAX_UPLOAD_MB", "60")))
    auto_seed_demo: bool = field(default_factory=lambda: _bool("AUTO_SEED_DEMO", True))
    demo_password: str = field(default_factory=lambda: os.getenv("DEMO_PASSWORD", ""))

    def __post_init__(self) -> None:
        if not self.secret_key:
            if self.app_env == "production":
                raise RuntimeError("SECRET_KEY must be set in production")
            # Development only: random per-process key (tokens are invalidated on restart).
            self.secret_key = secrets.token_hex(32)

    @property
    def is_sqlite(self) -> bool:
        return self.database_url.startswith("sqlite")


settings = Settings()
