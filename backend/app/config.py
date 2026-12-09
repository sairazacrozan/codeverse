from dataclasses import dataclass
from pathlib import Path
import os
from dotenv import load_dotenv

BACKEND_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BACKEND_DIR / ".env", override=False)

DEFAULT_MODELS = {
    "openai": "gpt-4o-mini",
    "gemini": "gemini-2.5-flash",
    "anthropic": "claude-3-5-haiku-latest",
    "openai_compatible": "gpt-4o-mini",
}

PLACEHOLDER_KEYS = {
    "",
    "your_provider_api_key_here",
    "your_api_key_here",
    "changeme",
    "replace_me",
}


@dataclass(frozen=True)
class Settings:
    ai_provider: str
    ai_api_key: str
    ai_model: str
    ai_base_url: str
    backend_host: str
    backend_port: int
    allowed_origins: tuple[str, ...]
    ai_timeout_seconds: int

    @property
    def is_provider_configured(self) -> bool:
        return bool(self.ai_api_key and self.ai_api_key.strip() not in PLACEHOLDER_KEYS)


def _resolve_api_key(provider: str) -> str:
    direct = os.getenv("AI_API_KEY", "").strip()
    if direct and direct not in PLACEHOLDER_KEYS:
        return direct

    fallback_env = {
        "openai": "OPENAI_API_KEY",
        "gemini": "GEMINI_API_KEY",
        "anthropic": "ANTHROPIC_API_KEY",
    }.get(provider)

    if fallback_env:
        val = os.getenv(fallback_env, "").strip()
        if val and val not in PLACEHOLDER_KEYS:
            return val

    return ""


def load_settings() -> Settings:
    provider = os.getenv("AI_PROVIDER", "openai").strip().lower() or "openai"
    if provider not in DEFAULT_MODELS:
        provider = "openai"

    api_key = _resolve_api_key(provider)
    model = os.getenv("AI_MODEL", "").strip() or DEFAULT_MODELS[provider]
    base_url = os.getenv("AI_BASE_URL", "").strip().rstrip("/")

    frontend_origin = os.getenv("FRONTEND_ORIGIN", "http://localhost:5173").strip().rstrip("/")
    production_origin = os.getenv("PRODUCTION_ORIGIN", "").strip().rstrip("/")

    origins = []
    for candidate in (
        frontend_origin,
        "http://127.0.0.1:5173",
        "http://localhost:5173",
        production_origin,
    ):
        if candidate and candidate not in origins:
            origins.append(candidate)

    try:
        timeout_raw = int(os.getenv("AI_TIMEOUT_SECONDS", "45"))
    except ValueError:
        timeout_raw = 45
    timeout_seconds = max(5, min(120, timeout_raw))

    try:
        port = int(os.getenv("BACKEND_PORT", "8000"))
    except ValueError:
        port = 8000

    return Settings(
        ai_provider=provider,
        ai_api_key=api_key,
        ai_model=model,
        ai_base_url=base_url,
        backend_host=os.getenv("BACKEND_HOST", "127.0.0.1").strip() or "127.0.0.1",
        backend_port=port,
        allowed_origins=tuple(origins),
        ai_timeout_seconds=timeout_seconds,
    )
