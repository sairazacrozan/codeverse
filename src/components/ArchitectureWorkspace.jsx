import { lazy, Suspense, useState } from "react";
import { Box, GitGraph, Loader2, Network } from "lucide-react";
import { ArchitectureGraph } from "./ArchitectureGraph";
import { ErrorBoundary } from "./ErrorBoundary";

const CodeUniverse3D = lazy(() => import("./CodeUniverse3D"));

export function ArchitectureWorkspace({ dependencyResult, onOpenFile }) {
  const [viewMode, setViewMode] = useState("2d");
  const [selectedNodeId, setSelectedNodeId] = useState(null);

  if (!dependencyResult || (dependencyResult.nodes || []).length === 0) {
    return null;
  }

  return (
    <section
      className="arch-section"
      aria-label="Architecture Visualization Workspace"
    >
      <div className="arch-mode-bar">
        <div className="arch-title-wrap">
          <div className="dependency-icon-box">
            <Network size={20} />
          </div>
          <div>
            <span className="eyebrow">
              {viewMode === "3d"
                ? "MILESTONE 5 · 3D CODE UNIVERSE"
                : "MILESTONE 4 · INTERACTIVE ARCHITECTURE GRAPH"}
            </span>
            <h2>
              {viewMode === "3d"
                ? "3D Code Universe"
                : "Dependency Graph Visualization"}
            </h2>
          </div>
        </div>

        <div
          className="arch-view-tabs"
          role="tablist"
          aria-label="Architecture visualization mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "2d"}
            className={`arch-view-tab ${viewMode === "2d" ? "is-active" : ""}`}
            onClick={() => setViewMode("2d")}
          >
            <GitGraph size={15} />
            2D Architecture
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "3d"}
            className={`arch-view-tab ${viewMode === "3d" ? "is-active" : ""}`}
            onClick={() => setViewMode("3d")}
          >
            <Box size={15} />
            3D Universe
          </button>
        </div>
      </div>

      {viewMode === "2d" ? (
        <ErrorBoundary title="2D Architecture Graph Error">
          <ArchitectureGraph
            dependencyResult={dependencyResult}
            selectedNodeId={selectedNodeId}
            onSelectNodeId={setSelectedNodeId}
            embedded
            onOpenFile={onOpenFile}
          />
        </ErrorBoundary>
      ) : (
        <ErrorBoundary
          title="3D Code Universe Error"
          onReset={() => setViewMode("2d")}
        >
          <Suspense
            fallback={
              <div className="loading-banner" role="status">
                <Loader2 size={18} className="spin-icon" />
                <span>Loading 3D Code Universe renderer...</span>
              </div>
            }
          >
            <CodeUniverse3D
              dependencyResult={dependencyResult}
              selectedNodeId={selectedNodeId}
              onSelectNodeId={setSelectedNodeId}
              isActive={viewMode === "3d"}
              onSwitchTo2D={() => setViewMode("2d")}
              onOpenFile={onOpenFile}
            />
          </Suspense>
        </ErrorBoundary>
      )}
    </section>
  );
}
