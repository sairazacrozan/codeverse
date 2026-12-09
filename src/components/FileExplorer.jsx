import { useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  FolderTree,
  Search,
  X,
} from "lucide-react";
import { FileIcon } from "./FileIcon";
import { collectFolderPaths, filterFileTree } from "../utils/fileTree";

function formatFileSize(bytes) {
  if (typeof bytes !== "number" || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function TreeNodeRow({
  node,
  depth,
  expandedPaths,
  selectedPath,
  onToggleFolder,
  onSelectNode,
  onOpenFile,
}) {
  const isFolder = node.type === "folder";
  const isExpanded = isFolder && expandedPaths.has(node.path);
  const isSelected = selectedPath === node.path;

  const folderChildren = isFolder
    ? node.children.filter((child) => child.type === "folder")
    : [];
  const fileChildren = isFolder
    ? node.children.filter((child) => child.type !== "folder")
    : [];

  return (
    <div className="tree-branch">
      <button
        type="button"
        className={`tree-row ${isFolder ? "tree-row-folder" : "tree-row-file"} ${isSelected ? "is-selected" : ""}`}
        style={{ paddingLeft: `${14 + depth * 18}px` }}
        onClick={() => {
          onSelectNode(node);
          if (isFolder) {
            onToggleFolder(node.path);
          } else if (node.type === "file" && typeof onOpenFile === "function") {
            onOpenFile(node.path, node.size);
          }
        }}
        aria-expanded={isFolder ? isExpanded : undefined}
        title={node.path}
      >
        <span className="tree-row-main">
          <span className="tree-chevron" aria-hidden="true">
            {isFolder ? (
              isExpanded ? (
                <ChevronDown size={14} />
              ) : (
                <ChevronRight size={14} />
              )
            ) : (
              <span className="tree-chevron-spacer" />
            )}
          </span>

          <FileIcon name={node.name} type={node.type} isOpen={isExpanded} size={16} />

          <span className="tree-node-name">{node.name}</span>

          <span className={`tree-kind-tag ${isFolder ? "tag-folder" : "tag-file"}`}>
            {isFolder ? "folder" : node.type === "submodule" ? "submodule" : "file"}
          </span>
        </span>

        <span className="tree-row-meta">
          <span className="tree-node-path">{node.path}</span>
          {isFolder ? (
            <span className="tree-item-count">
              {node.children.length} {node.children.length === 1 ? "item" : "items"}
            </span>
          ) : (
            node.size !== null && (
              <span className="tree-file-size">{formatFileSize(node.size)}</span>
            )
          )}
        </span>
      </button>

      {isFolder && isExpanded && node.children.length > 0 && (
        <div className="tree-children" role="group">
          {folderChildren.map((child) => (
            <TreeNodeRow
              key={child.path}
              node={child}
              depth={depth + 1}
              expandedPaths={expandedPaths}
              selectedPath={selectedPath}
              onToggleFolder={onToggleFolder}
              onSelectNode={onSelectNode}
              onOpenFile={onOpenFile}
            />
          ))}
          {fileChildren.map((child) => (
            <TreeNodeRow
              key={child.path}
              node={child}
              depth={depth + 1}
              expandedPaths={expandedPaths}
              selectedPath={selectedPath}
              onToggleFolder={onToggleFolder}
              onSelectNode={onSelectNode}
              onOpenFile={onOpenFile}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function FileExplorer({
  nodes,
  totalFiles,
  totalFolders,
  defaultBranch,
  onOpenFile,
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedPaths, setExpandedPaths] = useState(() => new Set());
  const [selectedNode, setSelectedNode] = useState(null);

  const allFolderPaths = useMemo(() => collectFolderPaths(nodes), [nodes]);

  const { nodes: visibleNodes, expandedBySearch, matchCount } = useMemo(
    () => filterFileTree(nodes, searchQuery),
    [nodes, searchQuery]
  );

  const isSearching = searchQuery.trim().length > 0;
  const activeExpandedPaths = useMemo(() => {
    if (!isSearching) return expandedPaths;
    const merged = new Set(expandedPaths);
    for (const path of expandedBySearch) {
      merged.add(path);
    }
    return merged;
  }, [isSearching, expandedPaths, expandedBySearch]);

  const rootFolders = useMemo(
    () => visibleNodes.filter((node) => node.type === "folder"),
    [visibleNodes]
  );
  const rootFiles = useMemo(
    () => visibleNodes.filter((node) => node.type !== "folder"),
    [visibleNodes]
  );

  const handleToggleFolder = (folderPath) => {
    setExpandedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(folderPath)) {
        next.delete(folderPath);
      } else {
        next.add(folderPath);
      }
      return next;
    });
  };

  const handleExpandAll = () => {
    const capped = new Set();
    let count = 0;
    for (const path of allFolderPaths) {
      capped.add(path);
      count += 1;
      if (count >= 450) break;
    }
    setExpandedPaths(capped);
  };

  const handleCollapseAll = () => {
    setExpandedPaths(new Set());
  };

  return (
    <section className="explorer-card" aria-label="Repository file explorer">
      <div className="explorer-header">
        <div className="explorer-title-wrap">
          <div className="explorer-icon-box">
            <FolderTree size={18} />
          </div>
          <div>
            <h2>Repository Explorer</h2>
            <p>
              {totalFolders.toLocaleString()} folders · {totalFiles.toLocaleString()} files · branch{" "}
              <code>{defaultBranch}</code>
            </p>
          </div>
        </div>

        <div className="explorer-controls">
          <div className="explorer-search">
            <Search size={15} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter files or paths..."
              aria-label="Filter repository files"
            />
            {searchQuery && (
              <button
                type="button"
                className="explorer-search-clear"
                onClick={() => setSearchQuery("")}
                aria-label="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="explorer-actions">
            <button
              type="button"
              className="explorer-action-btn"
              onClick={handleExpandAll}
              disabled={totalFolders === 0}
            >
              Expand folders
            </button>
            <button
              type="button"
              className="explorer-action-btn"
              onClick={handleCollapseAll}
              disabled={expandedPaths.size === 0}
            >
              Collapse all
            </button>
          </div>
        </div>
      </div>

      <div className="explorer-path-bar">
        <span className="path-label">Selected path:</span>
        <code>{selectedNode ? selectedNode.path : "/ (repository root)"}</code>
        {isSearching && (
          <span className="search-match-pill">
            {matchCount} {matchCount === 1 ? "match" : "matches"}
          </span>
        )}
      </div>

      {visibleNodes.length === 0 ? (
        <div className="explorer-empty">
          <p>
            No files or folders matched <code>{searchQuery}</code>.
          </p>
          <button
            type="button"
            className="explorer-action-btn"
            onClick={() => setSearchQuery("")}
          >
            Reset filter
          </button>
        </div>
      ) : (
        <div className="explorer-tree" role="tree">
          {rootFolders.length > 0 && (
            <div className="tree-group">
              <div className="tree-group-header">
                <span>Folders</span>
                <span>{rootFolders.length}</span>
              </div>
              {rootFolders.map((node) => (
                <TreeNodeRow
                  key={node.path}
                  node={node}
                  depth={0}
                  expandedPaths={activeExpandedPaths}
                  selectedPath={selectedNode?.path ?? null}
                  onToggleFolder={handleToggleFolder}
                  onSelectNode={setSelectedNode}
                  onOpenFile={onOpenFile}
                />
              ))}
            </div>
          )}

          {rootFiles.length > 0 && (
            <div className="tree-group">
              <div className="tree-group-header">
                <span>Root Files</span>
                <span>{rootFiles.length}</span>
              </div>
              {rootFiles.map((node) => (
                <TreeNodeRow
                  key={node.path}
                  node={node}
                  depth={0}
                  expandedPaths={activeExpandedPaths}
                  selectedPath={selectedNode?.path ?? null}
                  onToggleFolder={handleToggleFolder}
                  onSelectNode={setSelectedNode}
                  onOpenFile={onOpenFile}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
