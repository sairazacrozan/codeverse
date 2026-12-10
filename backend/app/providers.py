from abc import ABC, abstractmethod
from collections.abc import Callable
import json
import logging
import re
import httpx
from .config import Settings

logger = logging.getLogger("codeverse.ai.providers")

_SECRET_PATTERNS = (
    re.compile(r"AIza[0-9A-Za-z\-_]{10,}"),
    re.compile(r"\bsk-[0-9A-Za-z\-_]{10,}"),
    re.compile(r"(?i)bearer\s+[A-Za-z0-9\-._~+/]+=*"),
)


class ProviderConfigurationError(Exception):
    """Raised when no valid AI provider API key is configured on the backend."""


class ProviderUpstreamError(Exception):
    """Raised when the upstream AI provider fails, times out, or rate-limits."""

    def __init__(self, message: str, status_code: int = 502, code: str = "PROVIDER_ERROR"):
        super().__init__(message)
        self.status_code = status_code
        self.code = code


class AIProvider(ABC):
    @abstractmethod
    async def generate(
        self,
        *,
        system_prompt: str,
        user_prompt: str,
        history: list[dict],
        timeout_seconds: int,
        response_parser: Callable[[str], dict] | None = None,
    ) -> dict:
        """Send prompts to the configured AI provider and return parsed JSON output."""


def _strip_json_fences(raw_text: str) -> str:
    cleaned = (raw_text or "").strip()
    if cleaned.startswith("```"):
        lines = cleaned.splitlines()
        if len(lines) >= 3 and lines[-1].strip().startswith("```"):
            cleaned = "\n".join(lines[1:-1]).strip()
    return cleaned


def _parse_structured_output(raw_text: str) -> dict:
    cleaned = _strip_json_fences(raw_text)

    try:
        parsed = json.loads(cleaned)
        if isinstance(parsed, dict) and isinstance(parsed.get("answer"), str):
            refs = parsed.get("references")
            return {
                "answer": parsed["answer"],
                "references": refs if isinstance(refs, list) else [],
            }
    except json.JSONDecodeError:
        pass

    return {
        "answer": raw_text.strip() or "No response content returned by the AI provider.",
        "references": [],
    }


def _parse_code_generation_output(raw_text: str) -> dict:
    """Strictly parse JSON code-generation output; reject empty or malformed payloads."""
    cleaned = _strip_json_fences(raw_text)
    if not cleaned:
        raise ProviderUpstreamError(
            "AI provider returned an empty response for code generation.",
            status_code=502,
            code="PROVIDER_MALFORMED_RESPONSE",
        )

    try:
        parsed = json.loads(cleaned)
    except json.JSONDecodeError as exc:
        raise ProviderUpstreamError(
            "AI provider returned malformed JSON for code generation.",
            status_code=502,
            code="PROVIDER_MALFORMED_RESPONSE",
        ) from exc

    if not isinstance(parsed, dict):
        raise ProviderUpstreamError(
            "AI provider response must be a JSON object.",
            status_code=502,
            code="PROVIDER_MALFORMED_RESPONSE",
        )

    return parsed


def _sanitize_diagnostic_text(text: str, max_length: int = 300) -> str:
    cleaned = " ".join(str(text or "").split())
    for pattern in _SECRET_PATTERNS:
        cleaned = pattern.sub("[REDACTED]", cleaned)
    if len(cleaned) > max_length:
        return f"{cleaned[:max_length]}..."
    return cleaned


def _extract_upstream_error_details(response: httpx.Response) -> tuple[str, str]:
    """Extract sanitized (message, upstream_status_or_code) without reading headers or secrets."""
    upstream_message = ""
    upstream_status = ""
    try:
        payload = response.json()
        if isinstance(payload, list) and payload:
            payload = payload[0]
        if isinstance(payload, dict):
            err = payload.get("error")
            if isinstance(err, dict):
                upstream_message = str(err.get("message") or "")
                upstream_status = str(err.get("status") or err.get("type") or err.get("code") or "")
            else:
                upstream_message = str(payload.get("message") or payload.get("detail") or "")
                upstream_status = str(payload.get("status") or payload.get("code") or "")
    except ValueError:
        upstream_message = response.text or ""

    if not upstream_message and response.text:
        upstream_message = response.text

    return (
        _sanitize_diagnostic_text(upstream_message),
        _sanitize_diagnostic_text(upstream_status, max_length=64),
    )


def _classify_http_error(
    provider_name: str,
    status: int,
    upstream_message: str,
    upstream_status: str,
    model: str = "",
) -> tuple[str, ProviderUpstreamError]:
    upper_status = upstream_status.upper()
    lower_msg = upstream_message.lower()

    if status == 429 or upper_status == "RESOURCE_EXHAUSTED" or "quota" in lower_msg or "rate limit" in lower_msg:
        return (
            "rate_limit",
            ProviderUpstreamError(
                f"{provider_name} rate limit or quota exceeded (HTTP {status}). Please wait briefly and try again.",
                status_code=429,
                code="PROVIDER_RATE_LIMIT",
            ),
        )

    if status in (401, 403) or upper_status in ("UNAUTHENTICATED", "PERMISSION_DENIED"):
        return (
            "authentication",
            ProviderUpstreamError(
                f"{provider_name} authentication failed (HTTP {status}). Verify the backend AI_API_KEY configuration.",
                status_code=502,
                code="PROVIDER_AUTH_ERROR",
            ),
        )

    if status == 503 or upper_status == "UNAVAILABLE" or (
        status >= 500
        and any(phrase in lower_msg for phrase in ("overloaded", "temporarily unavailable", "high demand"))
    ):
        detail = f"{provider_name} is temporarily unavailable (HTTP {status}). Please try again shortly."
        if upstream_message:
            detail = f"{detail} Upstream message: {upstream_message}"
        return (
            "temporary_unavailable",
            ProviderUpstreamError(
                detail,
                status_code=503,
                code="PROVIDER_UNAVAILABLE",
            ),
        )

    is_invalid_model = (
        status == 404
        or upper_status == "NOT_FOUND"
        or (
            status == 400
            and any(
                phrase in lower_msg
                for phrase in ("model", "not found", "not supported for generatecontent", "unknown model")
            )
        )
    )
    if is_invalid_model:
        model_label = model or "configured model"
        detail = f"{provider_name} rejected model '{model_label}' (HTTP {status}). Verify AI_MODEL in backend/.env."
        if upstream_message:
            detail = f"{detail} Upstream message: {upstream_message}"
        return (
            "invalid_model",
            ProviderUpstreamError(
                detail,
                status_code=400,
                code="PROVIDER_INVALID_MODEL",
            ),
        )

    detail = f"{provider_name} returned an upstream error (HTTP {status})."
    if upstream_message:
        detail = f"{detail} Upstream message: {upstream_message}"
    return (
        "upstream_error",
        ProviderUpstreamError(
            detail,
            status_code=502,
            code="PROVIDER_ERROR",
        ),
    )


def _map_http_error(
    provider_name: str,
    response: httpx.Response,
    *,
    model: str = "",
) -> ProviderUpstreamError:
    status = response.status_code
    upstream_message, upstream_status = _extract_upstream_error_details(response)
    category, mapped_error = _classify_http_error(
        provider_name,
        status,
        upstream_message,
        upstream_status,
        model=model,
    )
    logger.warning(
        "AI provider upstream HTTP error | provider=%s model=%s upstream_status=%s upstream_code=%s category=%s mapped_code=%s detail=%s",
        provider_name,
        model or "unknown",
        status,
        upstream_status or "none",
        category,
        mapped_error.code,
        upstream_message or "none",
    )
    return mapped_error


class OpenAIProvider(AIProvider):
    def __init__(self, api_key: str, model: str, base_url: str = ""):
        self.api_key = api_key
        self.model = model
        self.endpoint = (
            f"{base_url}/chat/completions"
            if base_url
            else "https://api.openai.com/v1/chat/completions"
        )

    async def generate(
        self,
        *,
        system_prompt,
        user_prompt,
        history,
        timeout_seconds,
        response_parser=None,
    ):
        messages = [{"role": "system", "content": system_prompt}]
        for turn in history[-8:]:
            messages.append({"role": turn["role"], "content": turn["content"]})
        messages.append({"role": "user", "content": user_prompt})

        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }
        body = {
            "model": self.model,
            "messages": messages,
            "temperature": 0.2,
            "response_format": {"type": "json_object"},
        }

        async with httpx.AsyncClient(timeout=timeout_seconds) as client:
            try:
                resp = await client.post(self.endpoint, headers=headers, json=body)
            except httpx.TimeoutException as exc:
                logger.warning(
                    "AI provider request timed out | provider=OpenAI model=%s category=timeout timeout_s=%s",
                    self.model,
                    timeout_seconds,
                )
                raise ProviderUpstreamError(
                    "AI provider request timed out. Try asking a narrower question.",
                    status_code=504,
                    code="PROVIDER_TIMEOUT",
                ) from exc
            except httpx.RequestError as exc:
                logger.warning(
                    "AI provider network error | provider=OpenAI model=%s category=network_error error_type=%s",
                    self.model,
                    type(exc).__name__,
                )
                raise ProviderUpstreamError(
                    "Could not reach the configured AI provider endpoint.",
                    status_code=502,
                    code="PROVIDER_NETWORK_ERROR",
                ) from exc

        if resp.status_code >= 400:
            raise _map_http_error("OpenAI", resp, model=self.model)

        data = resp.json()
        content = (
            data.get("choices", [{}])[0]
            .get("message", {})
            .get("content", "")
        )
        parser = response_parser or _parse_structured_output
        return parser(content)


class GeminiProvider(AIProvider):
    def __init__(self, api_key: str, model: str):
        self.api_key = api_key
        self.model = model

    async def generate(
        self,
        *,
        system_prompt,
        user_prompt,
        history,
        timeout_seconds,
        response_parser=None,
    ):
        endpoint = (
            f"https://generativelanguage.googleapis.com/v1beta/models/{self.model}:generateContent"
        )
        contents = []
        for turn in history[-8:]:
            role = "model" if turn["role"] == "assistant" else "user"
            contents.append({"role": role, "parts": [{"text": turn["content"]}]})
        contents.append({"role": "user", "parts": [{"text": user_prompt}]})

        body = {
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "contents": contents,
            "generationConfig": {
                "temperature": 0.2,
                "responseMimeType": "application/json",
            },
        }
        headers = {
            "x-goog-api-key": self.api_key,
            "Content-Type": "application/json",
        }

        async with httpx.AsyncClient(timeout=timeout_seconds) as client:
            try:
                resp = await client.post(endpoint, headers=headers, json=body)
            except httpx.TimeoutException as exc:
                logger.warning(
                    "AI provider request timed out | provider=Gemini model=%s category=timeout timeout_s=%s",
                    self.model,
                    timeout_seconds,
                )
                raise ProviderUpstreamError(
                    "Gemini provider request timed out.",
                    status_code=504,
                    code="PROVIDER_TIMEOUT",
                ) from exc
            except httpx.RequestError as exc:
                logger.warning(
                    "AI provider network error | provider=Gemini model=%s category=network_error error_type=%s",
                    self.model,
                    type(exc).__name__,
                )
                raise ProviderUpstreamError(
                    "Could not reach the Gemini API endpoint.",
                    status_code=502,
                    code="PROVIDER_NETWORK_ERROR",
                ) from exc

        if resp.status_code >= 400:
            raise _map_http_error("Gemini", resp, model=self.model)

        data = resp.json()
        parts = (
            data.get("candidates", [{}])[0]
            .get("content", {})
            .get("parts", [])
        )
        text = "".join(part.get("text", "") for part in parts if isinstance(part, dict))
        parser = response_parser or _parse_structured_output
        return parser(text)


class AnthropicProvider(AIProvider):
    def __init__(self, api_key: str, model: str):
        self.api_key = api_key
        self.model = model

    async def generate(
        self,
        *,
        system_prompt,
        user_prompt,
        history,
        timeout_seconds,
        response_parser=None,
    ):
        messages = []
        for turn in history[-8:]:
            messages.append({"role": turn["role"], "content": turn["content"]})
        messages.append({"role": "user", "content": user_prompt})

        headers = {
            "x-api-key": self.api_key,
            "anthropic-version": "2023-06-01",
            "Content-Type": "application/json",
        }
        body = {
            "model": self.model,
            "max_tokens": 2048,
            "temperature": 0.2,
            "system": system_prompt,
            "messages": messages,
        }

        async with httpx.AsyncClient(timeout=timeout_seconds) as client:
            try:
                resp = await client.post(
                    "https://api.anthropic.com/v1/messages",
                    headers=headers,
                    json=body,
                )
            except httpx.TimeoutException as exc:
                logger.warning(
                    "AI provider request timed out | provider=Anthropic model=%s category=timeout timeout_s=%s",
                    self.model,
                    timeout_seconds,
                )
                raise ProviderUpstreamError(
                    "Anthropic provider request timed out.",
                    status_code=504,
                    code="PROVIDER_TIMEOUT",
                ) from exc
            except httpx.RequestError as exc:
                logger.warning(
                    "AI provider network error | provider=Anthropic model=%s category=network_error error_type=%s",
                    self.model,
                    type(exc).__name__,
                )
                raise ProviderUpstreamError(
                    "Could not reach the Anthropic API endpoint.",
                    status_code=502,
                    code="PROVIDER_NETWORK_ERROR",
                ) from exc

        if resp.status_code >= 400:
            raise _map_http_error("Anthropic", resp, model=self.model)

        data = resp.json()
        content_blocks = data.get("content", [])
        text = "".join(
            block.get("text", "")
            for block in content_blocks
            if isinstance(block, dict) and block.get("type") == "text"
        )
        parser = response_parser or _parse_structured_output
        return parser(text)


def create_provider(settings: Settings) -> AIProvider:
    if not settings.is_provider_configured:
        raise ProviderConfigurationError(
            "AI provider API key is not configured on the backend. Add AI_API_KEY in backend/.env."
        )

    if settings.ai_provider == "gemini":
        return GeminiProvider(settings.ai_api_key, settings.ai_model)
    if settings.ai_provider == "anthropic":
        return AnthropicProvider(settings.ai_api_key, settings.ai_model)
    return OpenAIProvider(
        settings.ai_api_key,
        settings.ai_model,
        settings.ai_base_url,
    )
