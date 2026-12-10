import logging
import httpx
from fastapi.testclient import TestClient
from app.config import Settings
from app.main import create_app
from app import main as main_module
from app import providers as providers_module
from app.providers import GeminiProvider, ProviderUpstreamError


def _make_settings(*, api_key: str = "", provider: str = "openai") -> Settings:
    return Settings(
        ai_provider=provider,
        ai_api_key=api_key,
        ai_model="gpt-4o-mini",
        ai_base_url="",
        backend_host="127.0.0.1",
        backend_port=8000,
        allowed_origins=("http://localhost:5173",),
        ai_timeout_seconds=30,
    )


def _sample_payload(**overrides):
    base = {
        "repository": {
            "owner": "pmndrs",
            "name": "zustand",
            "default_branch": "main",
            "description": "Bear necessities for state management in React",
            "primary_language": "TypeScript",
        },
        "action": "qa",
        "question": "Explain how react.ts connects to vanilla.ts",
        "selected_file": "src/react.ts",
        "context_files": [
            {
                "path": "src/react.ts",
                "language": "TypeScript",
                "start_line": 1,
                "end_line": 3,
                "content": "import { createStore } from './vanilla';\nexport function useStore() {\n  return createStore;\n}",
                "reason": "Selected file",
            },
            {
                "path": "src/vanilla.ts",
                "language": "TypeScript",
                "start_line": 1,
                "end_line": 2,
                "content": "export const createStore = () => ({});",
                "reason": "Imported by selected file",
            },
        ],
        "dependency_summary": {
            "files_analyzed": 50,
            "internal_dependencies": 44,
            "external_packages": ["react"],
            "top_imported_files": ["src/vanilla.ts"],
            "circular_dependencies": [],
            "selected_file_imports": ["src/vanilla.ts"],
            "selected_file_dependents": [],
            "selected_file_symbols": ["useStore"],
        },
        "history": [],
    }
    base.update(overrides)
    return base


def test_health_check_without_api_key():
    app = create_app(_make_settings(api_key=""))
    client = TestClient(app)
    resp = client.get("/api/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["provider_configured"] is False
    assert body["provider"] == "openai"


def test_assistant_returns_503_when_api_key_missing():
    app = create_app(_make_settings(api_key="your_provider_api_key_here"))
    client = TestClient(app)
    resp = client.post("/api/assistant", json=_sample_payload())
    assert resp.status_code == 503
    body = resp.json()
    assert body["code"] == "API_KEY_NOT_CONFIGURED"
    assert "backend/.env" in body["detail"]


def test_invalid_requests_are_rejected():
    app = create_app(_make_settings(api_key="sk-test-123"))
    client = TestClient(app)

    # Invalid owner
    bad_owner = _sample_payload()
    bad_owner["repository"]["owner"] = "../evil"
    assert client.post("/api/assistant", json=bad_owner).status_code == 422

    # Blank question
    assert client.post("/api/assistant", json=_sample_payload(question="   ")).status_code == 422

    # Path traversal in context file
    bad_path = _sample_payload()
    bad_path["context_files"][0]["path"] = "../../etc/passwd"
    assert client.post("/api/assistant", json=bad_path).status_code == 422


def test_provider_error_handling_never_leaks_secret(monkeypatch):
    secret = "sk-super-secret-value-9999"

    class FailingProvider:
        async def generate(self, **kwargs):
            raise ProviderUpstreamError(
                "OpenAI rate limit exceeded. Please wait briefly and try again.",
                status_code=429,
                code="PROVIDER_RATE_LIMIT",
            )

    monkeypatch.setattr(main_module, "create_provider", lambda _s: FailingProvider())
    app = create_app(_make_settings(api_key=secret))
    client = TestClient(app)

    resp = client.post("/api/assistant", json=_sample_payload())
    assert resp.status_code == 429
    assert resp.json()["code"] == "PROVIDER_RATE_LIMIT"
    assert secret not in resp.text


def test_assistant_filters_invented_references(monkeypatch):
    class MockGroundedProvider:
        async def generate(self, **kwargs):
            # Ensure untrusted source wrapper and line numbers were passed in prompt
            assert "<untrusted_repository_source>" in kwargs["user_prompt"]
            assert "1: import { createStore }" in kwargs["user_prompt"]
            return {
                "answer": "### Explanation\n`src/react.ts` imports `createStore` from `src/vanilla.ts`.",
                "references": [
                    {
                        "file_path": "src/react.ts",
                        "line_range": "1-3",
                        "reason": "Defines useStore and imports vanilla.ts",
                    },
                    {
                        "file_path": "src/hallucinated-file.ts",
                        "line_range": "L10-L20",
                        "reason": "Invented file that was not retrieved",
                    },
                ],
            }

    monkeypatch.setattr(main_module, "create_provider", lambda _s: MockGroundedProvider())
    app = create_app(_make_settings(api_key="sk-valid-mock"))
    client = TestClient(app)

    resp = client.post("/api/assistant", json=_sample_payload())
    assert resp.status_code == 200
    body = resp.json()
    assert len(body["references"]) == 1
    assert body["references"][0]["file_path"] == "src/react.ts"
    assert body["references"][0]["line_range"] == "L1-3"
    assert body["retrieved_files"] == ["src/react.ts", "src/vanilla.ts"]


def _patch_gemini_http_response(monkeypatch, *, status_code: int, json_body: dict):
    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def post(self, url, headers=None, json=None):
            req = httpx.Request("POST", url, headers=headers)
            return httpx.Response(status_code=status_code, json=json_body, request=req)

    monkeypatch.setattr(providers_module.httpx, "AsyncClient", FakeAsyncClient)


def test_gemini_503_temporary_unavailable_mapped_and_logged_safely(monkeypatch, caplog):
    secret = "AIzaSyFakeSecretValue1234567890"
    _patch_gemini_http_response(
        monkeypatch,
        status_code=503,
        json_body={
            "error": {
                "code": 503,
                "message": "This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.",
                "status": "UNAVAILABLE",
            }
        },
    )
    settings = Settings(
        ai_provider="gemini",
        ai_api_key=secret,
        ai_model="gemini-2.5-flash",
        ai_base_url="",
        backend_host="127.0.0.1",
        backend_port=8000,
        allowed_origins=("http://localhost:5173",),
        ai_timeout_seconds=30,
    )
    app = create_app(settings)
    client = TestClient(app)

    with caplog.at_level(logging.WARNING):
        resp = client.post("/api/assistant", json=_sample_payload())

    assert resp.status_code == 503
    body = resp.json()
    assert body["code"] == "PROVIDER_UNAVAILABLE"
    assert "temporarily unavailable" in body["detail"].lower()
    assert secret not in resp.text
    assert secret not in caplog.text
    assert "upstream_status=503" in caplog.text
    assert "category=temporary_unavailable" in caplog.text
    assert "high demand" in caplog.text.lower()


def test_gemini_error_categories_distinguished(monkeypatch, caplog):
    secret = "AIzaSyFakeSecretValue9876543210"
    settings = Settings(
        ai_provider="gemini",
        ai_api_key=secret,
        ai_model="gemini-nonexistent-model",
        ai_base_url="",
        backend_host="127.0.0.1",
        backend_port=8000,
        allowed_origins=("http://localhost:5173",),
        ai_timeout_seconds=30,
    )
    app = create_app(settings)
    client = TestClient(app)

    cases = [
        (
            429,
            {"error": {"code": 429, "message": "Quota exceeded for quota metric.", "status": "RESOURCE_EXHAUSTED"}},
            429,
            "PROVIDER_RATE_LIMIT",
            "category=rate_limit",
        ),
        (
            404,
            {"error": {"code": 404, "message": "models/gemini-nonexistent-model is not found for API version v1beta.", "status": "NOT_FOUND"}},
            400,
            "PROVIDER_INVALID_MODEL",
            "category=invalid_model",
        ),
        (
            403,
            {"error": {"code": 403, "message": "API key not valid. Please pass a valid API key.", "status": "PERMISSION_DENIED"}},
            502,
            "PROVIDER_AUTH_ERROR",
            "category=authentication",
        ),
    ]

    for upstream_status, payload, expected_http, expected_code, expected_category in cases:
        caplog.clear()
        _patch_gemini_http_response(monkeypatch, status_code=upstream_status, json_body=payload)
        with caplog.at_level(logging.WARNING):
            resp = client.post("/api/assistant", json=_sample_payload())

        assert resp.status_code == expected_http
        assert resp.json()["code"] == expected_code
        assert expected_category in caplog.text
        assert secret not in resp.text
        assert secret not in caplog.text


def test_gemini_provider_preserves_abstraction():
    provider = GeminiProvider(api_key="test-key", model="gemini-2.5-flash")
    assert provider.model == "gemini-2.5-flash"


def test_http_422_returns_structured_validation_details_and_logs_safely(caplog):
    secret = "AIzaSySecretKeyNeverLogged123456"
    app = create_app(_make_settings(api_key=secret))
    client = TestClient(app)

    bad_payload = _sample_payload(question="   ")
    bad_payload["repository"]["owner"] = "../invalid-owner"

    with caplog.at_level(logging.WARNING):
        resp = client.post("/api/assistant", json=bad_payload)

    assert resp.status_code == 422
    body = resp.json()
    assert body["code"] == "VALIDATION_ERROR"
    assert isinstance(body["detail"], str)
    assert "Request validation failed" in body["detail"]
    assert isinstance(body["errors"], list)
    fields = {err["field"] for err in body["errors"]}
    assert "question" in fields
    assert "repository.owner" in fields
    assert secret not in caplog.text
    assert "../invalid-owner" not in caplog.text


def test_oversized_question_and_history_return_structured_422():
    app = create_app(_make_settings(api_key="sk-test-valid"))
    client = TestClient(app)

    oversized_question = "q" * 2001
    resp_question = client.post(
        "/api/assistant",
        json=_sample_payload(question=oversized_question),
    )
    assert resp_question.status_code == 422
    q_body = resp_question.json()
    assert q_body["code"] == "VALIDATION_ERROR"
    assert any(err["field"] == "question" for err in q_body["errors"])

    oversized_history_turn = "x" * 4001
    resp_history = client.post(
        "/api/assistant",
        json=_sample_payload(
            history=[{"role": "assistant", "content": oversized_history_turn}]
        ),
    )
    assert resp_history.status_code == 422
    h_body = resp_history.json()
    assert h_body["code"] == "VALIDATION_ERROR"
    assert any(err["field"] == "history.0.content" for err in h_body["errors"])


def _sample_codegen_payload(**overrides):
    base = {
        "repository": {
            "owner": "pmndrs",
            "name": "zustand",
            "default_branch": "main",
            "description": "Bear necessities for state management in React",
            "primary_language": "TypeScript",
        },
        "mode": "create",
        "prompt": "Create a logger middleware helper.",
        "target_file_path": "src/middleware/logger.ts",
        "original_code": None,
        "context_files": [
            {
                "path": "src/vanilla.ts",
                "language": "TypeScript",
                "start_line": 1,
                "end_line": 5,
                "content": "export const createStore = () => ({});",
                "reason": "Core store implementation",
            }
        ],
        "dependency_summary": {
            "files_analyzed": 12,
            "internal_dependencies": 8,
            "external_packages": ["react"],
            "top_imported_files": ["src/vanilla.ts"],
            "circular_dependencies": [],
            "selected_file_imports": [],
            "selected_file_dependents": [],
            "selected_file_symbols": ["createStore"],
        },
    }
    base.update(overrides)
    return base


def test_generate_code_create_mode_and_no_disk_writes(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)

    class MockCreateProvider:
        async def generate(self, **kwargs):
            assert "<untrusted_repository_source>" in kwargs["user_prompt"]
            assert callable(kwargs.get("response_parser"))
            return {
                "mode": "create",
                "file_path": "src/middleware/logger.ts",
                "proposed_code": "export const logger = (fn) => (set, get, api) => fn(set, get, api);\n",
                "explanation": "Adds a typed logger middleware matching Zustand conventions.",
                "references": [
                    {
                        "file_path": "src/vanilla.ts",
                        "line_range": "L1",
                        "reason": "Matches createStore conventions",
                    },
                    {
                        "file_path": "src/invented.ts",
                        "line_range": "L1-L5",
                        "reason": "Should be filtered out",
                    },
                ],
            }

    monkeypatch.setattr(main_module, "create_provider", lambda _s: MockCreateProvider())
    app = create_app(_make_settings(api_key="sk-codegen-test"))
    client = TestClient(app)

    resp = client.post("/api/assistant/generate-code", json=_sample_codegen_payload())
    assert resp.status_code == 200
    body = resp.json()
    assert body["mode"] == "create"
    assert body["file_path"] == "src/middleware/logger.ts"
    assert body["original_code"] == ""
    assert "export const logger" in body["proposed_code"]
    assert body["review_only"] is True
    assert body["applied"] is False
    assert [r["file_path"] for r in body["references"]] == ["src/vanilla.ts"]
    assert list(tmp_path.iterdir()) == []


def test_generate_code_modify_mode_preserves_original_and_requires_non_empty_original(monkeypatch, tmp_path):
    monkeypatch.chdir(tmp_path)
    original_src = "export const createStore = () => ({ count: 0 });\n"

    class MockModifyProvider:
        async def generate(self, **kwargs):
            assert original_src.strip() in kwargs["user_prompt"]
            return {
                "mode": "modify",
                "file_path": "src/vanilla.ts",
                "proposed_code": "export const createStore = (init = 0) => ({ count: init });\n",
                "explanation": "Adds configurable initial count parameter.",
                "references": [
                    {
                        "file_path": "src/vanilla.ts",
                        "line_range": "1",
                        "reason": "Updated createStore signature",
                    }
                ],
            }

    monkeypatch.setattr(main_module, "create_provider", lambda _s: MockModifyProvider())
    app = create_app(_make_settings(api_key="sk-codegen-test"))
    client = TestClient(app)

    resp = client.post(
        "/api/assistant/generate-code",
        json=_sample_codegen_payload(
            mode="modify",
            prompt="Allow passing initial count.",
            target_file_path="src/vanilla.ts",
            original_code=original_src,
        ),
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["mode"] == "modify"
    assert body["file_path"] == "src/vanilla.ts"
    assert body["original_code"] == original_src
    assert "init = 0" in body["proposed_code"]
    assert body["review_only"] is True
    assert body["applied"] is False
    assert list(tmp_path.iterdir()) == []


def test_generate_code_rejects_invalid_paths_missing_original_and_oversized_target():
    app = create_app(_make_settings(api_key="sk-codegen-test"))
    client = TestClient(app)

    for bad_path in ["../secret.ts", "/etc/passwd", "src\\win.ts", "C:\\temp\\a.ts", "src//a.ts"]:
        resp = client.post(
            "/api/assistant/generate-code",
            json=_sample_codegen_payload(target_file_path=bad_path),
        )
        assert resp.status_code == 422
        assert resp.json()["code"] == "VALIDATION_ERROR"

    # modify without original_code rejected
    resp_missing_orig = client.post(
        "/api/assistant/generate-code",
        json=_sample_codegen_payload(mode="modify", target_file_path="src/vanilla.ts", original_code="   "),
    )
    assert resp_missing_orig.status_code == 422

    # oversized original_code rejected cleanly instead of silently truncating
    resp_oversized = client.post(
        "/api/assistant/generate-code",
        json=_sample_codegen_payload(
            mode="modify",
            target_file_path="src/vanilla.ts",
            original_code="a" * 50001,
        ),
    )
    assert resp_oversized.status_code == 422


def test_generate_code_rejects_malformed_empty_and_unexpected_ai_outputs(monkeypatch):
    bad_raw_texts = [
        "",
        "Here is your code without JSON",
        '{"mode": "modify", "file_path": "src/vanilla.ts", "proposed_code": "x"}',  # mode mismatch
        '{"mode": "create", "file_path": "", "proposed_code": "export const x = 1;"}',  # missing path
        '{"mode": "create", "file_path": "../../evil.ts", "proposed_code": "export const x = 1;"}',  # traversal
        '{"mode": "create", "file_path": "src/other.ts", "proposed_code": "export const x = 1;"}',  # unexpected path
        '{"mode": "create", "file_path": "src/middleware/logger.ts", "proposed_code": "   "}',  # empty code
    ]

    for raw in bad_raw_texts:
        _patch_gemini_http_response(
            monkeypatch,
            status_code=200,
            json_body={"candidates": [{"content": {"parts": [{"text": raw}]}}]},
        )
        app = create_app(
            Settings(
                ai_provider="gemini",
                ai_api_key="AIzaSyFakeKeyValue1234567890",
                ai_model="gemini-2.5-flash",
                ai_base_url="",
                backend_host="127.0.0.1",
                backend_port=8000,
                allowed_origins=("http://localhost:5173",),
                ai_timeout_seconds=30,
            )
        )
        client = TestClient(app)
        resp = client.post("/api/assistant/generate-code", json=_sample_codegen_payload())
        assert resp.status_code == 502
        assert resp.json()["code"] in {"PROVIDER_MALFORMED_RESPONSE", "PROVIDER_INVALID_OUTPUT"}


def test_generate_code_handles_provider_errors_gracefully(monkeypatch):
    for upstream_status, payload, expected_http, expected_code in [
        (
            429,
            {"error": {"code": 429, "message": "Quota exceeded", "status": "RESOURCE_EXHAUSTED"}},
            429,
            "PROVIDER_RATE_LIMIT",
        ),
        (
            503,
            {"error": {"code": 503, "message": "Model unavailable", "status": "UNAVAILABLE"}},
            503,
            "PROVIDER_UNAVAILABLE",
        ),
    ]:
        _patch_gemini_http_response(monkeypatch, status_code=upstream_status, json_body=payload)
        app = create_app(
            Settings(
                ai_provider="gemini",
                ai_api_key="AIzaSyFakeKeyValue1234567890",
                ai_model="gemini-2.5-flash",
                ai_base_url="",
                backend_host="127.0.0.1",
                backend_port=8000,
                allowed_origins=("http://localhost:5173",),
                ai_timeout_seconds=30,
            )
        )
        client = TestClient(app)
        resp = client.post("/api/assistant/generate-code", json=_sample_codegen_payload())
        assert resp.status_code == expected_http
        assert resp.json()["code"] == expected_code

    class TimeoutClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def post(self, url, headers=None, json=None):
            raise httpx.ReadTimeout("timed out")

    monkeypatch.setattr(providers_module.httpx, "AsyncClient", TimeoutClient)
    app = create_app(
        Settings(
            ai_provider="gemini",
            ai_api_key="AIzaSyFakeKeyValue1234567890",
            ai_model="gemini-2.5-flash",
            ai_base_url="",
            backend_host="127.0.0.1",
            backend_port=8000,
            allowed_origins=("http://localhost:5173",),
            ai_timeout_seconds=30,
        )
    )
    client = TestClient(app)
    resp_timeout = client.post("/api/assistant/generate-code", json=_sample_codegen_payload())
    assert resp_timeout.status_code == 504
    assert resp_timeout.json()["code"] == "PROVIDER_TIMEOUT"


def test_generate_code_rejects_examples_demo_prefix_mismatch_and_preserves_explicit_examples_path(
    monkeypatch,
):
    captured_prompts = []

    class CapturingMismatchProvider:
        def __init__(self, returned_path: str):
            self.returned_path = returned_path

        async def generate(self, **kwargs):
            captured_prompts.append((kwargs["system_prompt"], kwargs["user_prompt"]))
            return {
                "mode": "create",
                "file_path": self.returned_path,
                "proposed_code": "export function Button() { return <button />; }\n",
                "explanation": "Adds Button component.",
                "references": [],
            }

    app = create_app(_make_settings(api_key="sk-codegen-test"))
    client = TestClient(app)

    # 1. Explicit target_file_path="src/components/Button.jsx" + provider prefixed examples/demo/
    monkeypatch.setattr(
        main_module,
        "create_provider",
        lambda _s: CapturingMismatchProvider("examples/demo/src/components/Button.jsx"),
    )
    resp_mismatch = client.post(
        "/api/assistant/generate-code",
        json=_sample_codegen_payload(
            prompt="Create a reusable button component.",
            target_file_path="src/components/Button.jsx",
        ),
    )
    assert resp_mismatch.status_code == 502
    assert resp_mismatch.json()["code"] == "PROVIDER_INVALID_OUTPUT"
    assert "examples/demo/src/components/Button.jsx" in resp_mismatch.json()["detail"]
    sys_prompt, usr_prompt = captured_prompts[-1]
    assert 'MUST set "file_path" to the exact string "src/components/Button.jsx"' in sys_prompt
    assert "TARGET FILE PATH: src/components/Button.jsx" in usr_prompt

    # 2. Target omitted from field, explicitly requested in prompt + provider prefixed examples/demo/
    resp_prompt_mismatch = client.post(
        "/api/assistant/generate-code",
        json=_sample_codegen_payload(
            prompt="Create src/components/Button.jsx with primary variant.",
            target_file_path=None,
        ),
    )
    assert resp_prompt_mismatch.status_code == 502
    assert resp_prompt_mismatch.json()["code"] == "PROVIDER_INVALID_OUTPUT"
    assert "src/components/Button.jsx" in resp_prompt_mismatch.json()["detail"]

    # 3. Legitimate explicit path inside examples/ is preserved when returned accurately
    resp_explicit_example = client.post(
        "/api/assistant/generate-code",
        json=_sample_codegen_payload(
            prompt="Create a demo button component.",
            target_file_path="examples/demo/src/components/Button.jsx",
        ),
    )
    assert resp_explicit_example.status_code == 200
    assert (
        resp_explicit_example.json()["file_path"]
        == "examples/demo/src/components/Button.jsx"
    )
