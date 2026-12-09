import { useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Ban,
  FileCode2,
  GitCompareArrows,
  Layers,
  Loader2,
  Network,
  Package,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { DependencyList } from "./DependencyList";
import { selectSourceCandidates } from "../services/sourceFetcher";

const MAX_FILES_OPTIONS = [50, 100, 150, 250];

export function DependencyDashboard({
  repo,
  treeItems,
  status,
  progress,
  result,
  error,
  maxFiles,
  onChangeMaxFiles,
  onRunAnalysis,
  onCancelAnalysis,
  onOpenFile,
}) {
  const [selectedFileId, setSelectedFileId] = useState(null);

  const candidatePreview = useMemo(
    () => selectSourceCandidates(treeItems, { maxFiles }),
    [treeItems, maxFiles]
  );

  const progressPercent = useMemo(() => {
    if (!progress || !progress.total) return 0;
    return Math.min(100, Math.round((progress.completed / progress.total) * 100));
  }, [progress]);

  const metrics = result?.metrics;

  return (
    <section
      id="dependency-engine"
      className="dependency-section"
      aria-label="Code Dependency Engine"
    >
      <div className="dependency-header-card">
        <div className="dependency-header-info">
          <div className="dependency-title-row">
            <div className="dependency-icon-box">
              <Network size={20} />
            </div>
            <div>
              <span className="eyebrow">MILESTONE 3 · AST DEPENDENCY ENGINE</span>
              <h2>Code Dependency Analysis</h2>
            </div>
          </div>

          <p>
            Parses JavaScript, JSX, TypeScript, and TSX files with <code>@babel/parser</code> to
            map internal imports, external packages, unresolved references, and declarations.
          </p>
        </div>

        <div className="dependency-header-controls">
          <label className="max-files-control">
            <span>Max files</span>
            <select
              value={maxFiles}
              onChange={(e) => onChangeMaxFiles(Number(e.target.value))}
              disabled={status === "loading"}
            >
              {MAX_FILES_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt} files
                </option>
              ))}
            </select>
          </label>

          {status === "loading" ? (
            <button
              type="button"
              className="btn-secondary"
              onClick={onCancelAnalysis}
            >
              <Ban size={15} />
              Cancel
            </button>
          ) : (
            <button
              type="button"
              className="btn-primary"
              onClick={onRunAnalysis}
              disabled={candidatePreview.totalCandidates === 0}
            >
              {status === "success" ? (
                <>
                  <RefreshCw size={15} />
                  Re-analyze Dependencies
                </>
              ) : (
                <>
                  <Sparkles size={15} />
                  Analyze Dependencies
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {status === "idle" && (
        <div className="dependency-idle-card">
          {candidatePreview.totalCandidates === 0 ? (
            <>
              <AlertTriangle size={20} />
              <div>
                <strong>No supported JS/JSX/TS/TSX source files found</strong>
                <p>
                  This dependency engine currently inspects JavaScript, JSX, TypeScript, and TSX
                  files outside <code>node_modules</code>, <code>dist</code>, <code>build</code>,
                  and generated directories.
                </p>
              </div>
            </>
          ) : (
            <>
              <GitCompareArrows size={20} />
              <div>
                <strong>
                  {candidatePreview.totalCandidates.toLocaleString()} eligible source files detected
                  in {repo.fullName}
                </strong>
                <p>
                  Click <strong>Analyze Dependencies</strong> to fetch up to{" "}
                  {Math.min(maxFiles, candidatePreview.totalCandidates).toLocaleString()} prioritized
                  source files (max 250 KB each) and build structured dependency nodes & edges.
                </p>
              </div>
            </>
          )}
        </div>
      )}

      {status === "loading" && (
        <div className="dependency-progress-card" role="status" aria-live="polite">
          <div className="dependency-progress-top">
            <div className="dependency-progress-label">
              <Loader2 size={17} className="spin-icon" />
              <span>
                {progress?.phase === "parsing"
                  ? "Parsing AST imports & declarations"
                  : progress?.phase === "fetching"
                    ? "Fetching source files from GitHub"
                    : "Selecting candidate source files"}
              </span>
            </div>
            <strong>
              {progress?.completed ?? 0} / {progress?.total ?? 0} ({progressPercent}%)
            </strong>
          </div>

          <div className="dependency-progress-track">
            <div
              className="dependency-progress-fill"
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          <div className="dependency-progress-meta">
            <span>
              {progress?.currentFile ? (
                <>
                  Current: <code>{progress.currentFile}</code>
                </>
              ) : (
                "Preparing request queue..."
              )}
            </span>
            {progress?.failedCount > 0 && (
              <span className="dep-metric-warn">
                {progress.failedCount} failed request(s) skipped
              </span>
            )}
          </div>
        </div>
      )}

      {status === "error" && (
        <div className="dependency-error-card" role="alert">
          <AlertCircle size={20} />
          <div className="dependency-error-body">
            <strong>Dependency analysis failed</strong>
            <p>{error || "An unexpected error occurred while analyzing source dependencies."}</p>
          </div>
          <button type="button" className="btn-primary" onClick={onRunAnalysis}>
            <RefreshCw size={15} />
            Retry
          </button>
        </div>
      )}

      {status === "success" && result && metrics && (
        <div className="dependency-results">
          {(metrics.skippedByLimit > 0 ||
            metrics.skippedBySize > 0 ||
            metrics.filesFailedToFetch > 0) && (
            <div className="dependency-notice-banner" role="status">
              <AlertTriangle size={16} />
              <span>
                Analyzed <strong>{metrics.filesAnalyzed}</strong> of{" "}
                <strong>{metrics.totalCandidateFiles}</strong> eligible JS/TS files
                {metrics.skippedByLimit > 0 &&
                  ` (${metrics.skippedByLimit} skipped by ${result.limits.maxFiles}-file limit)`}
                {metrics.skippedBySize > 0 &&
                  ` · ${metrics.skippedBySize} skipped over 250 KB`}
                {metrics.filesFailedToFetch > 0 &&
                  ` · ${metrics.filesFailedToFetch} failed to fetch`}
                .
              </span>
            </div>
          )}

          {result.circularDependencies.length > 0 && (
            <div className="dependency-cycle-banner" role="status">
              <div className="cycle-banner-header">
                <AlertTriangle size={17} />
                <strong>
                  {result.circularDependencies.length} circular{" "}
                  {result.circularDependencies.length === 1 ? "dependency" : "dependencies"}{" "}
                  detected
                </strong>
              </div>
              <ul className="cycle-list">
                {result.circularDependencies.slice(0, 5).map((cycle) => {
                  const label = cycle.join(" -> ");
                  return (
                    <li key={label}>
                      <code>{label}</code>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <div className="dep-stats-grid">
            <article className="stat-card">
              <div className="stat-card-top">
                <span>Files Analyzed</span>
                <FileCode2 size={18} />
              </div>
              <strong>{metrics.filesAnalyzed.toLocaleString()}</strong>
              <small>
                {result.nodes.length.toLocaleString()} graph nodes prepared
              </small>
            </article>

            <article className="stat-card">
              <div className="stat-card-top">
                <span>Total Dependencies</span>
                <Layers size={18} />
              </div>
              <strong>{metrics.totalDependencies.toLocaleString()}</strong>
              <small>Internal edges + external & unresolved refs</small>
            </article>

            <article className="stat-card">
              <div className="stat-card-top">
                <span>Internal Dependencies</span>
                <GitCompareArrows size={18} />
              </div>
              <strong>{metrics.internalDependencies.toLocaleString()}</strong>
              <small>Resolved repository graph edges</small>
            </article>

            <article className="stat-card">
              <div className="stat-card-top">
                <span>External Packages</span>
                <Package size={18} />
              </div>
              <strong>{metrics.externalPackagesCount.toLocaleString()}</strong>
              <small>
                {metrics.externalImportReferences.toLocaleString()} import statements
              </small>
            </article>

            <article className="stat-card">
              <div className="stat-card-top">
                <span>Unresolved Imports</span>
                <AlertCircle size={18} />
              </div>
              <strong>{metrics.unresolvedCount.toLocaleString()}</strong>
              <small>Missing local paths or custom aliases</small>
            </article>
          </div>

          <div className="dep-rankings-grid">
            <article className="dep-ranking-card">
              <div className="dep-ranking-header">
                <h3>Most Imported Files</h3>
                <span>Incoming dependents</span>
              </div>
              {metrics.mostImportedFiles.length === 0 ? (
                <p className="dep-none">No internal file imports resolved.</p>
              ) : (
                <ul className="dep-ranking-list">
                  {metrics.mostImportedFiles.map((item) => (
                    <li key={item.path}>
                      <button
                        type="button"
                        onClick={() => setSelectedFileId(item.path)}
                        title={item.path}
                      >
                        <span className="dep-rank-path">
                          <strong>{item.name}</strong>
                          <small>{item.path}</small>
                        </span>
                        <span className="dep-rank-count">
                          {item.count} <ArrowUpRight size={13} />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </article>

            <article className="dep-ranking-card">
              <div className="dep-ranking-header">
                <h3>Most Outgoing Dependencies</h3>
                <span>Internal targets</span>
              </div>
              {metrics.mostOutgoingFiles.length === 0 ? (
                <p className="dep-none">No outgoing internal imports resolved.</p>
              ) : (
                <ul className="dep-ranking-list">
                  {metrics.mostOutgoingFiles.map((item) => (
                    <li key={item.path}>
                      <button
                        type="button"
                        onClick={() => setSelectedFileId(item.path)}
                        title={item.path}
                      >
                        <span className="dep-rank-path">
                          <strong>{item.name}</strong>
                          <small>{item.path}</small>
                        </span>
                        <span className="dep-rank-count">
                          {item.count} <ArrowUpRight size={13} />
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          </div>

          {result.externalPackages.length > 0 && (
            <div className="dep-packages-card">
              <div className="dep-ranking-header">
                <h3>Detected External Packages</h3>
                <span>{result.externalPackages.length} unique packages</span>
              </div>
              <div className="dep-package-pills">
                {result.externalPackages.slice(0, 32).map((pkg) => (
                  <span key={pkg.name} className="dep-package-pill">
                    <Package size={12} />
                    <span>{pkg.name}</span>
                    <strong>{pkg.count}</strong>
                  </span>
                ))}
              </div>
            </div>
          )}

          <DependencyList
            graph={result}
            selectedFileId={selectedFileId}
            onSelectFile={setSelectedFileId}
            onOpenFile={onOpenFile}
          />
        </div>
      )}
    </section>
  );
}
