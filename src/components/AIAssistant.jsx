import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Bot,
  Check,
  Code2,
  Copy,
  FileCode2,
  FilePenLine,
  FilePlus2,
  FolderGit2,
  Info,
  KeyRound,
  Loader2,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  User,
  Wand2,
  X,
} from "lucide-react";
import { MarkdownMessage } from "./MarkdownMessage";
import { CodeGenerationPreview } from "./CodeGenerationPreview";
import { retrieveRepositoryContext } from "../services/aiContextService";
import { fetchRepositoryFileContent } from "../services/fileViewerService";
import {
  AssistantServiceError,
  checkAssistantHealth,
  extractExplicitTargetPathFromPrompt,
  getRepoPathValidationError,
  MAX_QUESTION_CHARS,
  MAX_TARGET_CODE_CHARS,
  prepareHistoryForRequest,
  requestCodeGeneration,
  sendAssistantRequest,
} from "../services/aiAssistantService";

const ASSISTANT_ACTIONS = [
  { id: "qa", label: "Repository Q&A" },
  { id: "explain", label: "Explain Code" },
  { id: "review", label: "Code Review" },
  { id: "refactor", label: "Refactoring" },
  { id: "overview", label: "Repo Overview" },
  { id: "generate", label: "Code Gen" },
];

const SUGGESTED_QUESTIONS = [
  {
    text: "Explain this repository's architecture.",
    action: "overview",
  },
  {
    text: "Where is the application's main entry point?",
    action: "qa",
  },
  {
    text: "Explain how dependencies are connected.",
    action: "qa",
  },
  {
    text: "Find potential bugs in this repository.",
    action: "review",
  },
  {
    text: "Which files are responsible for API communication?",
    action: "qa",
  },
  {
    text: "Explain the selected file.",
    action: "explain",
    requiresSelection: true,
  },
];

export function AIAssistant({
  repo,
  treeItems,
  dependencyResult = null,
  selectedFilePath = null,
  onClearSelectedFile,
  pendingPromptRequest = null,
  onClearPendingPrompt,
  onOpenFile,
}) {
  const [action, setAction] = useState("qa");
  const [codegenMode, setCodegenMode] = useState("create");
  const [codegenTargetInput, setCodegenTargetInput] = useState("");
  const [inputValue, setInputValue] = useState("");
  const [messages, setMessages] = useState([]);
  const [status, setStatus] = useState("idle"); // idle | loading | error
  const [loadingStep, setLoadingStep] = useState("");
  const [errorInfo, setErrorInfo] = useState(null);
  const [copiedMsgId, setCopiedMsgId] = useState(null);
  const [lastFailedRequest, setLastFailedRequest] = useState(null);
  const [health, setHealth] = useState({
    checked: false,
    reachable: false,
    providerConfigured: false,
    provider: null,
    model: null,
  });

  const abortRef = useRef(null);
  const threadEndRef = useRef(null);
  const composerInputRef = useRef(null);
  const messagesRef = useRef(messages);
  const handledPromptIdRef = useRef(null);

  const blobPaths = useMemo(
    () =>
      (treeItems || [])
        .filter((item) => item && item.type === "blob" && item.path)
        .map((item) => item.path)
        .slice(0, 300),
    [treeItems]
  );

  const fileSizeByPath = useMemo(() => {
    const map = new Map();
    for (const item of treeItems || []) {
      if (item && item.type === "blob" && item.path && typeof item.size === "number") {
        map.set(item.path, item.size);
      }
    }
    return map;
  }, [treeItems]);

  const effectiveTargetInputPath =
    codegenMode === "modify"
      ? codegenTargetInput || selectedFilePath || ""
      : codegenTargetInput;

  const codegenPathValidationError =
    action === "generate" && effectiveTargetInputPath.trim()
      ? getRepoPathValidationError(effectiveTargetInputPath.trim())
      : null;

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const refreshHealth = useCallback(async () => {
    try {
      const h = await checkAssistantHealth();
      setHealth({ checked: true, ...h });
    } catch {
      setHealth({
        checked: true,
        reachable: false,
        providerConfigured: false,
        provider: null,
        model: null,
      });
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    checkAssistantHealth()
      .then((h) => {
        if (!cancelled) {
          setHealth({ checked: true, ...h });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setHealth({
            checked: true,
            reachable: false,
            providerConfigured: false,
            provider: null,
            model: null,
          });
        }
      });

    return () => {
      cancelled = true;
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, []);

  useEffect(() => {
    if (threadEndRef.current && typeof threadEndRef.current.scrollIntoView === "function") {
      threadEndRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [messages.length, status]);

  const submitQuestion = useCallback(
    async (
      questionText,
      explicitAction = action,
      explicitFile = selectedFilePath,
      explicitCodegenMode = codegenMode,
      explicitTargetPath = effectiveTargetInputPath
    ) => {
      const trimmed = (questionText || "").trim();
      if (!trimmed || status === "loading") return;

      if (trimmed.length > MAX_QUESTION_CHARS) {
        setStatus("error");
        setErrorInfo({
          code: "VALIDATION_ERROR",
          message: `Question is ${trimmed.length} characters, exceeding the ${MAX_QUESTION_CHARS}-character limit.`,
          validationErrors: [
            {
              field: "question",
              message: `Must be at most ${MAX_QUESTION_CHARS} characters.`,
            },
          ],
        });
        return;
      }

      if (explicitAction === "generate") {
        const cleanTarget = (explicitTargetPath || "").trim();
        if (explicitCodegenMode === "modify" && !cleanTarget) {
          setStatus("error");
          setErrorInfo({
            code: "INVALID_FILE_PATH",
            message: "Select or enter an existing file path before proposing a modification.",
            validationErrors: [{ field: "target_file_path", message: "Required for modify mode." }],
          });
          return;
        }
        if (cleanTarget) {
          const pathErr = getRepoPathValidationError(cleanTarget);
          if (pathErr) {
            setStatus("error");
            setErrorInfo({
              code: "INVALID_FILE_PATH",
              message: pathErr,
              validationErrors: [{ field: "target_file_path", message: pathErr }],
            });
            return;
          }
        }
      }

      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;

      const userMsgId = `u-${Date.now()}`;
      const historySnapshot = prepareHistoryForRequest(
        messagesRef.current
          .filter((m) => m.role === "user" || m.role === "assistant")
          .slice(-8)
          .map((m) => ({ role: m.role, content: m.content }))
      );

      setMessages((prev) => [
        ...prev,
        {
          id: userMsgId,
          role: "user",
          content: trimmed,
          action:
            explicitAction === "generate"
              ? `generate (${explicitCodegenMode})`
              : explicitAction,
        },
      ]);
      setInputValue("");
      setStatus("loading");
      setErrorInfo(null);
      setLoadingStep(
        explicitAction === "generate"
          ? "Fetching target file and repository context..."
          : "Retrieving relevant repository source files..."
      );

      try {
        if (explicitAction === "generate") {
          const rawTarget = (explicitTargetPath || "").trim();
          const cleanTarget =
            rawTarget ||
            (explicitCodegenMode === "create"
              ? extractExplicitTargetPathFromPrompt(trimmed)
              : null);
          let originalCode = null;

          if (explicitCodegenMode === "modify") {
            const knownSize = cleanTarget ? (fileSizeByPath.get(cleanTarget) ?? null) : null;
            const fileData = await fetchRepositoryFileContent({
              owner: repo.owner,
              repo: repo.name,
              branch: repo.defaultBranch,
              filePath: cleanTarget,
              knownSize,
              maxFileSizeBytes: 512 * 1024,
              signal: controller.signal,
            });
            if (controller.signal.aborted) return;

            if (fileData.isEmpty || !fileData.content.trim()) {
              throw new AssistantServiceError(
                "EMPTY_TARGET_FILE",
                `"${cleanTarget}" is empty and cannot be used as original source in modify mode.`
              );
            }
            if (fileData.content.length > MAX_TARGET_CODE_CHARS) {
              throw new AssistantServiceError(
                "OVERSIZED_TARGET_FILE",
                `"${cleanTarget}" (${fileData.content.length.toLocaleString()} chars) exceeds the ${MAX_TARGET_CODE_CHARS.toLocaleString()}-character limit for safe code generation and was not truncated.`
              );
            }
            originalCode = fileData.content;
          }

          const { contextFiles, dependencySummary } = await retrieveRepositoryContext({
            repo,
            treeItems,
            dependencyResult,
            question: trimmed,
            selectedFile: cleanTarget || explicitFile,
            action: explicitCodegenMode === "modify" ? "refactor" : "qa",
            signal: controller.signal,
          });
          if (controller.signal.aborted) return;

          const filteredContext =
            explicitCodegenMode === "modify" && cleanTarget
              ? contextFiles.filter((f) => f.path !== cleanTarget)
              : contextFiles;

          setLoadingStep(
            `Generating ${
              explicitCodegenMode === "modify" ? "modification proposal" : "new file proposal"
            } (${filteredContext.length} context file${
              filteredContext.length === 1 ? "" : "s"
            })...`
          );

          const result = await requestCodeGeneration({
            repository: repo,
            mode: explicitCodegenMode,
            prompt: trimmed,
            targetFilePath: cleanTarget,
            originalCode,
            contextFiles: filteredContext,
            dependencySummary,
            signal: controller.signal,
          });
          if (controller.signal.aborted) return;

          setMessages((prev) => [
            ...prev,
            {
              id: `a-${Date.now()}`,
              role: "assistant",
              content: result.explanation,
              codegenResult: result,
              references: result.references || [],
              retrievedFiles: result.retrieved_files || [],
              action: `codegen · ${result.mode}`,
              provider: result.provider,
              model: result.model,
            },
          ]);
          setStatus("idle");
          setLoadingStep("");
          setLastFailedRequest(null);
          return;
        }

        const {
          contextFiles,
          dependencySummary,
          effectiveSelectedFile,
          retrievalMeta,
        } = await retrieveRepositoryContext({
          repo,
          treeItems,
          dependencyResult,
          question: trimmed,
          selectedFile: explicitFile,
          action: explicitAction,
          signal: controller.signal,
        });

        if (controller.signal.aborted) return;

        setLoadingStep(
          `Generating grounded response (${contextFiles.length} file${
            contextFiles.length === 1 ? "" : "s"
          } retrieved)...`
        );

        const result = await sendAssistantRequest({
          repository: repo,
          action: explicitAction,
          question: trimmed,
          selectedFile: effectiveSelectedFile,
          contextFiles,
          dependencySummary,
          history: historySnapshot,
          signal: controller.signal,
        });

        if (controller.signal.aborted) return;

        let scopeNotice = null;
        if (retrievalMeta?.scopeWarning) {
          scopeNotice = retrievalMeta.scopeWarning;
        } else if (retrievalMeta?.noRelevantMatches && contextFiles.length === 0) {
          scopeNotice = `No matching files were found in ${repo.fullName} for this query, so unrelated repository files were not attached.`;
        }

        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: "assistant",
            content: result.answer,
            references: result.references || [],
            retrievedFiles: result.retrieved_files || [],
            action: result.action,
            provider: result.provider,
            model: result.model,
            scopeNotice,
          },
        ]);
        setStatus("idle");
        setLoadingStep("");
        setLastFailedRequest(null);
      } catch (err) {
        if (err?.name === "AbortError" || controller.signal.aborted) return;

        setStatus("error");
        setLoadingStep("");
        setErrorInfo({
          code: err?.code || "ASSISTANT_ERROR",
          message: err?.message || "Failed to generate AI response.",
          validationErrors: Array.isArray(err?.validationErrors) ? err.validationErrors : [],
        });
        setLastFailedRequest({
          question: trimmed,
          action: explicitAction,
          selectedFile: explicitFile,
          codegenMode: explicitCodegenMode,
          targetPath: explicitTargetPath,
        });
      }
    },
    [
      action,
      codegenMode,
      dependencyResult,
      effectiveTargetInputPath,
      fileSizeByPath,
      repo,
      selectedFilePath,
      status,
      treeItems,
    ]
  );

  // Triggered externally from CodeViewer or GraphNodeInspector
  useEffect(() => {
    if (!pendingPromptRequest) return;
    const reqKey = pendingPromptRequest.id || pendingPromptRequest.question;
    if (handledPromptIdRef.current === reqKey) return;
    handledPromptIdRef.current = reqKey;

    const {
      question,
      action: reqAction,
      mode: reqMode,
      filePath,
      autoSubmit = true,
    } = pendingPromptRequest;
    Promise.resolve().then(() => {
      const nextAction = reqAction || "explain";
      setAction(nextAction);
      if (nextAction === "generate") {
        setCodegenMode(reqMode || "modify");
        setCodegenTargetInput(filePath || selectedFilePath || "");
        if (autoSubmit && question) {
          submitQuestion(
            question,
            "generate",
            filePath || selectedFilePath,
            reqMode || "modify",
            filePath || selectedFilePath || ""
          );
        } else if (composerInputRef.current) {
          composerInputRef.current.focus();
        }
      } else {
        submitQuestion(question, nextAction, filePath || selectedFilePath);
      }
      if (typeof onClearPendingPrompt === "function") {
        onClearPendingPrompt();
      }
    });
  }, [pendingPromptRequest, submitQuestion, selectedFilePath, onClearPendingPrompt]);

  const handleCopyAnswer = async (msgId, content) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedMsgId(msgId);
      setTimeout(() => setCopiedMsgId(null), 1600);
    } catch {
      setCopiedMsgId(null);
    }
  };

  const handleClearChat = () => {
    if (abortRef.current) {
      abortRef.current.abort();
    }
    setMessages([]);
    setStatus("idle");
    setErrorInfo(null);
    setLastFailedRequest(null);
  };

  const handleRetry = () => {
    if (!lastFailedRequest) return;
    // Remove trailing user message before retrying to avoid duplicates
    setMessages((prev) =>
      prev.length > 0 && prev[prev.length - 1].role === "user"
        ? prev.slice(0, -1)
        : prev
    );
    submitQuestion(
      lastFailedRequest.question,
      lastFailedRequest.action,
      lastFailedRequest.selectedFile,
      lastFailedRequest.codegenMode,
      lastFailedRequest.targetPath
    );
  };

  return (
    <div className="ai-assistant-shell" aria-label="AI Code Assistant">
      <div className="ai-assistant-topbar">
        <div className="ai-topbar-left">
          <div className="dependency-icon-box">
            <Bot size={20} />
          </div>
          <div>
            <span className="eyebrow">MILESTONE 7 · REPOSITORY-AWARE AI ASSISTANT</span>
            <h3>Ask CODEVERSE AI about {repo.fullName}</h3>
          </div>
        </div>

        <div className="ai-topbar-right">
          {selectedFilePath && (
            <span className="ai-selected-file-pill" title={`Selected context file: ${selectedFilePath}`}>
              <FileCode2 size={13} />
              <span>{selectedFilePath}</span>
              {typeof onClearSelectedFile === "function" && (
                <button
                  type="button"
                  className="ai-selected-file-clear"
                  onClick={onClearSelectedFile}
                  aria-label={`Clear selected file ${selectedFilePath}`}
                  title="Clear selected file context"
                >
                  <X size={12} />
                </button>
              )}
            </span>
          )}

          <button
            type="button"
            className={`ai-health-pill ${
              !health.checked
                ? ""
                : !health.reachable
                  ? "is-offline"
                  : health.providerConfigured
                    ? "is-ready"
                    : "is-unconfigured"
            }`}
            onClick={refreshHealth}
            title="Click to re-check backend status"
          >
            <RefreshCw size={12} />
            {!health.checked
              ? "Checking backend..."
              : !health.reachable
                ? "Backend offline"
                : health.providerConfigured
                  ? `${health.provider} (${health.model})`
                  : "API key not configured"}
          </button>

          {messages.length > 0 && (
            <button
              type="button"
              className="explorer-action-btn ai-clear-btn"
              onClick={handleClearChat}
            >
              <Trash2 size={13} />
              Clear chat
            </button>
          )}
        </div>
      </div>

      <div className="ai-actions-bar" role="group" aria-label="Assistant mode">
        {ASSISTANT_ACTIONS.map((mode) => (
          <button
            key={mode.id}
            type="button"
            className={`dep-filter-pill ${action === mode.id ? "is-active" : ""}`}
            onClick={() => setAction(mode.id)}
          >
            {mode.label}
          </button>
        ))}
      </div>

      <div className="ai-context-indicator" role="status" aria-label="Active repository context">
        <span className="ai-context-badge">
          <FolderGit2 size={13} />
          <span>
            Repo context:{" "}
            <strong>
              {repo?.fullName || [repo?.owner, repo?.name].filter(Boolean).join("/") || "Unknown"}
            </strong>{" "}
            ({repo?.defaultBranch || "main"})
          </span>
        </span>
        <span className="ai-context-meta">
          {action === "generate"
            ? codegenMode === "modify"
              ? effectiveTargetInputPath
                ? `Proposing edits to ${effectiveTargetInputPath} (review only)`
                : "Select or enter an existing file path to propose edits"
              : "Generating new file proposal (review only)"
            : action === "overview"
              ? "Prioritizing README.md, package.json, and entry points"
              : selectedFilePath
                ? action === "explain" || action === "review" || action === "refactor"
                  ? `Prioritizing ${selectedFilePath} for ${action}`
                  : `${selectedFilePath} only attached when referenced`
                : "Searching analyzed repository tree"}
        </span>
      </div>

      {action === "generate" && (
        <div className="codegen-controls-bar" role="region" aria-label="Code generation options">
          <div className="codegen-controls-row">
            <div className="codegen-mode-switch" role="group" aria-label="Code generation target mode">
              <button
                type="button"
                className={`codegen-mode-btn ${codegenMode === "create" ? "is-active" : ""}`}
                onClick={() => setCodegenMode("create")}
              >
                <FilePlus2 size={13} />
                Create New File
              </button>
              <button
                type="button"
                className={`codegen-mode-btn ${codegenMode === "modify" ? "is-active" : ""}`}
                onClick={() => setCodegenMode("modify")}
              >
                <FilePenLine size={13} />
                Modify Existing File
              </button>
            </div>

            <div className="codegen-path-field">
              <input
                type="text"
                list="codegen-repo-paths"
                value={effectiveTargetInputPath}
                onChange={(e) => setCodegenTargetInput(e.target.value)}
                placeholder={
                  codegenMode === "create"
                    ? "Optional relative file path (e.g. src/utils/logger.js)"
                    : "Existing relative file path (e.g. src/App.jsx)"
                }
                aria-label="Target repository file path"
              />
              <datalist id="codegen-repo-paths">
                {blobPaths.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </div>
          </div>

          {codegenPathValidationError && (
            <p className="codegen-inline-error" role="alert">
              {codegenPathValidationError}
            </p>
          )}

          <p className="codegen-safety-note">
            <ShieldAlert size={13} />
            Generated code is previewed with a before/after diff for manual review and never written,
            executed, or committed to GitHub.
          </p>
        </div>
      )}

      {health.checked && (!health.reachable || !health.providerConfigured) && (
        <div className="ai-config-banner" role="status">
          <KeyRound size={18} />
          <div>
            <strong>
              {!health.reachable
                ? "AI backend is not running"
                : "Backend AI provider API key is not configured"}
            </strong>
            <p>
              {!health.reachable ? (
                <>
                  Start the FastAPI service in <code>backend/</code> (<code>uvicorn app.main:app --port 8000</code>). No fake AI responses will be generated while offline.
                </>
              ) : (
                <>
                  Copy <code>backend/.env.example</code> to <code>backend/.env</code> and set{" "}
                  <code>AI_API_KEY</code> (and optionally <code>AI_PROVIDER</code>). Keys stay strictly on the backend.
                </>
              )}
            </p>
          </div>
        </div>
      )}

      <div className="ai-chat-thread">
        {messages.length === 0 ? (
          <div className="ai-empty-state">
            <div className="ai-empty-badge">
              <Sparkles size={18} />
              <span>Grounded Repository Intelligence</span>
            </div>
            <h4>Ask questions, review code, or trace architecture</h4>
            <p>
              CODEVERSE retrieves relevant files with line numbers from{" "}
              <code>{repo.fullName}</code> and grounds answers in actual repository source code
              and AST dependency data.
            </p>

            <div className="ai-suggested-grid">
              {SUGGESTED_QUESTIONS.map((item) => {
                const disabled = item.requiresSelection && !selectedFilePath;
                return (
                  <button
                    key={item.text}
                    type="button"
                    className="ai-suggestion-chip"
                    disabled={disabled || status === "loading"}
                    onClick={() => {
                      const prompt =
                        item.requiresSelection && selectedFilePath
                          ? `Explain ${selectedFilePath} in detail, including its functions, classes, and dependencies.`
                          : item.text;
                      setAction(item.action);
                      submitQuestion(prompt, item.action, selectedFilePath);
                    }}
                    title={
                      disabled
                        ? "Select a file in the graph or Code Viewer first"
                        : item.text
                    }
                  >
                    <span>{item.text}</span>
                    {item.requiresSelection && selectedFilePath && (
                      <small>{selectedFilePath}</small>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="ai-messages-list">
            {messages.map((msg) => (
              <article
                key={msg.id}
                className={`ai-message-card ${
                  msg.role === "user" ? "is-user" : "is-assistant"
                }`}
              >
                <div className="ai-message-header">
                  <div className="ai-message-author">
                    {msg.role === "user" ? <User size={14} /> : <Bot size={14} />}
                    <strong>{msg.role === "user" ? "You" : "CODEVERSE AI"}</strong>
                    {msg.action && (
                      <span className="dep-kind-pill">{msg.action}</span>
                    )}
                    {msg.model && (
                      <span className="ai-model-tag">{msg.model}</span>
                    )}
                  </div>

                  {msg.role === "assistant" && (
                    <button
                      type="button"
                      className="ai-copy-answer-btn"
                      onClick={() =>
                        handleCopyAnswer(
                          msg.id,
                          msg.codegenResult ? msg.codegenResult.proposed_code : msg.content
                        )
                      }
                    >
                      {copiedMsgId === msg.id ? <Check size={13} /> : <Copy size={13} />}
                      {copiedMsgId === msg.id
                        ? "Copied"
                        : msg.codegenResult
                          ? "Copy code"
                          : "Copy answer"}
                    </button>
                  )}
                </div>

                {msg.role === "user" ? (
                  <p className="ai-user-text">{msg.content}</p>
                ) : (
                  <div className="ai-assistant-body">
                    {msg.scopeNotice && (
                      <div className="ai-scope-banner" role="note">
                        <Info size={14} />
                        <span>{msg.scopeNotice}</span>
                      </div>
                    )}

                    {msg.codegenResult ? (
                      <CodeGenerationPreview result={msg.codegenResult} onOpenFile={onOpenFile} />
                    ) : (
                      <MarkdownMessage content={msg.content} />
                    )}

                    {msg.references && msg.references.length > 0 && (
                      <div className="ai-references-box">
                        <h5>Source References</h5>
                        <ul>
                          {msg.references.map((ref, idx) => (
                            <li key={`${ref.file_path}-${ref.line_range}-${idx}`}>
                              <button
                                type="button"
                                className="dep-rel-link"
                                onClick={() =>
                                  typeof onOpenFile === "function" &&
                                  onOpenFile(ref.file_path)
                                }
                              >
                                <Code2 size={13} />
                                <code>
                                  {ref.file_path}:{ref.line_range}
                                </code>
                              </button>
                              <span>{ref.reason}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {msg.retrievedFiles && msg.retrievedFiles.length > 0 && (
                      <div className="ai-retrieved-strip">
                        <span>Context retrieved ({msg.retrievedFiles.length}):</span>
                        {msg.retrievedFiles.map((filePath) => (
                          <button
                            key={filePath}
                            type="button"
                            className="ai-retrieved-chip"
                            onClick={() =>
                              typeof onOpenFile === "function" &&
                              onOpenFile(filePath)
                            }
                          >
                            {filePath}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </article>
            ))}

            {status === "loading" && (
              <div className="ai-loading-row" role="status" aria-live="polite">
                <Loader2 size={16} className="spin-icon" />
                <span>{loadingStep || "Generating answer..."}</span>
              </div>
            )}

            {status === "error" && errorInfo && (
              <div className="ai-error-box" role="alert">
                {errorInfo.code === "API_KEY_NOT_CONFIGURED" ? (
                  <AlertTriangle size={18} />
                ) : (
                  <AlertCircle size={18} />
                )}
                <div className="ai-error-content">
                  <strong>
                    {errorInfo.code === "API_KEY_NOT_CONFIGURED"
                      ? "AI Provider Configuration Required"
                      : errorInfo.code === "VALIDATION_ERROR"
                        ? "Request Validation Failed (HTTP 422)"
                        : "AI Request Failed"}
                  </strong>
                  <p>{errorInfo.message}</p>
                  {errorInfo.validationErrors && errorInfo.validationErrors.length > 0 && (
                    <ul className="ai-validation-list">
                      {errorInfo.validationErrors.slice(0, 5).map((item, idx) => (
                        <li key={`${item.field}-${idx}`}>
                          <code>{item.field}</code>: {item.message}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                {lastFailedRequest && (
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={handleRetry}
                  >
                    <RefreshCw size={14} />
                    Retry
                  </button>
                )}
              </div>
            )}

            <div ref={threadEndRef} />
          </div>
        )}
      </div>

      <form
        className="ai-composer"
        onSubmit={(e) => {
          e.preventDefault();
          submitQuestion(inputValue);
        }}
      >
        <div className="ai-composer-input-wrap">
          <textarea
            ref={composerInputRef}
            rows={2}
            maxLength={MAX_QUESTION_CHARS}
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submitQuestion(inputValue);
              }
            }}
            placeholder={
              action === "generate"
                ? codegenMode === "modify"
                  ? `Describe changes to propose for ${effectiveTargetInputPath || "the selected file"}... (Enter to generate, Shift+Enter for new line)`
                  : "Describe the new file you want CODEVERSE AI to generate... (Enter to generate, Shift+Enter for new line)"
                : "Ask about this repository's architecture, bugs, refactoring, or selected file... (Enter to send, Shift+Enter for new line)"
            }
            aria-label={action === "generate" ? "Describe code to generate" : "Ask CODEVERSE AI"}
            disabled={status === "loading"}
          />
          <span
            className={`ai-char-counter ${
              inputValue.length > MAX_QUESTION_CHARS * 0.9 ? "is-near-limit" : ""
            }`}
          >
            {inputValue.length}/{MAX_QUESTION_CHARS}
          </span>
        </div>
        <button
          type="submit"
          className="btn-primary ai-send-btn"
          disabled={
            !inputValue.trim() ||
            status === "loading" ||
            Boolean(codegenPathValidationError) ||
            (action === "generate" && codegenMode === "modify" && !effectiveTargetInputPath.trim())
          }
        >
          {status === "loading" ? (
            <Loader2 size={15} className="spin-icon" />
          ) : action === "generate" ? (
            <Wand2 size={15} />
          ) : (
            <Send size={15} />
          )}
          {action === "generate" ? "Generate" : "Send"}
        </button>
      </form>
    </div>
  );
}
