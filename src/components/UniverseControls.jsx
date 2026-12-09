import {
  AlertTriangle,
  Crosshair,
  Maximize2,
  Minimize2,
  Minus,
  Orbit,
  Package,
  Plus,
  RotateCcw,
  Search,
  Tag,
  X,
} from "lucide-react";

const NODE_LIMIT_OPTIONS = [
  { value: 30, label: "30 nodes" },
  { value: 60, label: "60 nodes" },
  { value: 100, label: "100 nodes" },
  { value: 150, label: "150 nodes" },
  { value: 250, label: "250 nodes" },
  { value: 0, label: "All nodes" },
];

function getNextHigherLimit(currentLimit) {
  if (currentLimit === 0) return 0;
  if (currentLimit < 60) return 60;
  if (currentLimit < 100) return 100;
  if (currentLimit < 150) return 150;
  if (currentLimit < 250) return 250;
  return 0;
}

export function UniverseHeaderControls({
  searchQuery,
  onChangeSearch,
  availableFilters,
  activeFilter,
  onChangeFilter,
  nodeLimit,
  onChangeNodeLimit,
  showExternalPackages,
  onToggleExternalPackages,
  hasCycles,
  highlightCycles,
  onToggleHighlightCycles,
  isLimited,
  displayedInternalCount,
  matchingInternalCount,
}) {
  return (
    <div className="universe-controls-header">
      <div className="arch-header-actions">
        <button
          type="button"
          className={`arch-toggle-btn ${showExternalPackages ? "is-active" : ""}`}
          onClick={onToggleExternalPackages}
        >
          <Package size={14} />
          External packages
        </button>

        {hasCycles && (
          <button
            type="button"
            className={`arch-toggle-btn is-cycle-btn ${highlightCycles ? "is-active" : ""}`}
            onClick={onToggleHighlightCycles}
          >
            <AlertTriangle size={14} />
            Highlight cycles
          </button>
        )}

        <label className="max-files-control">
          <span>Limit</span>
          <select
            value={nodeLimit}
            onChange={(e) => onChangeNodeLimit(Number(e.target.value))}
            aria-label="Maximum 3D universe nodes"
          >
            {NODE_LIMIT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="arch-filter-bar">
        <div className="explorer-search arch-search-box">
          <Search size={15} />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onChangeSearch(e.target.value)}
            placeholder="Search 3D nodes by file name or path..."
            aria-label="Search 3D universe files"
          />
          {searchQuery && (
            <button
              type="button"
              className="explorer-search-clear"
              onClick={() => onChangeSearch("")}
              aria-label="Clear 3D search"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div className="dep-filter-pills" role="group" aria-label="Filter 3D universe nodes">
          {availableFilters.map((filter) => (
            <button
              key={filter.id}
              type="button"
              className={`dep-filter-pill ${activeFilter === filter.id ? "is-active" : ""}`}
              onClick={() => onChangeFilter(filter.id)}
            >
              {filter.label} ({filter.count})
            </button>
          ))}
        </div>
      </div>

      {isLimited && (
        <div className="arch-limit-warning" role="status">
          <AlertTriangle size={16} />
          <span>
            Rendering <strong>{displayedInternalCount}</strong> of{" "}
            <strong>{matchingInternalCount}</strong> matching files (ranked by connectivity) to
            keep WebGL smooth.
          </span>
          <button
            type="button"
            className="explorer-action-btn"
            onClick={() => onChangeNodeLimit(getNextHigherLimit(nodeLimit))}
          >
            {getNextHigherLimit(nodeLimit) === 0
              ? "Show all nodes"
              : `Increase to ${getNextHigherLimit(nodeLimit)}`}
          </button>
        </div>
      )}
    </div>
  );
}

export function UniverseViewportToolbar({
  hasSelection,
  autoRotate,
  showAllLabels,
  isExpanded,
  onZoomIn,
  onZoomOut,
  onResetCamera,
  onFocusSelected,
  onToggleAutoRotate,
  onToggleShowLabels,
  onToggleExpand,
}) {
  return (
    <div className="arch-floating-controls" role="toolbar" aria-label="3D universe controls">
      <button
        type="button"
        onClick={onZoomIn}
        title="Zoom in"
        aria-label="Zoom in 3D camera"
      >
        <Plus size={15} />
      </button>
      <button
        type="button"
        onClick={onZoomOut}
        title="Zoom out"
        aria-label="Zoom out 3D camera"
      >
        <Minus size={15} />
      </button>
      <button
        type="button"
        onClick={onResetCamera}
        title="Reset camera"
        aria-label="Reset 3D camera"
      >
        <RotateCcw size={15} />
      </button>
      <button
        type="button"
        disabled={!hasSelection}
        onClick={onFocusSelected}
        title="Focus selected node"
        aria-label="Focus selected 3D node"
      >
        <Crosshair size={15} />
      </button>
      <button
        type="button"
        className={autoRotate ? "is-active" : ""}
        onClick={onToggleAutoRotate}
        title="Toggle auto-orbit"
        aria-label="Toggle auto-orbit"
      >
        <Orbit size={15} />
      </button>
      <button
        type="button"
        className={showAllLabels ? "is-active" : ""}
        onClick={onToggleShowLabels}
        title="Toggle hub labels"
        aria-label="Toggle hub labels"
      >
        <Tag size={15} />
      </button>
      <button
        type="button"
        className={isExpanded ? "is-active" : ""}
        onClick={onToggleExpand}
        title={isExpanded ? "Collapse 3D canvas" : "Expand 3D canvas"}
        aria-label={isExpanded ? "Collapse 3D canvas" : "Expand 3D canvas"}
      >
        {isExpanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
      </button>
    </div>
  );
}
