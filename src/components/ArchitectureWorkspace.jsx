import { lazy, Suspense, useState } from "react";
import { Bot, Box, GitGraph, Loader2, Network, Sparkles } from "lucide-react";
import { ArchitectureGraph } from "./ArchitectureGraph";
import { AIAssistant } from "./AIAssistant";
import { ErrorBoundary } from "./ErrorBoundary";

const CodeUniverse3D = lazy(() => import("./CodeUniverse3D"));

export function ArchitectureWorkspace({
  repo,
  treeItems,
  dependencyResult,
  viewMode,
  onChangeViewMode,
  onOpenFile,
  onExplainWithAI,
  aiFocusFilePath = null,
  onClearAiFocusFile,
  pendingPromptRequest,
  onClearPendingPrompt,
  onRunDependencyAnalysis,
}) {
  const [selectedNodeId, setSelectedNodeId] = useState(null);
  const hasGraph = Boolean(dependencyResult && (dependencyResult.nodes || []).length > 0);
  const activeTab = !hasGraph && viewMode !== "ai" ? "ai" : viewMode;

  return (
    <section
      id="architecture-workspace"
      className="arch-section"
      aria-label="Architecture and AI Workspace"
    >
      <div className="arch-mode-bar">
        <div className="arch-title-wrap">
          <div className="dependency-icon-box">
            {activeTab === "ai" ? <Bot size={20} /> : <Network size={20} />}
          </div>
          <div>
            <span className="eyebrow">
              {activeTab === "ai"
                ? "MILESTONE 7 · AI CODE ASSISTANT"
                : activeTab === "3d"
                  ? "MILESTONE 5 · 3D CODE UNIVERSE"
                  : "MILESTONE 4 · INTERACTIVE ARCHITECTURE GRAPH"}
            </span>
            <h2>
              {activeTab === "ai"
                ? "AI Code Assistant"
                : activeTab === "3d"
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
          {hasGraph && (
            <>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "2d"}
                className={`arch-view-tab ${activeTab === "2d" ? "is-active" : ""}`}
                onClick={() => onChangeViewMode("2d")}
              >
                <GitGraph size={15} />
                2D Architecture
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "3d"}
                className={`arch-view-tab ${activeTab === "3d" ? "is-active" : ""}`}
                onClick={() => onChangeViewMode("3d")}
              >
                <Box size={15} />
                3D Universe
              </button>
            </>
          )}
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "ai"}
            className={`arch-view-tab ${activeTab === "ai" ? "is-active" : ""}`}
            onClick={() => onChangeViewMode("ai")}
          >
            <Sparkles size={15} />
            AI Assistant
          </button>
        </div>
      </div>

      {activeTab === "2d" && hasGraph && (
        <ErrorBoundary title="2D Architecture Graph Error">
          <ArchitectureGraph
            dependencyResult={dependencyResult}
            selectedNodeId={selectedNodeId}
            onSelectNodeId={setSelectedNodeId}
            embedded
            onOpenFile={onOpenFile}
            onExplainWithAI={onExplainWithAI}
          />
        </ErrorBoundary>
      )}

      {activeTab === "3d" && hasGraph && (
        <ErrorBoundary
          title="3D Code Universe Error"
          onReset={() => onChangeViewMode("2d")}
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
              isActive={activeTab === "3d"}
              onSwitchTo2D={() => onChangeViewMode("2d")}
              onOpenFile={onOpenFile}
              onExplainWithAI={onExplainWithAI}
            />
          </Suspense>
        </ErrorBoundary>
      )}

      {activeTab === "ai" && (
        <ErrorBoundary title="AI Assistant Error">
          <AIAssistant
            repo={repo}
            treeItems={treeItems}
            dependencyResult={dependencyResult}
            selectedFilePath={selectedNodeId || aiFocusFilePath}
            onClearSelectedFile={() => {
              setSelectedNodeId(null);
              if (typeof onClearAiFocusFile === "function") {
                onClearAiFocusFile();
              }
            }}
            pendingPromptRequest={pendingPromptRequest}
            onClearPendingPrompt={onClearPendingPrompt}
            onOpenFile={onOpenFile}
            onRunDependencyAnalysis={onRunDependencyAnalysis}
          />
        </ErrorBoundary>
      )}
    </section>
  );
}
