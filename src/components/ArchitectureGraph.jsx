import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Background,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  AlertTriangle,
  Crosshair,
  Grid,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Minus,
  Network,
  Package,
  Plus,
  RotateCcw,
  Scan,
  Search,
  X,
} from "lucide-react";
import {
  GraphExternalPackageNode,
  GraphFileNode,
} from "./GraphFileNode";
import { GraphNodeInspector } from "./GraphNodeInspector";
import { buildArchitectureGraphData } from "../utils/graphBuilder";
import { applyDagreLayout } from "../utils/graphLayout";

const NODE_TYPES = {
  fileNode: GraphFileNode,
  externalPackageNode: GraphExternalPackageNode,
};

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

function ArchitectureGraphCanvas({
  dependencyResult,
  controlledSelectedNodeId,
  onControlledSelectNodeId,
  embedded = false,
  onOpenFile,
  onExplainWithAI,
}) {
  const { zoomIn, zoomOut, fitView, setCenter, getZoom } = useReactFlow();

  const [activeFilter, setActiveFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [nodeLimit, setNodeLimit] = useState(60);
  const [layoutDirection, setLayoutDirection] = useState("TB");
  const [showExternalPackages, setShowExternalPackages] = useState(false);
  const [showMinimap, setShowMinimap] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [isExpanded, setIsExpanded] = useState(false);
  const [localSelectedNodeId, setLocalSelectedNodeId] = useState(null);
  const [highlightCycles, setHighlightCycles] = useState(true);

  const isControlled = typeof onControlledSelectNodeId === "function";
  const selectedNodeId = isControlled
    ? controlledSelectedNodeId
    : localSelectedNodeId;
  const setSelectedNodeId = isControlled
    ? onControlledSelectNodeId
    : setLocalSelectedNodeId;

  const rawGraph = useMemo(
    () =>
      buildArchitectureGraphData(dependencyResult, {
        activeFilter,
        searchQuery,
        nodeLimit,
        showExternalPackages,
      }),
    [dependencyResult, activeFilter, searchQuery, nodeLimit, showExternalPackages]
  );

  // If the current filter disappears due to new data, safely fall back to "all"
  const safeActiveFilter = useMemo(() => {
    if (
      activeFilter !== "all" &&
      !rawGraph.availableFilters.some((f) => f.id === activeFilter)
    ) {
      return "all";
    }
    return activeFilter;
  }, [activeFilter, rawGraph.availableFilters]);

  const layoutedGraph = useMemo(() => {
    const nodes = applyDagreLayout(rawGraph.nodes, rawGraph.edges, layoutDirection);
    return {
      nodes,
      edges: rawGraph.edges,
    };
  }, [rawGraph.nodes, rawGraph.edges, layoutDirection]);

  const visibleNodeIds = useMemo(
    () => new Set(layoutedGraph.nodes.map((n) => n.id)),
    [layoutedGraph.nodes]
  );

  const effectiveSelectedId =
    selectedNodeId && visibleNodeIds.has(selectedNodeId) ? selectedNodeId : null;

  // Compute direct dependencies, direct dependents, and connected edges for highlighting
  const highlightContext = useMemo(() => {
    const outgoingTargets = new Set();
    const incomingSources = new Set();
    const connectedEdgeIds = new Set();

    if (effectiveSelectedId) {
      for (const edge of layoutedGraph.edges) {
        if (edge.source === effectiveSelectedId) {
          outgoingTargets.add(edge.target);
          connectedEdgeIds.add(edge.id);
        }
        if (edge.target === effectiveSelectedId) {
          incomingSources.add(edge.source);
          connectedEdgeIds.add(edge.id);
        }
      }
    }

    return { outgoingTargets, incomingSources, connectedEdgeIds };
  }, [effectiveSelectedId, layoutedGraph.edges]);

  const styledNodes = useMemo(() => {
    const hasSelection = Boolean(effectiveSelectedId);

    return layoutedGraph.nodes.map((node) => {
      let highlightRole = null;
      let isDimmed = false;

      if (hasSelection) {
        if (node.id === effectiveSelectedId) {
          highlightRole = "selected";
        } else if (highlightContext.outgoingTargets.has(node.id)) {
          highlightRole = "dependency";
        } else if (highlightContext.incomingSources.has(node.id)) {
          highlightRole = "dependent";
        } else {
          isDimmed = true;
        }
      }

      const cycleHighlighted =
        highlightCycles &&
        rawGraph.circularNodeIds.has(node.id) &&
        (!hasSelection || !isDimmed);

      return {
        ...node,
        data: {
          ...node.data,
          highlightRole,
          isDimmed,
          cycleHighlighted,
        },
      };
    });
  }, [
    layoutedGraph.nodes,
    effectiveSelectedId,
    highlightContext,
    highlightCycles,
    rawGraph.circularNodeIds,
  ]);

  const styledEdges = useMemo(() => {
    const hasSelection = Boolean(effectiveSelectedId);

    return layoutedGraph.edges.map((edge) => {
      const isConnected = highlightContext.connectedEdgeIds.has(edge.id);
      const isOutgoing = edge.source === effectiveSelectedId;
      const isIncoming = edge.target === effectiveSelectedId;
      const isCircularEdge = highlightCycles && Boolean(edge.data?.isCircular);
      const isExternalEdge = Boolean(edge.data?.isExternal);

      let stroke = isExternalEdge ? "#38bdf8a6" : "#9d7dffb0";
      let strokeWidth = 1.9;
      let opacity = 0.86;
      let animated = false;

      if (isCircularEdge) {
        stroke = "#fbbf24";
        strokeWidth = 2.4;
        opacity = 0.96;
        animated = true;
      }

      if (hasSelection) {
        if (isConnected) {
          stroke = isCircularEdge
            ? "#fbbf24"
            : isOutgoing
              ? "#60caff"
              : isIncoming
                ? "#c084fc"
                : "#9d7dff";
          strokeWidth = 2.8;
          opacity = 1;
          animated = true;
        } else {
          opacity = 0.24;
          animated = false;
        }
      }

      return {
        ...edge,
        animated,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: stroke,
          width: 16,
          height: 16,
        },
        style: {
          stroke,
          strokeWidth,
          opacity,
          strokeDasharray: isExternalEdge ? "5 4" : undefined,
          transition: "opacity 0.2s, stroke 0.2s, stroke-width 0.2s",
        },
      };
    });
  }, [
    layoutedGraph.edges,
    effectiveSelectedId,
    highlightContext.connectedEdgeIds,
    highlightCycles,
  ]);

  const [nodes, setNodes, onNodesChange] = useNodesState(styledNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(styledEdges);

  useEffect(() => {
    setNodes((prevNodes) => {
      const prevPosMap = new Map(prevNodes.map((n) => [n.id, n.position]));
      return styledNodes.map((node) => {
        const keepDraggedPos = prevPosMap.has(node.id)
          ? prevPosMap.get(node.id)
          : null;
        return keepDraggedPos && prevNodes.length === styledNodes.length
          ? { ...node, position: keepDraggedPos }
          : node;
      });
    });
  }, [styledNodes, setNodes]);

  // Reset positions cleanly whenever layout inputs change
  useEffect(() => {
    setNodes(styledNodes);
    const timer = setTimeout(() => {
      fitView({ padding: 0.14, minZoom: 0.45, maxZoom: 1.15, duration: 280 });
    }, 30);
    return () => clearTimeout(timer);
    // Intentionally re-run layout positioning only when topology/direction changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutedGraph, layoutDirection, fitView]);

  useEffect(() => {
    setEdges(styledEdges);
  }, [styledEdges, setEdges]);

  const selectedGraphNode = useMemo(
    () => nodes.find((n) => n.id === effectiveSelectedId) || null,
    [nodes, effectiveSelectedId]
  );

  const centerNodeById = useCallback(
    (nodeId) => {
      const target = nodes.find((n) => n.id === nodeId);
      if (!target) return;
      const cx = target.position.x + (target.width || 264) / 2;
      const cy = target.position.y + (target.height || 96) / 2;
      setCenter(cx, cy, {
        zoom: Math.max(getZoom(), 1.0),
        duration: 350,
      });
    },
    [nodes, setCenter, getZoom]
  );

  const handleSelectAndCenter = useCallback(
    (nodeId) => {
      setSelectedNodeId(nodeId);
      centerNodeById(nodeId);
    },
    [centerNodeById, setSelectedNodeId]
  );

  const handleResetLayout = useCallback(() => {
    setNodes(styledNodes);
    setTimeout(() => {
      fitView({ padding: 0.14, minZoom: 0.45, maxZoom: 1.15, duration: 300 });
    }, 30);
  }, [fitView, setNodes, styledNodes]);

  const handleClearSelection = useCallback(() => {
    setSelectedNodeId(null);
  }, [setSelectedNodeId]);

  const hasCycles = (dependencyResult?.circularDependencies || []).length > 0;

  if (!dependencyResult || (dependencyResult.nodes || []).length === 0) {
    return (
      <section
        className="arch-section"
        aria-label="Interactive Architecture Graph"
      >
        <div className="arch-empty-card">
          <Network size={26} />
          <h3>No dependency graph data available</h3>
          <p>
            Analyze a repository with JS, JSX, TS, or TSX source files to generate an interactive
            architecture graph.
          </p>
        </div>
      </section>
    );
  }

  const WrapperTag = embedded ? "div" : "section";

  return (
    <WrapperTag
      className={`${embedded ? "arch-embedded" : "arch-section"} ${isExpanded ? "is-expanded" : ""}`}
      aria-label={embedded ? undefined : "Interactive Architecture Graph"}
    >
      <div className="arch-header-card">
        <div className="arch-header-top">
          {!embedded && (
            <div className="arch-title-wrap">
              <div className="dependency-icon-box">
                <Network size={20} />
              </div>
              <div>
                <span className="eyebrow">MILESTONE 4 · INTERACTIVE ARCHITECTURE GRAPH</span>
                <h2>Dependency Graph Visualization</h2>
              </div>
            </div>
          )}

          <div className="arch-header-actions">
            <div className="arch-layout-toggle" role="group" aria-label="Layout direction">
              <button
                type="button"
                className={layoutDirection === "TB" ? "is-active" : ""}
                onClick={() => setLayoutDirection("TB")}
              >
                Top → Bottom
              </button>
              <button
                type="button"
                className={layoutDirection === "LR" ? "is-active" : ""}
                onClick={() => setLayoutDirection("LR")}
              >
                Left → Right
              </button>
            </div>

            <button
              type="button"
              className={`arch-toggle-btn ${showExternalPackages ? "is-active" : ""}`}
              onClick={() => setShowExternalPackages((prev) => !prev)}
            >
              <Package size={14} />
              External packages
            </button>

            {hasCycles && (
              <button
                type="button"
                className={`arch-toggle-btn is-cycle-btn ${highlightCycles ? "is-active" : ""}`}
                onClick={() => setHighlightCycles((prev) => !prev)}
              >
                <AlertTriangle size={14} />
                Highlight cycles
              </button>
            )}

            <label className="max-files-control">
              <span>Limit</span>
              <select
                value={nodeLimit}
                onChange={(e) => setNodeLimit(Number(e.target.value))}
                aria-label="Maximum graph nodes"
              >
                {NODE_LIMIT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <div className="arch-filter-bar">
          <div className="explorer-search arch-search-box">
            <Search size={15} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search nodes by file name or path..."
              aria-label="Search architecture graph files"
            />
            {searchQuery && (
              <button
                type="button"
                className="explorer-search-clear"
                onClick={() => setSearchQuery("")}
                aria-label="Clear graph search"
              >
                <X size={14} />
              </button>
            )}
          </div>

          <div className="dep-filter-pills" role="group" aria-label="Filter graph nodes">
            {rawGraph.availableFilters.map((filter) => (
              <button
                key={filter.id}
                type="button"
                className={`dep-filter-pill ${safeActiveFilter === filter.id ? "is-active" : ""}`}
                onClick={() => setActiveFilter(filter.id)}
              >
                {filter.label} ({filter.count})
              </button>
            ))}
          </div>
        </div>

        {rawGraph.isLimited && (
          <div className="arch-limit-warning" role="status">
            <AlertTriangle size={16} />
            <span>
              Showing <strong>{rawGraph.displayedInternalCount}</strong> of{" "}
              <strong>{rawGraph.matchingInternalCount}</strong> matching files (ranked by
              connectivity) to keep the graph readable.
            </span>
            <button
              type="button"
              className="explorer-action-btn"
              onClick={() => setNodeLimit(getNextHigherLimit(nodeLimit))}
            >
              {getNextHigherLimit(nodeLimit) === 0
                ? "Show all nodes"
                : `Increase to ${getNextHigherLimit(nodeLimit)}`}
            </button>
          </div>
        )}
      </div>

      <div className="arch-workspace">
        <div className="arch-canvas-panel">
          <div className="arch-floating-controls" role="toolbar" aria-label="Graph controls">
            <button
              type="button"
              onClick={() => zoomIn({ duration: 200 })}
              title="Zoom in"
              aria-label="Zoom in"
            >
              <Plus size={15} />
            </button>
            <button
              type="button"
              onClick={() => zoomOut({ duration: 200 })}
              title="Zoom out"
              aria-label="Zoom out"
            >
              <Minus size={15} />
            </button>
            <button
              type="button"
              onClick={() =>
                fitView({ padding: 0.14, minZoom: 0.35, maxZoom: 1.2, duration: 300 })
              }
              title="Fit view"
              aria-label="Fit view"
            >
              <Scan size={15} />
            </button>
            <button
              type="button"
              onClick={handleResetLayout}
              title="Reset layout"
              aria-label="Reset layout"
            >
              <RotateCcw size={15} />
            </button>
            <button
              type="button"
              disabled={!effectiveSelectedId}
              onClick={() => effectiveSelectedId && centerNodeById(effectiveSelectedId)}
              title="Center selected node"
              aria-label="Center selected node"
            >
              <Crosshair size={15} />
            </button>
            <button
              type="button"
              className={showMinimap ? "is-active" : ""}
              onClick={() => setShowMinimap((prev) => !prev)}
              title="Toggle minimap"
              aria-label="Toggle minimap"
            >
              <MapIcon size={15} />
            </button>
            <button
              type="button"
              className={showGrid ? "is-active" : ""}
              onClick={() => setShowGrid((prev) => !prev)}
              title="Toggle grid background"
              aria-label="Toggle grid background"
            >
              <Grid size={15} />
            </button>
            <button
              type="button"
              className={isExpanded ? "is-active" : ""}
              onClick={() => setIsExpanded((prev) => !prev)}
              title={isExpanded ? "Collapse graph height" : "Expand graph area"}
              aria-label={isExpanded ? "Collapse graph height" : "Expand graph area"}
            >
              {isExpanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </button>
          </div>

          <div className="arch-legend-bar">
            <span>
              <i className="legend-dot dot-selected" /> Selected
            </span>
            <span>
              <i className="legend-dot dot-dep" /> Direct dependency
            </span>
            <span>
              <i className="legend-dot dot-dependent" /> Dependent
            </span>
            {hasCycles && (
              <span>
                <i className="legend-dot dot-cycle" /> Circular
              </span>
            )}
            {showExternalPackages && (
              <span>
                <i className="legend-dot dot-external" /> External pkg
              </span>
            )}
            {effectiveSelectedId && (
              <button
                type="button"
                className="arch-clear-sel-btn"
                onClick={handleClearSelection}
              >
                Clear selection
              </button>
            )}
          </div>

          {nodes.length === 0 ? (
            <div className="arch-no-matches">
              <p>No graph nodes matched your current search or filter.</p>
              <button
                type="button"
                className="explorer-action-btn"
                onClick={() => {
                  setSearchQuery("");
                  setActiveFilter("all");
                }}
              >
                Reset filters
              </button>
            </div>
          ) : (
            <div className="arch-flow-wrap">
              <ReactFlow
                nodes={nodes}
                edges={edges}
                nodeTypes={NODE_TYPES}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onNodeClick={(_, node) => setSelectedNodeId(node.id)}
                onPaneClick={handleClearSelection}
                fitView
                fitViewOptions={{ padding: 0.14, minZoom: 0.45, maxZoom: 1.15 }}
                minZoom={0.35}
                maxZoom={2.2}
                proOptions={{ hideAttribution: true }}
              >
                {showGrid && (
                  <Background color="#262840" gap={24} size={1.2} />
                )}
                {showMinimap && (
                  <MiniMap
                    pannable
                    zoomable
                    nodeColor={(node) =>
                      node.type === "externalPackageNode"
                        ? "#38bdf8"
                        : node.id === effectiveSelectedId
                          ? "#c084fc"
                          : "#6366f1"
                    }
                    maskColor="rgba(8, 9, 16, 0.72)"
                    className="arch-minimap"
                  />
                )}
              </ReactFlow>
            </div>
          )}
        </div>

        <GraphNodeInspector
          selectedGraphNode={selectedGraphNode}
          visibleNodeIds={visibleNodeIds}
          onSelectNode={handleSelectAndCenter}
          onClearSelection={handleClearSelection}
          onCenterSelected={() =>
            effectiveSelectedId && centerNodeById(effectiveSelectedId)
          }
          onOpenFile={onOpenFile}
          onExplainWithAI={onExplainWithAI}
        />
      </div>
    </WrapperTag>
  );
}

export function ArchitectureGraph({
  dependencyResult,
  selectedNodeId,
  onSelectNodeId,
  embedded = false,
  onOpenFile,
  onExplainWithAI,
}) {
  return (
    <ReactFlowProvider>
      <ArchitectureGraphCanvas
        dependencyResult={dependencyResult}
        controlledSelectedNodeId={selectedNodeId}
        onControlledSelectNodeId={onSelectNodeId}
        embedded={embedded}
        onOpenFile={onOpenFile}
        onExplainWithAI={onExplainWithAI}
      />
    </ReactFlowProvider>
  );
}

export default ArchitectureGraph;
