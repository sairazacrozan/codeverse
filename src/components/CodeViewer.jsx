import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Cpu,
  ExternalLink,
  FileWarning,
  Loader2,
  Package,
  RefreshCw,
  Search,
  Sparkles,
  Wand2,
  X,
} from "lucide-react";
import { FileIcon } from "./FileIcon";
import {
  buildGitHubBlobUrl,
  fetchRepositoryFileContent,
} from "../services/fileViewerService";
import {
  buildStructuralExplanation,
  detectLanguageFromPath,
  formatByteSize,
} from "../utils/codeIntelligence";
import {
  applySearchMarksToHtmlLine,
  findCodeMatches,
  highlightCodeToLines,
} from "../utils/syntaxHighlight";

export function CodeViewer({
  repo,
  filePath,
  knownFileSize = null,
  dependencyResult = null,
  dependencyStatus = "idle",
  onSelectFile,
  onClose,
  onRunDependencyAnalysis,
  onExplainWithAI,
  onProposeEditWithAI,
}) {
  const [reloadNonce, setReloadNonce] = useState(0);
  const requestKey = `${repo.owner}/${repo.name}@${repo.defaultBranch}:${filePath}#${reloadNonce}`;

  const [fetchResult, setFetchResult] = useState({
    requestKey: "",
    status: "loading",
    data: null,
    error: null,
  });
  const [copied, setCopied] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);
  const [historyStack, setHistoryStack] = useState([]);

  const fetchState =
    fetchResult.requestKey === requestKey
      ? fetchResult
      : { requestKey, status: "loading", data: null, error: null };

  const codeContainerRef = useRef(null);
  const copyTimerRef = useRef(null);

  const languageInfo = useMemo(
    () => detectLanguageFromPath(filePath),
    [filePath]
  );

  const githubUrl = useMemo(
    () =>
      buildGitHubBlobUrl(
        repo.owner,
        repo.name,
        repo.defaultBranch,
        filePath
      ),
    [repo.owner, repo.name, repo.defaultBranch, filePath]
  );

  // Load real file content from GitHub whenever requestKey changes
  useEffect(() => {
    const controller = new AbortController();

    fetchRepositoryFileContent({
      owner: repo.owner,
      repo: repo.name,
      branch: repo.defaultBranch,
      filePath,
      knownSize: knownFileSize,
      signal: controller.signal,
    })
      .then((result) => {
        if (controller.signal.aborted) return;
        setFetchResult({ requestKey, status: "success", data: result, error: null });
      })
      .catch((err) => {
        if (err?.name === "AbortError" || controller.signal.aborted) return;
        setFetchResult({ requestKey, status: "error", data: null, error: err });
      });

    return () => {
      controller.abort();
    };
  }, [requestKey, repo.owner, repo.name, repo.defaultBranch, filePath, knownFileSize]);

  // Close viewer on Escape
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, [onClose]);

  const codeText = fetchState.data?.content || "";

  const highlightedLines = useMemo(() => {
    if (fetchState.status !== "success" || fetchState.data?.isEmpty) {
      return [];
    }
    return highlightCodeToLines(codeText, languageInfo.hljs);
  }, [fetchState.status, fetchState.data?.isEmpty, codeText, languageInfo.hljs]);

  const { matches, matchesByLine } = useMemo(
    () => findCodeMatches(codeText, searchQuery, { caseSensitive }),
    [codeText, searchQuery, caseSensitive]
  );

  const clampedMatchIndex =
    matches.length === 0 ? -1 : Math.min(activeMatchIndex, matches.length - 1);

  const renderedLines = useMemo(() => {
    if (highlightedLines.length === 0) return [];
    if (matches.length === 0) return highlightedLines;

    return highlightedLines.map((lineHtml, lineIdx) => {
      const lineMatches = matchesByLine.get(lineIdx);
      if (!lineMatches || lineMatches.length === 0) return lineHtml;
      return applySearchMarksToHtmlLine(lineHtml, lineMatches, clampedMatchIndex);
    });
  }, [highlightedLines, matches.length, matchesByLine, clampedMatchIndex]);

  // Scroll active search match into view
  useEffect(() => {
    if (clampedMatchIndex < 0 || !codeContainerRef.current) return;
    const markEl = codeContainerRef.current.querySelector(
      `[data-match-idx="${clampedMatchIndex}"]`
    );
    if (markEl && typeof markEl.scrollIntoView === "function") {
      markEl.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
    }
  }, [clampedMatchIndex, renderedLines]);

  const handleCopy = async () => {
    if (!codeText) return;
    try {
      await navigator.clipboard.writeText(codeText);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleNavigateToFile = useCallback(
    (nextPath) => {
      if (!nextPath || nextPath === filePath) return;
      setHistoryStack((prev) => [...prev, filePath]);
      setSearchQuery("");
      setActiveMatchIndex(0);
      onSelectFile(nextPath);
    },
    [filePath, onSelectFile]
  );

  const handleHistoryBack = useCallback(() => {
    if (historyStack.length === 0) return;
    const prevPath = historyStack[historyStack.length - 1];
    setHistoryStack((prev) => prev.slice(0, -1));
    setSearchQuery("");
    setActiveMatchIndex(0);
    onSelectFile(prevPath);
  }, [historyStack, onSelectFile]);

  const handlePrevMatch = () => {
    if (matches.length === 0) return;
    setActiveMatchIndex((prev) => (prev - 1 + matches.length) % matches.length);
  };

  const handleNextMatch = () => {
    if (matches.length === 0) return;
    setActiveMatchIndex((prev) => (prev + 1) % matches.length);
  };

  // Match file against Milestone 3 dependency graph
  const dependencyNode = useMemo(() => {
    if (!dependencyResult?.nodes) return null;
    return dependencyResult.nodes.find((n) => n.path === filePath) || null;
  }, [dependencyResult, filePath]);

  const internalImports = useMemo(
    () =>
      (dependencyNode?.imports || []).filter(
        (imp) => imp.classification === "internal" && imp.resolvedPath
      ),
    [dependencyNode]
  );

  const externalImports = useMemo(
    () =>
      (dependencyNode?.imports || []).filter(
        (imp) => imp.classification === "external"
      ),
    [dependencyNode]
  );

  const unresolvedImports = useMemo(
    () =>
      (dependencyNode?.imports || []).filter(
        (imp) => imp.classification === "unresolved"
      ),
    [dependencyNode]
  );

  const incomingDependents = dependencyNode?.incomingFrom || [];

  const fileName = filePath.split("/").pop() || filePath;
  const displaySize =
    fetchState.data?.sizeBytes ??
    fetchState.error?.sizeBytes ??
    knownFileSize;

  const structuralExplanation = useMemo(
    () =>
      buildStructuralExplanation({
        filePath,
        fileSize: typeof displaySize === "number" ? displaySize : null,
        languageLabel: languageInfo.label,
        lineCount:
          fetchState.status === "success"
            ? fetchState.data?.isEmpty
              ? 0
              : highlightedLines.length
            : null,
        dependencyNode,
        hasDependencyAnalysis: Boolean(dependencyResult),
        circularDependencies: dependencyResult?.circularDependencies || [],
      }),
    [
      filePath,
      displaySize,
      languageInfo.label,
      fetchState.status,
      fetchState.data?.isEmpty,
      highlightedLines.length,
      dependencyNode,
      dependencyResult,
    ]
  );

  return (
    <div
      className="code-viewer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Code Viewer: ${filePath}`}
    >
      <div className="code-viewer-shell">
        <header className="code-viewer-topbar">
          <div className="code-viewer-file-meta">
            {historyStack.length > 0 && (
              <button
                type="button"
                className="viewer-icon-btn"
                onClick={handleHistoryBack}
                title="Previous viewed file"
                aria-label="Go to previous file"
              >
                <ArrowLeft size={16} />
              </button>
            )}

            <FileIcon name={fileName} type="file" size={20} />

            <div className="code-viewer-title-block">
              <div className="code-viewer-title-row">
                <h2>{fileName}</h2>
                <span className="repo-badge">{languageInfo.label}</span>
                {typeof displaySize === "number" && (
                  <span className="repo-badge">{formatByteSize(displaySize)}</span>
                )}
                {fetchState.status === "success" && !fetchState.data?.isEmpty && (
                  <span className="repo-badge">
                    {highlightedLines.length.toLocaleString()} lines
                  </span>
                )}
              </div>
              <code className="code-viewer-full-path">{filePath}</code>
            </div>
          </div>

          <div className="code-viewer-actions">
            <button
              type="button"
              className="btn-secondary"
              onClick={handleCopy}
              disabled={fetchState.status !== "success" || !codeText}
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? "Copied" : "Copy code"}
            </button>

            <a
              href={githubUrl}
              target="_blank"
              rel="noreferrer"
              className="btn-secondary"
            >
              GitHub
              <ExternalLink size={14} />
            </a>

            <button
              type="button"
              className="btn-primary"
              onClick={onClose}
              aria-label="Close code viewer"
            >
              <X size={15} />
              Close
            </button>
          </div>
        </header>

        <div className="code-viewer-body">
          <div className="code-viewer-editor-pane">
            <div className="code-viewer-searchbar">
              <div className="explorer-search code-search-input">
                <Search size={14} />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setActiveMatchIndex(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (e.shiftKey) handlePrevMatch();
                      else handleNextMatch();
                    }
                  }}
                  placeholder="Search inside this file..."
                  aria-label="Search inside file"
                  disabled={fetchState.status !== "success" || fetchState.data?.isEmpty}
                />
                {searchQuery && (
                  <button
                    type="button"
                    className="explorer-search-clear"
                    onClick={() => {
                      setSearchQuery("");
                      setActiveMatchIndex(0);
                    }}
                    aria-label="Clear file search"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              <button
                type="button"
                className={`code-case-btn ${caseSensitive ? "is-active" : ""}`}
                onClick={() => {
                  setCaseSensitive((prev) => !prev);
                  setActiveMatchIndex(0);
                }}
                title="Match case"
                aria-pressed={caseSensitive}
              >
                Aa
              </button>

              <span className="code-match-count">
                {searchQuery
                  ? matches.length > 0
                    ? `${clampedMatchIndex + 1} / ${matches.length}`
                    : "0 matches"
                  : "Find in file"}
              </span>

              <div className="code-match-nav">
                <button
                  type="button"
                  className="viewer-icon-btn"
                  onClick={handlePrevMatch}
                  disabled={matches.length === 0}
                  title="Previous match (Shift+Enter)"
                  aria-label="Previous match"
                >
                  <ChevronUp size={15} />
                </button>
                <button
                  type="button"
                  className="viewer-icon-btn"
                  onClick={handleNextMatch}
                  disabled={matches.length === 0}
                  title="Next match (Enter)"
                  aria-label="Next match"
                >
                  <ChevronDown size={15} />
                </button>
              </div>
            </div>

            <div className="code-viewer-surface" ref={codeContainerRef}>
              {fetchState.status === "loading" && (
                <div className="code-viewer-state" role="status" aria-live="polite">
                  <Loader2 size={24} className="spin-icon" />
                  <p>
                    Loading <code>{filePath}</code> from GitHub...
                  </p>
                </div>
              )}

              {fetchState.status === "error" && (
                <div className="code-viewer-state is-error" role="alert">
                  {fetchState.error?.code === "BINARY_FILE" ||
                  fetchState.error?.code === "OVERSIZED_FILE" ? (
                    <FileWarning size={28} />
                  ) : fetchState.error?.code === "RATE_LIMIT" ? (
                    <AlertTriangle size={28} />
                  ) : (
                    <AlertCircle size={28} />
                  )}

                  <h3>
                    {fetchState.error?.code === "BINARY_FILE"
                      ? "Binary File Not Displayed"
                      : fetchState.error?.code === "OVERSIZED_FILE"
                        ? "File Exceeds Inline Size Limit"
                        : fetchState.error?.code === "RATE_LIMIT"
                          ? "GitHub Rate Limit Reached"
                          : "Unable to Load File"}
                  </h3>
                  <p>{fetchState.error?.message}</p>

                  <div className="code-viewer-state-actions">
                    {fetchState.error?.code !== "BINARY_FILE" &&
                      fetchState.error?.code !== "OVERSIZED_FILE" && (
                        <button
                          type="button"
                          className="btn-primary"
                          onClick={() => setReloadNonce((n) => n + 1)}
                        >
                          <RefreshCw size={14} />
                          Retry
                        </button>
                      )}
                    <a
                      href={githubUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-secondary"
                    >
                      View raw on GitHub
                      <ExternalLink size={14} />
                    </a>
                  </div>
                </div>
              )}

              {fetchState.status === "success" && fetchState.data?.isEmpty && (
                <div className="code-viewer-state">
                  <Code2 size={26} />
                  <h3>Empty File</h3>
                  <p>
                    <code>{filePath}</code> has 0 bytes of content on branch{" "}
                    <code>{repo.defaultBranch}</code>.
                  </p>
                </div>
              )}

              {fetchState.status === "success" && !fetchState.data?.isEmpty && (
                <div className="code-lines-table" role="region" aria-label="Source code">
                  {renderedLines.map((lineHtml, idx) => (
                    <div className="code-line-row" key={idx}>
                      <span className="code-line-num" aria-hidden="true">
                        {idx + 1}
                      </span>
                      <code
                        className="code-line-content hljs"
                        dangerouslySetInnerHTML={{ __html: lineHtml || " " }}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <aside className="code-viewer-sidebar" aria-label="File intelligence and dependencies">
            <section className="viewer-panel-card">
              <div className="viewer-panel-header">
                <div className="viewer-panel-title">
                  <Cpu size={16} />
                  <h3>{structuralExplanation.badge}</h3>
                </div>
                <span className="viewer-local-pill">Local AST</span>
              </div>

              <p className="viewer-explanation-summary">
                {structuralExplanation.summary}
              </p>

              <ul className="viewer-explanation-bullets">
                {structuralExplanation.bullets.map((bullet, idx) => (
                  <li key={idx}>{bullet}</li>
                ))}
              </ul>

              <div className="viewer-ai-hook">
                <div className="viewer-ai-hook-top">
                  <span>AI Code Assistant</span>
                  <span className="viewer-hook-status">Repository-Aware</span>
                </div>
                <p>{structuralExplanation.disclaimer}</p>
                {typeof onExplainWithAI === "function" && (
                  <button
                    type="button"
                    className="btn-primary viewer-explain-ai-btn"
                    onClick={() => {
                      onClose();
                      onExplainWithAI(filePath);
                    }}
                  >
                    <Sparkles size={14} />
                    Explain with AI
                  </button>
                )}
                {typeof onProposeEditWithAI === "function" &&
                  fetchState.status === "success" &&
                  !fetchState.data?.isEmpty && (
                    <button
                      type="button"
                      className="btn-secondary viewer-explain-ai-btn"
                      onClick={() => {
                        onClose();
                        onProposeEditWithAI(filePath);
                      }}
                    >
                      <Wand2 size={14} />
                      Propose Edit with AI
                    </button>
                  )}
              </div>
            </section>

            <section className="viewer-panel-card">
              <div className="viewer-panel-header">
                <div className="viewer-panel-title">
                  <Code2 size={16} />
                  <h3>Dependency Context</h3>
                </div>
              </div>

              {!dependencyResult ? (
                <div className="viewer-dep-prompt">
                  <p>
                    Run the AST Dependency Engine to inspect imports, dependents, and external
                    packages for this file.
                  </p>
                  {typeof onRunDependencyAnalysis === "function" && (
                    <button
                      type="button"
                      className="btn-primary"
                      onClick={() => {
                        onClose();
                        onRunDependencyAnalysis();
                      }}
                      disabled={dependencyStatus === "loading"}
                    >
                      Analyze Dependencies
                    </button>
                  )}
                </div>
              ) : !dependencyNode ? (
                <p className="dep-none">
                  This file was not part of the analyzed JS/JSX/TS/TSX dependency graph.
                </p>
              ) : (
                <div className="viewer-dep-groups">
                  <div className="viewer-dep-group">
                    <h4>
                      Imported Files <span>{internalImports.length}</span>
                    </h4>
                    {internalImports.length === 0 ? (
                      <p className="dep-none">No internal repository imports.</p>
                    ) : (
                      <ul className="inspector-rel-list">
                        {internalImports.map((imp, idx) => (
                          <li key={`${imp.resolvedPath}-${idx}`}>
                            <button
                              type="button"
                              className="dep-rel-link"
                              onClick={() => handleNavigateToFile(imp.resolvedPath)}
                            >
                              <ArrowRight size={12} />
                              <code>{imp.resolvedPath}</code>
                            </button>
                            <div className="inspector-rel-sub">
                              <span className="dep-kind-pill">{imp.type}</span>
                              {imp.line && <span className="dep-line-num">L{imp.line}</span>}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="viewer-dep-group">
                    <h4>
                      Imported By <span>{incomingDependents.length}</span>
                    </h4>
                    {incomingDependents.length === 0 ? (
                      <p className="dep-none">No analyzed files import this file.</p>
                    ) : (
                      <ul className="inspector-rel-list">
                        {incomingDependents.map((inc) => (
                          <li key={`${inc.source}-${inc.rawSpecifier}`}>
                            <button
                              type="button"
                              className="dep-rel-link"
                              onClick={() => handleNavigateToFile(inc.source)}
                            >
                              <ArrowRight size={12} />
                              <code>{inc.source}</code>
                            </button>
                            <div className="inspector-rel-sub">
                              <span className="dep-kind-pill">{inc.type}</span>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="viewer-dep-group">
                    <h4>
                      External Packages <span>{externalImports.length}</span>
                    </h4>
                    {externalImports.length === 0 ? (
                      <p className="dep-none">No external packages imported.</p>
                    ) : (
                      <div className="inspector-pkg-list">
                        {externalImports.map((imp, idx) => (
                          <span key={`${imp.rawSpecifier}-${idx}`} className="dep-package-pill">
                            <Package size={12} />
                            <span>{imp.packageName}</span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {unresolvedImports.length > 0 && (
                    <div className="viewer-dep-group">
                      <h4>
                        Unresolved Imports <span>{unresolvedImports.length}</span>
                      </h4>
                      <ul className="inspector-rel-list">
                        {unresolvedImports.map((imp, idx) => (
                          <li key={`${imp.rawSpecifier}-${idx}`} className="is-unresolved">
                            <div className="dep-ext-row">
                              <AlertCircle size={12} />
                              <code>{imp.rawSpecifier}</code>
                              {imp.line && <span className="dep-line-num">L{imp.line}</span>}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </section>
          </aside>
        </div>
      </div>
    </div>
  );
}
