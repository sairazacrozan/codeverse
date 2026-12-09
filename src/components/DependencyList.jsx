import { useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Boxes,
  Code2,
  GitCompareArrows,
  Package,
  Search,
  X,
} from "lucide-react";
import { FileIcon } from "./FileIcon";

const EMPTY_NODES = [];

const FILTER_MODES = [
  { id: "all", label: "All files" },
  { id: "internal", label: "Internal links" },
  { id: "external", label: "External pkgs" },
  { id: "unresolved", label: "Unresolved" },
];

export function DependencyList({
  graph,
  selectedFileId,
  onSelectFile,
  onOpenFile,
}) {
  const [query, setQuery] = useState("");
  const [filterMode, setFilterMode] = useState("all");

  const nodes = graph?.nodes ?? EMPTY_NODES;

  const filteredNodes = useMemo(() => {
    const q = query.trim().toLowerCase();

    return nodes.filter((node) => {
      if (filterMode === "internal" && node.outgoingCount === 0 && node.incomingCount === 0) {
        return false;
      }
      if (
        filterMode === "external" &&
        !node.imports.some((imp) => imp.classification === "external")
      ) {
        return false;
      }
      if (
        filterMode === "unresolved" &&
        !node.imports.some((imp) => imp.classification === "unresolved")
      ) {
        return false;
      }

      if (!q) return true;

      if (node.path.toLowerCase().includes(q) || node.name.toLowerCase().includes(q)) {
        return true;
      }

      return node.imports.some(
        (imp) =>
          imp.rawSpecifier.toLowerCase().includes(q) ||
          (imp.resolvedPath && imp.resolvedPath.toLowerCase().includes(q)) ||
          (imp.packageName && imp.packageName.toLowerCase().includes(q))
      );
    });
  }, [nodes, query, filterMode]);

  const activeNode = useMemo(() => {
    if (selectedFileId) {
      const exact = nodes.find((node) => node.id === selectedFileId);
      if (exact) return exact;
    }
    return filteredNodes[0] || nodes[0] || null;
  }, [nodes, filteredNodes, selectedFileId]);

  const internalImports = useMemo(
    () =>
      (activeNode?.imports || []).filter(
        (imp) => imp.classification === "internal"
      ),
    [activeNode]
  );

  const externalImports = useMemo(
    () =>
      (activeNode?.imports || []).filter(
        (imp) => imp.classification === "external"
      ),
    [activeNode]
  );

  const unresolvedImports = useMemo(
    () =>
      (activeNode?.imports || []).filter(
        (imp) => imp.classification === "unresolved"
      ),
    [activeNode]
  );

  return (
    <div className="dep-explorer-card">
      <div className="dep-explorer-toolbar">
        <div className="dep-toolbar-title">
          <GitCompareArrows size={17} />
          <h3>File Dependency Inspector</h3>
          <span>{filteredNodes.length} files</span>
        </div>

        <div className="dep-toolbar-controls">
          <div className="explorer-search">
            <Search size={15} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search file, import path, or package..."
              aria-label="Search dependency files and imports"
            />
            {query && (
              <button
                type="button"
                className="explorer-search-clear"
                onClick={() => setQuery("")}
                aria-label="Clear dependency search"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="dep-filter-pills" role="group" aria-label="Filter dependencies">
            {FILTER_MODES.map((mode) => (
              <button
                key={mode.id}
                type="button"
                className={`dep-filter-pill ${filterMode === mode.id ? "is-active" : ""}`}
                onClick={() => setFilterMode(mode.id)}
              >
                {mode.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="dep-split-grid">
        <div className="dep-file-list" role="listbox" aria-label="Analyzed files">
          {filteredNodes.length === 0 ? (
            <div className="dep-empty-list">
              <p>No files match the current filter.</p>
            </div>
          ) : (
            filteredNodes.map((node) => {
              const isSelected = activeNode?.id === node.id;
              const unresolvedCount = node.imports.filter(
                (imp) => imp.classification === "unresolved"
              ).length;

              return (
                <button
                  key={node.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`dep-file-item ${isSelected ? "is-selected" : ""}`}
                  onClick={() => onSelectFile(node.id)}
                >
                  <div className="dep-file-item-top">
                    <FileIcon name={node.name} type="file" size={15} />
                    <span className="dep-file-name">{node.name}</span>
                    {!node.analyzed && (
                      <span className="dep-badge-muted">target only</span>
                    )}
                    {node.parseError && (
                      <span className="dep-badge-warn" title={node.parseError}>
                        parse issue
                      </span>
                    )}
                  </div>

                  <div className="dep-file-path">{node.path}</div>

                  <div className="dep-file-metrics">
                    <span>{node.outgoingCount} outgoing</span>
                    <span>{node.incomingCount} incoming</span>
                    {unresolvedCount > 0 && (
                      <span className="dep-metric-warn">{unresolvedCount} unresolved</span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="dep-detail-pane">
          {!activeNode ? (
            <div className="dep-empty-detail">
              <Code2 size={24} />
              <p>Select a file to inspect its AST imports, dependents, and symbols.</p>
            </div>
          ) : (
            <div className="dep-detail-content">
              <div className="dep-detail-header">
                <div className="dep-detail-title-row">
                  <FileIcon name={activeNode.name} type="file" size={18} />
                  <div>
                    <h4>{activeNode.name}</h4>
                    <code>{activeNode.path}</code>
                  </div>
                </div>

                <div className="dep-detail-badges">
                  <span className="repo-badge">{activeNode.extension || "file"}</span>
                  <span className="repo-badge">
                    {activeNode.analyzed ? "AST parsed" : "Referenced target"}
                  </span>
                  {typeof onOpenFile === "function" && (
                    <button
                      type="button"
                      className="btn-primary dep-view-code-btn"
                      onClick={() => onOpenFile(activeNode.path, activeNode.size ?? null)}
                    >
                      <Code2 size={13} />
                      View Source
                    </button>
                  )}
                </div>
              </div>

              {activeNode.parseError && (
                <div className="dep-parse-error" role="status">
                  <AlertCircle size={15} />
                  <span>Parse warning: {activeNode.parseError}</span>
                </div>
              )}

              <div className="dep-detail-section">
                <h5>
                  Internal Imports <span>{internalImports.length}</span>
                </h5>
                {internalImports.length === 0 ? (
                  <p className="dep-none">No internal repository imports detected.</p>
                ) : (
                  <ul className="dep-rel-list">
                    {internalImports.map((imp, idx) => (
                      <li key={`${imp.rawSpecifier}-${imp.line ?? idx}`}>
                        <button
                          type="button"
                          className="dep-rel-link"
                          onClick={() => onSelectFile(imp.resolvedPath)}
                        >
                          <ArrowRight size={13} />
                          <code>{imp.resolvedPath}</code>
                        </button>
                        <div className="dep-rel-meta">
                          <span className="dep-kind-pill">{imp.type}</span>
                          {imp.importKind === "type" && (
                            <span className="dep-kind-pill is-type">type</span>
                          )}
                          <span className="dep-raw-spec">{imp.rawSpecifier}</span>
                          {imp.line && <span className="dep-line-num">L{imp.line}</span>}
                        </div>
                        {imp.specifiers.length > 0 && (
                          <div className="dep-specifiers">
                            {imp.specifiers.join(", ")}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="dep-detail-section">
                <h5>
                  Imported By <span>{activeNode.incomingFrom.length}</span>
                </h5>
                {activeNode.incomingFrom.length === 0 ? (
                  <p className="dep-none">No analyzed files import this file.</p>
                ) : (
                  <ul className="dep-rel-list">
                    {activeNode.incomingFrom.map((inc) => (
                      <li key={`${inc.source}-${inc.rawSpecifier}`}>
                        <button
                          type="button"
                          className="dep-rel-link"
                          onClick={() => onSelectFile(inc.source)}
                        >
                          <ArrowRight size={13} />
                          <code>{inc.source}</code>
                        </button>
                        <div className="dep-rel-meta">
                          <span className="dep-kind-pill">{inc.type}</span>
                          <span className="dep-raw-spec">{inc.rawSpecifier}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="dep-detail-section">
                <h5>
                  External Packages <span>{externalImports.length}</span>
                </h5>
                {externalImports.length === 0 ? (
                  <p className="dep-none">No external package imports detected.</p>
                ) : (
                  <ul className="dep-rel-list">
                    {externalImports.map((imp, idx) => (
                      <li key={`${imp.rawSpecifier}-${imp.line ?? idx}`}>
                        <div className="dep-ext-row">
                          <Package size={13} />
                          <strong>{imp.packageName}</strong>
                          <span className="dep-raw-spec">{imp.rawSpecifier}</span>
                          {imp.line && <span className="dep-line-num">L{imp.line}</span>}
                        </div>
                        {imp.specifiers.length > 0 && (
                          <div className="dep-specifiers">
                            {imp.specifiers.join(", ")}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {unresolvedImports.length > 0 && (
                <div className="dep-detail-section">
                  <h5>
                    Unresolved Imports <span>{unresolvedImports.length}</span>
                  </h5>
                  <ul className="dep-rel-list">
                    {unresolvedImports.map((imp, idx) => (
                      <li key={`${imp.rawSpecifier}-${imp.line ?? idx}`} className="is-unresolved">
                        <div className="dep-ext-row">
                          <AlertCircle size={13} />
                          <code>{imp.rawSpecifier}</code>
                          {imp.line && <span className="dep-line-num">L{imp.line}</span>}
                        </div>
                        {imp.resolvedPath && (
                          <div className="dep-specifiers">
                            Expected path not found: {imp.resolvedPath}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {activeNode.analyzed && (
                <div className="dep-detail-section">
                  <h5>
                    Detected Declarations & Exports
                    <span>
                      {activeNode.functions.length + activeNode.classes.length}
                    </span>
                  </h5>

                  <div className="dep-symbols-grid">
                    <div className="dep-symbol-box">
                      <span>
                        <Boxes size={13} /> Functions ({activeNode.functions.length})
                      </span>
                      <p>
                        {activeNode.functions.length > 0
                          ? activeNode.functions.join(", ")
                          : "None"}
                      </p>
                    </div>
                    <div className="dep-symbol-box">
                      <span>
                        <Boxes size={13} /> Exported Functions (
                        {activeNode.exportedFunctions.length})
                      </span>
                      <p>
                        {activeNode.exportedFunctions.length > 0
                          ? activeNode.exportedFunctions.join(", ")
                          : "None"}
                      </p>
                    </div>
                    <div className="dep-symbol-box">
                      <span>
                        <Boxes size={13} /> Classes ({activeNode.classes.length})
                      </span>
                      <p>
                        {activeNode.classes.length > 0
                          ? activeNode.classes.join(", ")
                          : "None"}
                      </p>
                    </div>
                    <div className="dep-symbol-box">
                      <span>
                        <Boxes size={13} /> Exported Classes (
                        {activeNode.exportedClasses.length})
                      </span>
                      <p>
                        {activeNode.exportedClasses.length > 0
                          ? activeNode.exportedClasses.join(", ")
                          : "None"}
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
