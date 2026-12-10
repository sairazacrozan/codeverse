import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  Calendar,
  CircleDot,
  Code2,
  FileCode2,
  Folder,
  GitBranch,
  GitFork,
  Globe,
  Layers,
  Loader2,
  Lock,
  Network,
  RefreshCw,
  Sparkles,
  Star,
} from "lucide-react";
import { GithubIcon } from "./GithubIcon";
import { FileExplorer } from "./FileExplorer";
import { DependencyDashboard } from "./DependencyDashboard";
import { ArchitectureWorkspace } from "./ArchitectureWorkspace";
import { CodeViewer } from "./CodeViewer";
import { ErrorBoundary } from "./ErrorBoundary";
import { buildFileTree } from "../utils/fileTree";
import { analyzeRepositoryDependencies } from "../services/dependencyAnalyzer";
import { DEFAULT_MAX_FILES } from "../services/sourceFetcher";

const LANGUAGE_BAR_COLORS = [
  "#8b5cf6",
  "#586cf0",
  "#38bdf8",
  "#34d399",
  "#f472b6",
  "#fbbf24",
];

function formatDate(isoDate) {
  if (!isoDate) return "Unknown";
  try {
    return new Date(isoDate).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return "Unknown";
  }
}

function DashboardSkeleton({ targetRepo }) {
  return (
    <div className="dashboard-shell">
      <div className="loading-banner" role="status" aria-live="polite">
        <Loader2 size={18} className="spin-icon" />
        <span>
          Analyzing <strong>{targetRepo.owner}/{targetRepo.repo}</strong> via GitHub REST API...
        </span>
      </div>

      <div className="skeleton-card skeleton-header">
        <div className="skeleton-line w-40" />
        <div className="skeleton-line w-70 h-lg" />
        <div className="skeleton-line w-55" />
      </div>

      <div className="stats-grid">
        {[1, 2, 3, 4].map((item) => (
          <div className="skeleton-card skeleton-stat" key={item}>
            <div className="skeleton-line w-45" />
            <div className="skeleton-line w-30 h-lg" />
          </div>
        ))}
      </div>

      <div className="skeleton-card skeleton-explorer">
        <div className="skeleton-line w-35" />
        <div className="skeleton-line w-85" />
        <div className="skeleton-line w-75" />
        <div className="skeleton-line w-80" />
        <div className="skeleton-line w-60" />
      </div>
    </div>
  );
}

function DashboardError({ error, targetRepo, onRetry, onBack }) {
  const isRateLimit = error?.code === "RATE_LIMIT";
  const isPrivate =
    error?.code === "PRIVATE_REPO" || error?.code === "PRIVATE_OR_FORBIDDEN";

  const title = isRateLimit
    ? "GitHub API Rate Limit Reached"
    : isPrivate
      ? "Private Repository Access Restricted"
      : error?.code === "NOT_FOUND"
        ? "Repository Not Found"
        : error?.code === "NETWORK_ERROR"
          ? "Network Connection Error"
          : "Unable to Analyze Repository";

  return (
    <div className="dashboard-shell">
      <div className="error-panel" role="alert">
        <div className="error-panel-icon">
          {isPrivate ? (
            <Lock size={26} />
          ) : isRateLimit ? (
            <AlertTriangle size={26} />
          ) : (
            <AlertCircle size={26} />
          )}
        </div>

        <span className="eyebrow">
          {targetRepo.owner}/{targetRepo.repo}
        </span>
        <h2>{title}</h2>
        <p className="error-panel-message">{error?.message}</p>

        <div className="error-panel-hints">
          {error?.code === "NOT_FOUND" && (
            <p>
              Verify the spelling of <code>{targetRepo.owner}/{targetRepo.repo}</code>. Public
              repositories can be explored immediately; private repositories require authentication.
            </p>
          )}
          {isRateLimit && (
            <p>
              Unauthenticated GitHub API requests are limited to 60 requests per hour per IP
              address.
            </p>
          )}
        </div>

        <div className="error-panel-actions">
          <button type="button" className="btn-primary" onClick={onRetry}>
            <RefreshCw size={15} />
            Try again
          </button>
          <button type="button" className="btn-secondary" onClick={onBack}>
            <ArrowLeft size={15} />
            Analyze another repository
          </button>
        </div>
      </div>
    </div>
  );
}

export function RepoDashboard({
  targetRepo,
  status,
  data,
  error,
  onRetry,
  onBack,
  onAnalyzeNewUrl,
}) {
  const [quickUrl, setQuickUrl] = useState(
    `https://github.com/${targetRepo.owner}/${targetRepo.repo}`
  );
  const [quickError, setQuickError] = useState("");
  const [maxFiles, setMaxFiles] = useState(DEFAULT_MAX_FILES);
  const [viewerFile, setViewerFile] = useState(null);
  const [workspaceViewMode, setWorkspaceViewMode] = useState("2d");
  const [pendingAiRequest, setPendingAiRequest] = useState(null);
  const [aiFocusFilePath, setAiFocusFilePath] = useState(null);
  const [depState, setDepState] = useState({
    status: "idle",
    progress: null,
    result: null,
    error: null,
  });
  const depAbortRef = useRef(null);

  const fileSizeByPath = useMemo(() => {
    const map = new Map();
    for (const item of data?.treeItems || []) {
      if (item && item.type === "blob" && item.path && typeof item.size === "number") {
        map.set(item.path, item.size);
      }
    }
    return map;
  }, [data?.treeItems]);

  const handleOpenFile = (filePath, explicitSize = null) => {
    if (!filePath) return;
    const knownSize =
      typeof explicitSize === "number"
        ? explicitSize
        : (fileSizeByPath.get(filePath) ?? null);
    setViewerFile({ path: filePath, size: knownSize });
    setAiFocusFilePath(filePath);
  };

  const handleExplainWithAI = (filePath) => {
    if (!filePath) return;
    setAiFocusFilePath(filePath);
    setWorkspaceViewMode("ai");
    setPendingAiRequest({
      id: `${Date.now()}-${filePath}`,
      question: `Explain ${filePath} in detail, including its functions, classes, imports, and role in this repository.`,
      action: "explain",
      filePath,
    });
    const el = document.getElementById("architecture-workspace");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const handleProposeEditWithAI = (filePath) => {
    if (!filePath) return;
    setAiFocusFilePath(filePath);
    setWorkspaceViewMode("ai");
    setPendingAiRequest({
      id: `${Date.now()}-edit-${filePath}`,
      action: "generate",
      mode: "modify",
      filePath,
      autoSubmit: false,
    });
    const el = document.getElementById("architecture-workspace");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  useEffect(() => {
    return () => {
      if (depAbortRef.current) {
        depAbortRef.current.abort();
      }
    };
  }, []);

  const handleRunDependencyAnalysis = async () => {
    if (!data?.repository || data.isEmpty) return;

    if (depAbortRef.current) {
      depAbortRef.current.abort();
    }

    const controller = new AbortController();
    depAbortRef.current = controller;

    setDepState({
      status: "loading",
      progress: { phase: "selecting", completed: 0, total: 0, currentFile: "", failedCount: 0 },
      result: null,
      error: null,
    });

    const sectionEl = document.getElementById("dependency-engine");
    if (sectionEl) {
      sectionEl.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    try {
      const result = await analyzeRepositoryDependencies({
        owner: data.repository.owner,
        repo: data.repository.name,
        branch: data.repository.defaultBranch,
        treeItems: data.treeItems,
        maxFiles,
        signal: controller.signal,
        onProgress: (progress) => {
          if (!controller.signal.aborted) {
            setDepState((prev) => ({ ...prev, progress }));
          }
        },
      });

      if (controller.signal.aborted) return;
      setWorkspaceViewMode("2d");
      setDepState({
        status: "success",
        progress: null,
        result,
        error: null,
      });
    } catch (err) {
      if (err?.name === "AbortError" || controller.signal.aborted) {
        setDepState((prev) => ({
          status: prev.result ? "success" : "idle",
          progress: null,
          result: prev.result,
          error: null,
        }));
        return;
      }

      setDepState({
        status: "error",
        progress: null,
        result: null,
        error: err?.message || "Failed to analyze repository dependencies.",
      });
    }
  };

  const handleCancelDependencyAnalysis = () => {
    if (depAbortRef.current) {
      depAbortRef.current.abort();
    }
  };

  const treeData = useMemo(() => {
    if (!data || data.isEmpty) {
      return { nodes: [], totalFiles: 0, totalFolders: 0 };
    }
    return buildFileTree(data.treeItems);
  }, [data]);

  const handleQuickSubmit = (e) => {
    e.preventDefault();
    const result = onAnalyzeNewUrl(quickUrl);
    if (!result.valid) {
      setQuickError(result.error);
      return;
    }
    setQuickError("");
  };

  const repo = data?.repository;
  const languages = data?.languages || [];
  const topLanguages = languages.slice(0, 6);

  return (
    <div className="dashboard-page">
      <nav className="navbar dashboard-navbar">
        <button
          type="button"
          className="brand brand-button"
          onClick={onBack}
          aria-label="Return to CODEVERSE home"
        >
          <span className="brand-icon">
            <Code2 size={21} />
          </span>
          <span>
            CODEVERSE<span className="brand-dot">.</span>
          </span>
        </button>

        <form className="dashboard-quick-form" onSubmit={handleQuickSubmit} noValidate>
          <GithubIcon size={17} />
          <input
            type="text"
            value={quickUrl}
            onChange={(e) => {
              setQuickUrl(e.target.value);
              if (quickError) setQuickError("");
            }}
            placeholder="https://github.com/owner/repository"
            aria-label="Analyze another GitHub repository URL"
          />
          <button type="submit">
            Analyze <ArrowUpRight size={15} />
          </button>
        </form>

        <button type="button" className="nav-cta nav-back-btn" onClick={onBack}>
          <ArrowLeft size={15} />
          Back to landing
        </button>
      </nav>

      {quickError && (
        <div className="dashboard-quick-error" role="alert">
          <AlertCircle size={15} />
          <span>{quickError}</span>
        </div>
      )}

      {status === "loading" && <DashboardSkeleton targetRepo={targetRepo} />}

      {status === "error" && (
        <DashboardError
          error={error}
          targetRepo={targetRepo}
          onRetry={onRetry}
          onBack={onBack}
        />
      )}

      {status === "success" && repo && (
        <div className="dashboard-shell">
          {data.truncated && (
            <div className="warning-banner" role="status">
              <AlertTriangle size={18} />
              <div>
                <strong>Large repository tree truncated by GitHub</strong>
                <p>
                  GitHub returned a partial recursive tree because this repository exceeds the
                  single-response tree limit. File and folder counts reflect the returned entries.
                </p>
              </div>
            </div>
          )}

          <header className="repo-header-card">
            <div className="repo-header-main">
              <div className="repo-identity">
                {repo.ownerAvatar ? (
                  <img
                    src={repo.ownerAvatar}
                    alt={`${repo.owner} avatar`}
                    className="repo-avatar"
                  />
                ) : (
                  <div className="repo-avatar repo-avatar-fallback">
                    <GithubIcon size={22} />
                  </div>
                )}

                <div>
                  <div className="repo-owner-row">
                    <span className="repo-owner-name">{repo.owner}</span>
                    <span className="repo-badge">
                      <Globe size={12} />
                      {repo.visibility}
                    </span>
                    <span className="repo-badge">
                      <GitBranch size={12} />
                      {repo.defaultBranch}
                    </span>
                  </div>
                  <h1 className="repo-title">{repo.name}</h1>
                </div>
              </div>

              <p className="repo-description">
                {repo.description || "No repository description provided."}
              </p>

              <div className="repo-meta-row">
                <span>
                  <Calendar size={14} />
                  Updated {formatDate(repo.updatedAt)}
                </span>
                <span>
                  <CircleDot size={14} />
                  {repo.openIssues.toLocaleString()} open issues
                </span>
              </div>
            </div>

            <div className="repo-header-side">
              <div className="repo-counts">
                <div className="repo-count-pill">
                  <Star size={16} />
                  <div>
                    <strong>{repo.stars.toLocaleString()}</strong>
                    <span>Stars</span>
                  </div>
                </div>
                <div className="repo-count-pill">
                  <GitFork size={16} />
                  <div>
                    <strong>{repo.forks.toLocaleString()}</strong>
                    <span>Forks</span>
                  </div>
                </div>
              </div>

              <div className="repo-header-actions">
                {!data.isEmpty && (
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={handleRunDependencyAnalysis}
                    disabled={depState.status === "loading"}
                  >
                    <Network size={15} />
                    {depState.status === "loading"
                      ? "Analyzing..."
                      : depState.status === "success"
                        ? "Re-analyze Dependencies"
                        : "Analyze Dependencies"}
                  </button>
                )}
                {!data.isEmpty && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      setWorkspaceViewMode("ai");
                      const el = document.getElementById("architecture-workspace");
                      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
                    }}
                  >
                    <Sparkles size={15} />
                    AI Assistant
                  </button>
                )}
                <a
                  href={repo.htmlUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn-secondary"
                >
                  Open on GitHub
                  <ArrowUpRight size={15} />
                </a>
                <button type="button" className="btn-secondary" onClick={onBack}>
                  Analyze another repo
                </button>
              </div>
            </div>
          </header>

          <section className="stats-grid" aria-label="Repository statistics">
            <article className="stat-card">
              <div className="stat-card-top">
                <span>Total Files</span>
                <FileCode2 size={18} />
              </div>
              <strong>{treeData.totalFiles.toLocaleString()}</strong>
              <small>Tracked blobs on {repo.defaultBranch}</small>
            </article>

            <article className="stat-card">
              <div className="stat-card-top">
                <span>Total Folders</span>
                <Folder size={18} />
              </div>
              <strong>{treeData.totalFolders.toLocaleString()}</strong>
              <small>Nested directory nodes</small>
            </article>

            <article className="stat-card">
              <div className="stat-card-top">
                <span>Primary Language</span>
                <Code2 size={18} />
              </div>
              <strong>{repo.primaryLanguage || "N/A"}</strong>
              <small>Dominant repository language</small>
            </article>

            <article className="stat-card">
              <div className="stat-card-top">
                <span>Detected Languages</span>
                <Layers size={18} />
              </div>
              <strong>{languages.length.toLocaleString()}</strong>
              <small>Identified by GitHub Linguist</small>
            </article>
          </section>

          {topLanguages.length > 0 && (
            <section className="languages-card" aria-label="Language breakdown">
              <div className="languages-header">
                <h2>Language Breakdown</h2>
                <span>{languages.length} total detected</span>
              </div>

              <div className="languages-bar" aria-hidden="true">
                {topLanguages.map((lang, index) => (
                  <span
                    key={lang.name}
                    style={{
                      width: `${Math.max(lang.percentage, 2)}%`,
                      backgroundColor:
                        LANGUAGE_BAR_COLORS[index % LANGUAGE_BAR_COLORS.length],
                    }}
                    title={`${lang.name}: ${lang.percentage}%`}
                  />
                ))}
              </div>

              <div className="languages-legend">
                {topLanguages.map((lang, index) => (
                  <div className="language-item" key={lang.name}>
                    <i
                      style={{
                        backgroundColor:
                          LANGUAGE_BAR_COLORS[index % LANGUAGE_BAR_COLORS.length],
                      }}
                    />
                    <span>{lang.name}</span>
                    <strong>{lang.percentage}%</strong>
                  </div>
                ))}
              </div>
            </section>
          )}

          {data.isEmpty ? (
            <section className="empty-repo-card">
              <Folder size={28} />
              <h2>This repository is empty</h2>
              <p>
                <code>{repo.fullName}</code> has no committed files on its default branch yet.
              </p>
            </section>
          ) : (
            <>
              <DependencyDashboard
                repo={repo}
                treeItems={data.treeItems}
                status={depState.status}
                progress={depState.progress}
                result={depState.result}
                error={depState.error}
                maxFiles={maxFiles}
                onChangeMaxFiles={setMaxFiles}
                onRunAnalysis={handleRunDependencyAnalysis}
                onCancelAnalysis={handleCancelDependencyAnalysis}
                onOpenFile={handleOpenFile}
              />

              <ErrorBoundary
                title="Architecture & AI Workspace Error"
                onReset={handleRunDependencyAnalysis}
              >
                <ArchitectureWorkspace
                  repo={repo}
                  treeItems={data.treeItems}
                  dependencyResult={depState.status === "success" ? depState.result : null}
                  viewMode={workspaceViewMode}
                  onChangeViewMode={setWorkspaceViewMode}
                  onOpenFile={handleOpenFile}
                  onExplainWithAI={handleExplainWithAI}
                  aiFocusFilePath={aiFocusFilePath}
                  onClearAiFocusFile={() => setAiFocusFilePath(null)}
                  pendingPromptRequest={pendingAiRequest}
                  onClearPendingPrompt={() => setPendingAiRequest(null)}
                  onRunDependencyAnalysis={handleRunDependencyAnalysis}
                />
              </ErrorBoundary>

              <FileExplorer
                nodes={treeData.nodes}
                totalFiles={treeData.totalFiles}
                totalFolders={treeData.totalFolders}
                defaultBranch={repo.defaultBranch}
                onOpenFile={handleOpenFile}
              />

              {viewerFile && (
                <ErrorBoundary
                  title="Code Viewer Error"
                  onReset={() => setViewerFile(null)}
                >
                  <CodeViewer
                    repo={repo}
                    filePath={viewerFile.path}
                    knownFileSize={viewerFile.size}
                    dependencyResult={depState.result}
                    dependencyStatus={depState.status}
                    onSelectFile={(nextPath) => handleOpenFile(nextPath)}
                    onClose={() => setViewerFile(null)}
                    onRunDependencyAnalysis={handleRunDependencyAnalysis}
                    onExplainWithAI={handleExplainWithAI}
                    onProposeEditWithAI={handleProposeEditWithAI}
                  />
                </ErrorBoundary>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
