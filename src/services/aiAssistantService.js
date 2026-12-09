const DEFAULT_BACKEND_URL = "http://127.0.0.1:8000";

export const MAX_QUESTION_CHARS = 2000;
export const MAX_HISTORY_TURNS = 12;
export const MAX_HISTORY_TURN_CHARS = 4000;
export const MAX_REPO_DESCRIPTION_CHARS = 1000;
export const MAX_PRIMARY_LANGUAGE_CHARS = 80;
export const MAX_SELECTED_FILE_CHARS = 500;
export const MAX_CONTEXT_REASON_CHARS = 240;
export const MAX_CONTEXT_FILES = 12;
export const MAX_CONTEXT_FILE_CHARS = 20000;
export const MAX_TOTAL_CONTEXT_CHARS = 70000;

export function getAssistantBackendUrl() {
  const configured = import.meta.env?.VITE_AI_BACKEND_URL;
  return (configured || DEFAULT_BACKEND_URL).replace(/\/+$/, "");
}

export class AssistantServiceError extends Error {
  constructor(code, message, { status = null, validationErrors = [] } = {}) {
    super(message);
    this.name = "AssistantServiceError";
    this.code = code;
    this.status = status;
    this.validationErrors = validationErrors;
  }
}

function clampString(value, maxChars) {
  const str = typeof value === "string" ? value : String(value ?? "");
  if (str.length <= maxChars) return str;
  if (maxChars <= 3) return str.slice(0, maxChars);
  return `${str.slice(0, maxChars - 3)}...`;
}

/**
 * Truncate an individual history turn while preserving both the opening topic
 * and the most recent concluding context within backend limits.
 */
export function truncateHistoryTurn(content, maxChars = MAX_HISTORY_TURN_CHARS) {
  const normalized = typeof content === "string" ? content.trim() : "";
  if (!normalized || normalized.length <= maxChars) {
    return normalized;
  }

  const marker = "\n...\n[earlier context truncated to fit limit]\n...\n";
  if (maxChars <= marker.length + 120) {
    return normalized.slice(-maxChars);
  }

  const headBudget = Math.min(800, Math.floor((maxChars - marker.length) * 0.25));
  const tailBudget = maxChars - marker.length - headBudget;
  const head = normalized.slice(0, headBudget).trimEnd();
  const tail = normalized.slice(-tailBudget).trimStart();
  const combined = `${head}${marker}${tail}`;

  return combined.length <= maxChars ? combined : combined.slice(-maxChars);
}

export function prepareHistoryForRequest(history = []) {
  if (!Array.isArray(history)) return [];

  const prepared = [];
  for (const turn of history.slice(-MAX_HISTORY_TURNS)) {
    if (!turn || (turn.role !== "user" && turn.role !== "assistant")) continue;
    const truncated = truncateHistoryTurn(turn.content, MAX_HISTORY_TURN_CHARS);
    if (!truncated) continue;
    prepared.push({
      role: turn.role,
      content: truncated,
    });
  }
  return prepared;
}

function sanitizeContextFilesForRequest(contextFiles = []) {
  if (!Array.isArray(contextFiles)) return [];

  const sanitized = [];
  let runningChars = 0;

  for (const file of contextFiles.slice(0, MAX_CONTEXT_FILES)) {
    if (!file || !file.path) continue;
    const startLine = Math.max(1, Math.min(500000, Number(file.start_line) || 1));
    const endLine = Math.max(startLine, Math.min(500000, Number(file.end_line) || startLine));
    let content = typeof file.content === "string" ? file.content : "";
    if (content.length > MAX_CONTEXT_FILE_CHARS) {
      content = content.slice(0, MAX_CONTEXT_FILE_CHARS);
    }
    if (runningChars + content.length > MAX_TOTAL_CONTEXT_CHARS) {
      continue;
    }
    runningChars += content.length;

    sanitized.push({
      path: String(file.path).slice(0, 500),
      language: clampString(file.language || "Plain Text", 60),
      start_line: startLine,
      end_line: endLine,
      content,
      reason: clampString(file.reason || "Retrieved repository context", MAX_CONTEXT_REASON_CHARS),
    });
  }

  return sanitized;
}

export function parseBackendErrorResponse(status, payload) {
  const code =
    payload?.code || (status === 422 ? "VALIDATION_ERROR" : "PROVIDER_ERROR");

  const structuredErrors = Array.isArray(payload?.errors)
    ? payload.errors
        .filter((e) => e && (e.field || e.message))
        .map((e) => ({
          field: String(e.field || "request"),
          message: String(e.message || "Invalid value."),
          type: e.type ? String(e.type) : "validation_error",
        }))
    : [];

  if (structuredErrors.length === 0 && Array.isArray(payload?.detail)) {
    for (const err of payload.detail.slice(0, 10)) {
      if (!err || typeof err !== "object") continue;
      const locParts = Array.isArray(err.loc)
        ? err.loc.filter((part) => part !== "body").map(String)
        : [];
      structuredErrors.push({
        field: locParts.length > 0 ? locParts.join(".") : "request",
        message: String(err.msg || "Invalid value."),
        type: String(err.type || "validation_error"),
      });
    }
  }

  let detail;
  if (typeof payload?.detail === "string" && payload.detail.trim()) {
    detail = payload.detail.trim();
  } else if (structuredErrors.length > 0) {
    const summary = structuredErrors
      .slice(0, 4)
      .map((e) => `${e.field}: ${e.message}`)
      .join("; ");
    detail = `Request validation failed (${summary}).`;
  } else {
    detail = `AI backend returned HTTP ${status}.`;
  }

  return {
    code,
    detail,
    validationErrors: structuredErrors,
  };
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
  const trimmedQuestion = typeof question === "string" ? question.trim() : "";
  if (!trimmedQuestion) {
    throw new AssistantServiceError(
      "VALIDATION_ERROR",
      "Question cannot be empty.",
      { validationErrors: [{ field: "question", message: "Question cannot be empty." }] }
    );
  }
  if (trimmedQuestion.length > MAX_QUESTION_CHARS) {
    throw new AssistantServiceError(
      "VALIDATION_ERROR",
      `Question is ${trimmedQuestion.length} characters, exceeding the ${MAX_QUESTION_CHARS}-character limit. Please shorten your question.`,
      {
        validationErrors: [
          {
            field: "question",
            message: `Must be at most ${MAX_QUESTION_CHARS} characters.`,
          },
        ],
      }
    );
  }

  const baseUrl = getAssistantBackendUrl();
  const safeSelectedFile =
    typeof selectedFile === "string" && selectedFile.trim()
      ? selectedFile.trim().slice(0, MAX_SELECTED_FILE_CHARS)
      : null;

  const safeHistory = prepareHistoryForRequest(history);
  const safeContextFiles = sanitizeContextFilesForRequest(contextFiles);

  let response;
  try {
    response = await fetch(`${baseUrl}/api/assistant`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        repository: {
          owner: String(repository?.owner || "").slice(0, 39),
          name: String(repository?.name || "").slice(0, 100),
          default_branch: String(repository?.defaultBranch || "main").slice(0, 150),
          description: clampString(repository?.description || "", MAX_REPO_DESCRIPTION_CHARS),
          primary_language: repository?.primaryLanguage
            ? clampString(repository.primaryLanguage, MAX_PRIMARY_LANGUAGE_CHARS)
            : null,
        },
        action,
        question: trimmedQuestion,
        selected_file: safeSelectedFile,
        context_files: safeContextFiles,
        dependency_summary: dependencySummary,
        history: safeHistory,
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
    const parsed = parseBackendErrorResponse(response.status, payload);
    throw new AssistantServiceError(parsed.code, parsed.detail, {
      status: response.status,
      validationErrors: parsed.validationErrors,
    });
  }

  return payload;
}
