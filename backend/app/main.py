import logging
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
import re

logger = logging.getLogger("codeverse.ai.api")

from .config import Settings, load_settings
from .prompts import (
    build_code_generation_system_prompt,
    build_code_generation_user_prompt,
    build_system_prompt,
    build_user_prompt,
)
from .providers import (
    ProviderConfigurationError,
    ProviderUpstreamError,
    _parse_code_generation_output,
    create_provider,
)
from .schemas import (
    AssistantRequest,
    AssistantResponse,
    CodeGenerationRequest,
    CodeGenerationResponse,
    SourceReference,
    extract_explicit_target_file_path,
    validate_repo_relative_path,
)

LINE_RANGE_RE = re.compile(r"^L?\d+(?:\s*[-–]\s*L?\d+)?$", re.IGNORECASE)


def sanitize_references(
    raw_refs: list,
    request: AssistantRequest | CodeGenerationRequest,
    extra_allowed_paths: set[str] | None = None,
) -> list[SourceReference]:
    """Only keep references pointing to files that were actually retrieved in context_files."""
    context_by_path = {f.path: f for f in request.context_files}
    allowed_extra = extra_allowed_paths or set()
    valid_refs: list[SourceReference] = []
    seen = set()

    for item in raw_refs or []:
        if not isinstance(item, dict):
            continue
        file_path = str(item.get("file_path") or "").strip()
        if file_path not in context_by_path and file_path not in allowed_extra:
            continue

        ctx_file = context_by_path.get(file_path)
        raw_range = str(item.get("line_range") or "").strip()
        if raw_range and LINE_RANGE_RE.match(raw_range):
            line_range = raw_range if raw_range.upper().startswith("L") else f"L{raw_range}"
        elif ctx_file is not None:
            line_range = f"L{ctx_file.start_line}-L{ctx_file.end_line}"
        else:
            line_range = "L1"

        default_reason = ctx_file.reason if ctx_file is not None else "Target repository file."
        reason = str(item.get("reason") or default_reason).strip()[:240]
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

    @app.post("/api/assistant/generate-code", response_model=CodeGenerationResponse)
    async def generate_code(payload: CodeGenerationRequest):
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

        resolved_target_path = (
            payload.target_file_path or extract_explicit_target_file_path(payload.prompt)
        )
        system_prompt = build_code_generation_system_prompt(
            payload.mode,
            target_file_path=resolved_target_path,
        )
        user_prompt = build_code_generation_user_prompt(
            payload,
            resolved_target_path=resolved_target_path,
        )

        try:
            result = await provider.generate(
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                history=[],
                timeout_seconds=current.ai_timeout_seconds,
                response_parser=_parse_code_generation_output,
            )
        except ProviderUpstreamError as exc:
            logger.warning(
                "Code generation failed with upstream error | provider=%s model=%s status=%s code=%s detail=%s",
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
                "Unexpected code generation error | provider=%s model=%s error_type=%s",
                current.ai_provider,
                current.ai_model,
                type(exc).__name__,
            )
            raise HTTPException(
                status_code=500,
                detail="Unexpected internal error while generating proposed code.",
            ) from exc

        try:
            validated_output = _validate_code_generation_result(
                result,
                payload,
                expected_target_path=resolved_target_path,
            )
        except ProviderUpstreamError as exc:
            logger.warning(
                "AI provider returned invalid code generation output | provider=%s model=%s code=%s detail=%s",
                current.ai_provider,
                current.ai_model,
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

        extra_allowed = {resolved_target_path} if resolved_target_path else set()
        references = sanitize_references(
            result.get("references", []) if isinstance(result, dict) else [],
            payload,
            extra_allowed_paths=extra_allowed,
        )
        retrieved_paths = [f.path for f in payload.context_files]

        return CodeGenerationResponse(
            mode=payload.mode,
            file_path=validated_output["file_path"],
            original_code=payload.original_code if payload.mode == "modify" else "",
            proposed_code=validated_output["proposed_code"],
            explanation=validated_output["explanation"],
            references=references,
            provider=current.ai_provider,
            model=current.ai_model,
            retrieved_files=retrieved_paths,
            review_only=True,
            applied=False,
        )

    return app


def _validate_code_generation_result(
    result: dict,
    payload: CodeGenerationRequest,
    expected_target_path: str | None = None,
) -> dict:
    """Strictly validate AI code generation output before returning it to the frontend."""
    if not isinstance(result, dict):
        raise ProviderUpstreamError(
            "AI provider returned an unexpected non-object response for code generation.",
            status_code=502,
            code="PROVIDER_INVALID_OUTPUT",
        )

    returned_mode = result.get("mode")
    if returned_mode not in {"create", "modify"} or returned_mode != payload.mode:
        raise ProviderUpstreamError(
            f"AI provider returned an invalid or mismatched generation mode (expected '{payload.mode}').",
            status_code=502,
            code="PROVIDER_INVALID_OUTPUT",
        )

    raw_file_path = result.get("file_path")
    if not isinstance(raw_file_path, str) or not raw_file_path.strip():
        raise ProviderUpstreamError(
            "AI provider response is missing a required repository file_path.",
            status_code=502,
            code="PROVIDER_INVALID_OUTPUT",
        )

    try:
        validated_path = validate_repo_relative_path(raw_file_path.strip())
    except ValueError as exc:
        raise ProviderUpstreamError(
            f"AI provider returned an invalid file path: {exc}",
            status_code=502,
            code="PROVIDER_INVALID_OUTPUT",
        ) from exc

    expected_path = expected_target_path or payload.target_file_path
    if expected_path and validated_path != expected_path:
        raise ProviderUpstreamError(
            f"AI provider returned unexpected file path '{validated_path}' instead of '{expected_path}'.",
            status_code=502,
            code="PROVIDER_INVALID_OUTPUT",
        )

    proposed_code = result.get("proposed_code")
    if not isinstance(proposed_code, str) or not proposed_code.strip():
        raise ProviderUpstreamError(
            "AI provider returned empty proposed_code.",
            status_code=502,
            code="PROVIDER_INVALID_OUTPUT",
        )

    explanation = result.get("explanation")
    explanation_text = (
        explanation.strip()
        if isinstance(explanation, str) and explanation.strip()
        else "Generated proposal ready for manual review."
    )

    return {
        "file_path": validated_path,
        "proposed_code": proposed_code,
        "explanation": explanation_text,
    }


app = create_app()
