const DEFAULT_BACKEND_URL = "http://127.0.0.1:8000";

export function getAssistantBackendUrl() {
  const configured = import.meta.env?.VITE_AI_BACKEND_URL;
  return (configured || DEFAULT_BACKEND_URL).replace(/\/+$/, "");
}

export class AssistantServiceError extends Error {
  constructor(code, message, { status = null } = {}) {
    super(message);
    this.name = "AssistantServiceError";
    this.code = code;
    this.status = status;
  }
}

export async function checkAssistantHealth({ signal } = {}) {
  const baseUrl = getAssistantBackendUrl();

  try {
    const response = await fetch(`${baseUrl}/api/health`, {
      method: "GET",
      signal,
    });

    if (!response.ok) {
      return {
        reachable: false,
        providerConfigured: false,
        provider: null,
        model: null,
      };
    }

    const data = await response.json();
    return {
      reachable: true,
      providerConfigured: Boolean(data.provider_configured),
      provider: data.provider || null,
      model: data.model || null,
    };
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    return {
      reachable: false,
      providerConfigured: false,
      provider: null,
      model: null,
    };
  }
}

export async function sendAssistantRequest({
  repository,
  action,
  question,
  selectedFile = null,
  contextFiles = [],
  dependencySummary = null,
  history = [],
  signal,
}) {
  const baseUrl = getAssistantBackendUrl();

  let response;
  try {
    response = await fetch(`${baseUrl}/api/assistant`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        repository: {
          owner: repository.owner,
          name: repository.name,
          default_branch: repository.defaultBranch || "main",
          description: repository.description || "",
          primary_language: repository.primaryLanguage || null,
        },
        action,
        question,
        selected_file: selectedFile || null,
        context_files: contextFiles,
        dependency_summary: dependencySummary,
        history,
      }),
      signal,
    });
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    throw new AssistantServiceError(
      "BACKEND_UNREACHABLE",
      `Could not connect to the CODEVERSE AI backend at ${baseUrl}. Make sure the FastAPI server is running.`
    );
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const code = payload?.code || (response.status === 422 ? "VALIDATION_ERROR" : "PROVIDER_ERROR");
    const detail =
      typeof payload?.detail === "string"
        ? payload.detail
        : `AI backend returned HTTP ${response.status}.`;
    throw new AssistantServiceError(code, detail, { status: response.status });
  }

  return payload;
}
