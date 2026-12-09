import { useState } from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Code2,
  MousePointerClick,
  Package,
  X,
} from "lucide-react";
import { FileIcon } from "./FileIcon";

export function GraphNodeInspector({
  selectedGraphNode,
  visibleNodeIds,
  onSelectNode,
  onClearSelection,
  onCenterSelected,
  onOpenFile,
  onExplainWithAI,
}) {
  const [mobileOpen, setMobileOpen] = useState(true);

  if (!selectedGraphNode) {
    return (
      <aside className="graph-inspector graph-inspector-empty" aria-label="Node inspector">
        <div className="graph-inspector-placeholder">
          <div className="inspector-placeholder-icon">
            <MousePointerClick size={22} />
          </div>
          <h3>Node Selection Inspector</h3>
          <p>
            Click any file or external package node in the graph to inspect its imports, dependents,
            and dependency counts.
          </p>
        </div>
      </aside>
    );
  }

  const data = selectedGraphNode.data;
  const isExternal = data.kind === "external";
  const rawNode = data.rawNode;

  const internalImports = (rawNode?.imports || []).filter(
    (imp) => imp.classification === "internal" && imp.resolvedPath
  );
  const externalImports = (rawNode?.imports || []).filter(
    (imp) => imp.classification === "external"
  );
  const incomingList = rawNode?.incomingFrom || [];

  return (
    <aside className="graph-inspector" aria-label="Selected node details">
      <div className="graph-inspector-topbar">
        <div className="graph-inspector-title">
          {isExternal ? (
            <Package size={17} className="inspector-pkg-icon" />
          ) : (
            <FileIcon name={data.fileName} type="file" size={17} />
          )}
          <div className="inspector-name-wrap">
            <h3>{data.fileName}</h3>
            <code>{data.filePath}</code>
          </div>
        </div>

        <div className="inspector-top-actions">
          <button
            type="button"
            className="inspector-icon-btn"
            onClick={onCenterSelected}
            title="Center selected node"
            aria-label="Center selected node"
          >
            <Code2 size={14} />
          </button>
          <button
            type="button"
            className="inspector-icon-btn"
            onClick={onClearSelection}
            title="Clear selection"
            aria-label="Clear selection"
          >
            <X size={14} />
          </button>
          <button
            type="button"
            className="inspector-icon-btn inspector-mobile-toggle"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-label="Toggle node inspector"
          >
            {mobileOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>
      </div>

      <div className={`graph-inspector-body ${mobileOpen ? "is-open" : "is-collapsed"}`}>
        <div className="inspector-badges-row">
          <span className="repo-badge">{data.fileType}</span>
          {data.extension && <span className="repo-badge">{data.extension}</span>}
          {data.inCycle && (
            <span className="inspector-cycle-badge">
              <AlertTriangle size={11} />
              in cycle
            </span>
          )}
        </div>

        {!isExternal && (typeof onOpenFile === "function" || typeof onExplainWithAI === "function") && (
          <div className="inspector-primary-actions">
            {typeof onOpenFile === "function" && (
              <button
                type="button"
                className="btn-primary inspector-open-code-btn"
                onClick={() => onOpenFile(data.filePath, rawNode?.size ?? null)}
              >
                <Code2 size={14} />
                Open in Code Viewer
              </button>
            )}
            {typeof onExplainWithAI === "function" && (
              <button
                type="button"
                className="btn-secondary inspector-explain-ai-btn"
                onClick={() => onExplainWithAI(data.filePath)}
              >
                Explain with AI
              </button>
            )}
          </div>
        )}

        <div className="inspector-counts-grid">
          <div className="inspector-count-card">
            <span>
              <ArrowDownLeft size={13} /> Incoming
            </span>
            <strong>{data.incomingCount}</strong>
          </div>
          <div className="inspector-count-card">
            <span>
              <ArrowUpRight size={13} /> Outgoing
            </span>
            <strong>{data.outgoingCount}</strong>
          </div>
        </div>

        {isExternal ? (
          <div className="inspector-section">
            <h4>
              Imported By Files <span>{(data.importers || []).length}</span>
            </h4>
            {(data.importers || []).length === 0 ? (
              <p className="dep-none">No visible files import this package.</p>
            ) : (
              <ul className="inspector-rel-list">
                {data.importers.map((importerPath) => {
                  const isVisible = visibleNodeIds.has(importerPath);
                  return (
                    <li key={importerPath}>
                      <button
                        type="button"
                        className="dep-rel-link"
                        disabled={!isVisible}
                        onClick={() => isVisible && onSelectNode(importerPath)}
                      >
                        <ArrowRight size={12} />
                        <code>{importerPath}</code>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        ) : (
          <>
            <div className="inspector-section">
              <h4>
                Imported Files <span>{internalImports.length}</span>
              </h4>
              {internalImports.length === 0 ? (
                <p className="dep-none">No internal file imports.</p>
              ) : (
                <ul className="inspector-rel-list">
                  {internalImports.map((imp, idx) => {
                    const isVisible = visibleNodeIds.has(imp.resolvedPath);
                    return (
                      <li key={`${imp.resolvedPath}-${idx}`}>
                        <button
                          type="button"
                          className="dep-rel-link"
                          disabled={!isVisible}
                          onClick={() => isVisible && onSelectNode(imp.resolvedPath)}
                          title={
                            isVisible
                              ? `Select ${imp.resolvedPath}`
                              : "Hidden by current filter or node limit"
                          }
                        >
                          <ArrowRight size={12} />
                          <code>{imp.resolvedPath}</code>
                        </button>
                        <div className="inspector-rel-sub">
                          <span className="dep-kind-pill">{imp.type}</span>
                          {!isVisible && (
                            <span className="inspector-hidden-note">outside current view</span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="inspector-section">
              <h4>
                Imported By <span>{incomingList.length}</span>
              </h4>
              {incomingList.length === 0 ? (
                <p className="dep-none">No analyzed files import this file.</p>
              ) : (
                <ul className="inspector-rel-list">
                  {incomingList.map((inc) => {
                    const isVisible = visibleNodeIds.has(inc.source);
                    return (
                      <li key={`${inc.source}-${inc.rawSpecifier}`}>
                        <button
                          type="button"
                          className="dep-rel-link"
                          disabled={!isVisible}
                          onClick={() => isVisible && onSelectNode(inc.source)}
                          title={
                            isVisible
                              ? `Select ${inc.source}`
                              : "Hidden by current filter or node limit"
                          }
                        >
                          <ArrowRight size={12} />
                          <code>{inc.source}</code>
                        </button>
                        <div className="inspector-rel-sub">
                          <span className="dep-kind-pill">{inc.type}</span>
                          {!isVisible && (
                            <span className="inspector-hidden-note">outside current view</span>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="inspector-section">
              <h4>
                External Packages <span>{externalImports.length}</span>
              </h4>
              {externalImports.length === 0 ? (
                <p className="dep-none">No external packages imported.</p>
              ) : (
                <div className="inspector-pkg-list">
                  {externalImports.map((imp, idx) => {
                    const pkgNodeId = `pkg:${imp.packageName}`;
                    const canSelectPkg = visibleNodeIds.has(pkgNodeId);
                    return canSelectPkg ? (
                      <button
                        key={`${imp.rawSpecifier}-${idx}`}
                        type="button"
                        className="dep-package-pill inspector-pkg-btn"
                        onClick={() => onSelectNode(pkgNodeId)}
                      >
                        <Package size={12} />
                        <span>{imp.packageName}</span>
                      </button>
                    ) : (
                      <span key={`${imp.rawSpecifier}-${idx}`} className="dep-package-pill">
                        <Package size={12} />
                        <span>{imp.packageName}</span>
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
