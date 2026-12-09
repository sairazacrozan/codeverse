import logging
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
import re

logger = logging.getLogger("codeverse.ai.api")

from .config import Settings, load_settings
from .prompts import build_system_prompt, build_user_prompt
from .providers import (
    ProviderConfigurationError,
    ProviderUpstreamError,
    create_provider,
)
from .schemas import AssistantRequest, AssistantResponse, SourceReference

LINE_RANGE_RE = re.compile(r"^L?\d+(?:\s*[-–]\s*L?\d+)?$", re.IGNORECASE)


def sanitize_references(raw_refs: list, request: AssistantRequest) -> list[SourceReference]:
    """Only keep references pointing to files that were actually retrieved in context_files."""
    context_by_path = {f.path: f for f in request.context_files}
    valid_refs: list[SourceReference] = []
    seen = set()

    for item in raw_refs or []:
        if not isinstance(item, dict):
            continue
        file_path = str(item.get("file_path") or "").strip()
        if file_path not in context_by_path:
            continue

        ctx_file = context_by_path[file_path]
        raw_range = str(item.get("line_range") or "").strip()
        if raw_range and LINE_RANGE_RE.match(raw_range):
            line_range = raw_range if raw_range.upper().startswith("L") else f"L{raw_range}"
        else:
            line_range = f"L{ctx_file.start_line}-L{ctx_file.end_line}"

        reason = str(item.get("reason") or ctx_file.reason).strip()[:240]
        dedup_key = (file_path, line_range)
        if dedup_key in seen:
            continue
        seen.add(dedup_key)

        valid_refs.append(
            SourceReference(
                file_path=file_path,
                line_range=line_range,
                reason=reason or "Retrieved source file evidence.",
            )
        )

    return valid_refs


def create_app(settings: Settings | None = None) -> FastAPI:
    app_settings = settings or load_settings()

    app = FastAPI(
        title="CODEVERSE AI Assistant API",
        version="1.0.0",
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(app_settings.allowed_origins),
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type"],
    )

    app.state.settings = app_settings

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(_request: Request, exc: RequestValidationError):
        formatted_errors = []
        for err in exc.errors()[:10]:
            loc_parts = [str(part) for part in err.get("loc", ()) if part != "body"]
            field_name = ".".join(loc_parts) if loc_parts else "request"
            msg = str(err.get("msg") or "Invalid value.")
            err_type = str(err.get("type") or "validation_error")
            formatted_errors.append(
                {
                    "field": field_name,
                    "message": msg,
                    "type": err_type,
                }
            )

        summary = "; ".join(f"{e['field']}: {e['message']}" for e in formatted_errors[:4])
        detail = f"Request validation failed ({summary})." if summary else "Request validation failed."

        logger.warning(
            "Assistant request failed validation | status=422 error_count=%s fields=%s",
            len(exc.errors()),
            ",".join(e["field"] for e in formatted_errors),
        )
        return JSONResponse(
            status_code=422,
            content={
                "code": "VALIDATION_ERROR",
                "detail": detail,
                "errors": formatted_errors,
            },
        )

    @app.get("/api/health")
    async def health_check():
        current: Settings = app.state.settings
        return {
            "status": "ok",
            "provider_configured": current.is_provider_configured,
            "provider": current.ai_provider,
            "model": current.ai_model,
        }

    @app.post("/api/assistant", response_model=AssistantResponse)
    async def run_assistant(payload: AssistantRequest):
        current: Settings = app.state.settings
        try:
            provider = create_provider(current)
        except ProviderConfigurationError as exc:
            return JSONResponse(
                status_code=503,
                content={
                    "code": "API_KEY_NOT_CONFIGURED",
                    "detail": str(exc),
                    "provider": current.ai_provider,
                },
            )

        system_prompt = build_system_prompt(payload.action)
        user_prompt = build_user_prompt(payload)
        history = [{"role": t.role, "content": t.content} for t in payload.history]

        try:
            result = await provider.generate(
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                history=history,
                timeout_seconds=current.ai_timeout_seconds,
            )
        except ProviderUpstreamError as exc:
            logger.warning(
                "Assistant request failed with upstream error | provider=%s model=%s status=%s code=%s detail=%s",
                current.ai_provider,
                current.ai_model,
                exc.status_code,
                exc.code,
                str(exc),
            )
            return JSONResponse(
                status_code=exc.status_code,
                content={
                    "code": exc.code,
                    "detail": str(exc),
                },
            )
        except Exception as exc:
            logger.exception(
                "Unexpected assistant error | provider=%s model=%s error_type=%s",
                current.ai_provider,
                current.ai_model,
                type(exc).__name__,
            )
            raise HTTPException(
                status_code=500,
                detail="Unexpected internal error while generating assistant response.",
            ) from exc

        references = sanitize_references(result.get("references", []), payload)
        retrieved_paths = [f.path for f in payload.context_files]

        return AssistantResponse(
            answer=result.get("answer", ""),
            references=references,
            action=payload.action,
            provider=current.ai_provider,
            model=current.ai_model,
            retrieved_files=retrieved_paths,
        )

    return app


app = create_app()
