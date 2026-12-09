import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import { AlertTriangle, Loader2, Sparkles } from "lucide-react";
import { UniverseNode } from "./UniverseNode";
import { UniverseConnections } from "./UniverseConnections";
import {
  UniverseHeaderControls,
  UniverseViewportToolbar,
} from "./UniverseControls";
import { GraphNodeInspector } from "./GraphNodeInspector";
import { buildUniverseData } from "../utils/universeLayout";

function checkWebGLSupport() {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return true;
  }
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext("webgl2") ||
          canvas.getContext("webgl") ||
          canvas.getContext("experimental-webgl"))
    );
  } catch {
    return false;
  }
}

function AmbientParticles({ radius = 40, isActive }) {
  const pointsRef = useRef(null);
  const particleCount = 180;

  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(particleCount * 3);
    const colors = new Float32Array(particleCount * 3);

    const cPurple = new THREE.Color("#a78bfa");
    const cBlue = new THREE.Color("#38bdf8");

    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < particleCount; i += 1) {
      const y = 1 - (i / (particleCount - 1)) * 2;
      const rAtY = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = golden * i * 3.7;
      const dist = radius * (1.1 + ((i * 37) % 100) / 85);

      positions[i * 3] = Math.cos(theta) * rAtY * dist;
      positions[i * 3 + 1] = y * dist * 0.78;
      positions[i * 3 + 2] = Math.sin(theta) * rAtY * dist;

      const c = i % 2 === 0 ? cPurple : cBlue;
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    return geo;
  }, [radius]);

  const material = useMemo(
    () =>
      new THREE.PointsMaterial({
        size: 0.28,
        vertexColors: true,
        transparent: true,
        opacity: 0.55,
        sizeAttenuation: true,
      }),
    []
  );

  useEffect(() => {
    return () => {
      geometry.dispose();
      material.dispose();
    };
  }, [geometry, material]);

  useFrame((_, delta) => {
    if (!isActive || !pointsRef.current) return;
    pointsRef.current.rotation.y += delta * 0.015;
  });

  return <points ref={pointsRef} geometry={geometry} material={material} />;
}

function UniverseCameraController({
  controlsRef,
  cameraCommand,
  boundingRadius,
}) {
  const { camera } = useThree();
  const transitionRef = useRef(null);

  useEffect(() => {
    if (!cameraCommand) return;

    if (cameraCommand.type === "reset") {
      const dist = Math.max(24, boundingRadius * 1.85);
      transitionRef.current = {
        camPos: new THREE.Vector3(dist * 0.62, dist * 0.42, dist * 0.85),
        target: new THREE.Vector3(0, 0, 0),
      };
    } else if (cameraCommand.type === "focus" && cameraCommand.position) {
      const [nx, ny, nz] = cameraCommand.position;
      const targetVec = new THREE.Vector3(nx, ny, nz);
      const currentDir = camera.position
        .clone()
        .sub(controlsRef.current?.target || new THREE.Vector3())
        .normalize();
      if (currentDir.lengthSq() < 0.01) {
        currentDir.set(0.5, 0.35, 0.8).normalize();
      }
      const focusDist = Math.max(8.5, (cameraCommand.radius || 1) * 8.5);
      transitionRef.current = {
        camPos: targetVec.clone().add(currentDir.multiplyScalar(focusDist)),
        target: targetVec,
      };
    } else if (cameraCommand.type === "zoom" && controlsRef.current) {
      const target = controlsRef.current.target.clone();
      const offset = camera.position.clone().sub(target);
      const nextLength = Math.max(
        5,
        Math.min(boundingRadius * 4.2, offset.length() * cameraCommand.factor)
      );
      offset.setLength(nextLength);
      transitionRef.current = {
        camPos: target.clone().add(offset),
        target,
      };
    }
  }, [cameraCommand, camera, controlsRef, boundingRadius]);

  useFrame(() => {
    if (!transitionRef.current || !controlsRef.current) return;

    const { camPos, target } = transitionRef.current;
    camera.position.lerp(camPos, 0.14);
    controlsRef.current.target.lerp(target, 0.14);
    controlsRef.current.update();

    if (
      camera.position.distanceTo(camPos) < 0.12 &&
      controlsRef.current.target.distanceTo(target) < 0.12
    ) {
      camera.position.copy(camPos);
      controlsRef.current.target.copy(target);
      controlsRef.current.update();
      transitionRef.current = null;
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.07}
      enableRotate
      enableZoom
      enablePan
      minDistance={4}
      maxDistance={Math.max(80, boundingRadius * 4.5)}
      onStart={() => {
        transitionRef.current = null;
      }}
    />
  );
}

export function CodeUniverse3D({
  dependencyResult,
  selectedNodeId,
  onSelectNodeId,
  isActive = true,
  onSwitchTo2D,
  onOpenFile,
  onExplainWithAI,
}) {
  const [activeFilter, setActiveFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [nodeLimit, setNodeLimit] = useState(100);
  const [showExternalPackages, setShowExternalPackages] = useState(false);
  const [highlightCycles, setHighlightCycles] = useState(true);
  const [autoRotate, setAutoRotate] = useState(true);
  const [showAllLabels, setShowAllLabels] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [hoveredNodeId, setHoveredNodeId] = useState(null);
  const [isCanvasReady, setIsCanvasReady] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [isDocumentVisible, setIsDocumentVisible] = useState(() =>
    typeof document === "undefined" ? true : !document.hidden
  );
  const [cameraCommand, setCameraCommand] = useState(null);

  const controlsRef = useRef(null);
  const webGLSupported = useMemo(() => checkWebGLSupport(), []);

  useEffect(() => {
    const onVisibilityChange = () => {
      setIsDocumentVisible(!document.hidden);
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      document.body.style.cursor = "auto";
    };
  }, []);

  const universe = useMemo(
    () =>
      buildUniverseData(dependencyResult, {
        activeFilter,
        searchQuery,
        nodeLimit,
        showExternalPackages,
      }),
    [dependencyResult, activeFilter, searchQuery, nodeLimit, showExternalPackages]
  );

  const safeActiveFilter = useMemo(() => {
    if (
      activeFilter !== "all" &&
      !universe.availableFilters.some((f) => f.id === activeFilter)
    ) {
      return "all";
    }
    return activeFilter;
  }, [activeFilter, universe.availableFilters]);

  const visibleNodeIds = useMemo(
    () => new Set(universe.nodes.map((n) => n.id)),
    [universe.nodes]
  );

  const effectiveSelectedId =
    selectedNodeId && visibleNodeIds.has(selectedNodeId) ? selectedNodeId : null;

  const selectedUniverseNode = useMemo(
    () => universe.nodes.find((n) => n.id === effectiveSelectedId) || null,
    [universe.nodes, effectiveSelectedId]
  );

  const hoveredUniverseNode = useMemo(
    () => universe.nodes.find((n) => n.id === hoveredNodeId) || null,
    [universe.nodes, hoveredNodeId]
  );

  const highlightContext = useMemo(() => {
    const outgoingTargets = new Set();
    const incomingSources = new Set();

    if (effectiveSelectedId) {
      for (const edge of universe.edges) {
        if (edge.source === effectiveSelectedId) outgoingTargets.add(edge.target);
        if (edge.target === effectiveSelectedId) incomingSources.add(edge.source);
      }
    }

    return { outgoingTargets, incomingSources };
  }, [effectiveSelectedId, universe.edges]);

  const hubLabelSet = useMemo(() => {
    if (!showAllLabels) return new Set();
    return new Set(
      [...universe.nodes]
        .sort(
          (a, b) =>
            b.data.incomingCount +
            b.data.outgoingCount -
            (a.data.incomingCount + a.data.outgoingCount)
        )
        .slice(0, 16)
        .map((n) => n.id)
    );
  }, [showAllLabels, universe.nodes]);

  const focusNodeById = useCallback(
    (nodeId) => {
      const target = universe.nodes.find((n) => n.id === nodeId);
      if (!target) return;
      onSelectNodeId(nodeId);
      setCameraCommand({
        type: "focus",
        position: target.position,
        radius: target.radius,
        seq: Date.now(),
      });
    },
    [universe.nodes, onSelectNodeId]
  );

  const handleResetCamera = useCallback(() => {
    setCameraCommand({ type: "reset", seq: Date.now() });
  }, []);

  useEffect(() => {
    if (controlsRef.current) {
      controlsRef.current.autoRotate =
        autoRotate && isActive && isDocumentVisible && !effectiveSelectedId;
      controlsRef.current.autoRotateSpeed = 0.55;
    }
  }, [autoRotate, isActive, isDocumentVisible, effectiveSelectedId]);

  const hasCycles = (dependencyResult?.circularDependencies || []).length > 0;
  const animationsActive = isActive && isDocumentVisible && !contextLost;
  const initialDist = Math.max(24, universe.boundingRadius * 1.85);

  if (!dependencyResult || (dependencyResult.nodes || []).length === 0) {
    return (
      <div className="arch-empty-card">
        <Sparkles size={26} />
        <h3>No 3D Universe data available</h3>
        <p>
          Analyze a repository with JS, JSX, TS, or TSX source files to explore its 3D code
          constellation.
        </p>
      </div>
    );
  }

  return (
    <div className={`universe-wrapper ${isExpanded ? "is-expanded" : ""}`}>
      <UniverseHeaderControls
        searchQuery={searchQuery}
        onChangeSearch={setSearchQuery}
        availableFilters={universe.availableFilters}
        activeFilter={safeActiveFilter}
        onChangeFilter={setActiveFilter}
        nodeLimit={nodeLimit}
        onChangeNodeLimit={setNodeLimit}
        showExternalPackages={showExternalPackages}
        onToggleExternalPackages={() => setShowExternalPackages((prev) => !prev)}
        hasCycles={hasCycles}
        highlightCycles={highlightCycles}
        onToggleHighlightCycles={() => setHighlightCycles((prev) => !prev)}
        isLimited={universe.isLimited}
        displayedInternalCount={universe.displayedInternalCount}
        matchingInternalCount={universe.matchingInternalCount}
      />

      <div className="arch-workspace">
        <div className="arch-canvas-panel universe-canvas-panel">
          <UniverseViewportToolbar
            hasSelection={Boolean(effectiveSelectedId)}
            autoRotate={autoRotate}
            showAllLabels={showAllLabels}
            isExpanded={isExpanded}
            onZoomIn={() =>
              setCameraCommand({ type: "zoom", factor: 0.78, seq: Date.now() })
            }
            onZoomOut={() =>
              setCameraCommand({ type: "zoom", factor: 1.28, seq: Date.now() })
            }
            onResetCamera={handleResetCamera}
            onFocusSelected={() =>
              effectiveSelectedId && focusNodeById(effectiveSelectedId)
            }
            onToggleAutoRotate={() => setAutoRotate((prev) => !prev)}
            onToggleShowLabels={() => setShowAllLabels((prev) => !prev)}
            onToggleExpand={() => setIsExpanded((prev) => !prev)}
          />

          <div className="arch-legend-bar universe-legend-bar">
            <span>
              <i className="legend-dot dot-comp-3d" /> Component
            </span>
            <span>
              <i className="legend-dot dot-util-3d" /> Utility
            </span>
            <span>
              <i className="legend-dot dot-config-3d" /> Config
            </span>
            <span>
              <i className="legend-dot dot-style-3d" /> Style
            </span>
            {hasCycles && (
              <span>
                <i className="legend-dot dot-cycle" /> Circular
              </span>
            )}
            {showExternalPackages && (
              <span>
                <i className="legend-dot dot-ext-3d" /> External
              </span>
            )}
            {effectiveSelectedId && (
              <button
                type="button"
                className="arch-clear-sel-btn"
                onClick={() => onSelectNodeId(null)}
              >
                Clear selection
              </button>
            )}
          </div>

          {!webGLSupported || contextLost ? (
            <div className="universe-fallback-card" role="alert">
              <AlertTriangle size={26} />
              <h3>
                {contextLost
                  ? "3D WebGL context was interrupted"
                  : "WebGL is unavailable in this browser"}
              </h3>
              <p>
                {contextLost
                  ? "The GPU context was lost. You can switch back to the 2D Architecture view or reload the page."
                  : "Your browser or device does not currently allow a WebGL context for 3D rendering. The interactive 2D Architecture Graph remains fully available."}
              </p>
              {typeof onSwitchTo2D === "function" && (
                <button
                  type="button"
                  className="btn-primary"
                  onClick={onSwitchTo2D}
                >
                  Switch to 2D Architecture
                </button>
              )}
            </div>
          ) : universe.nodes.length === 0 ? (
            <div className="arch-no-matches">
              <p>No 3D nodes matched your current search or filter.</p>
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
            <div className="universe-canvas-host">
              {!isCanvasReady && (
                <div className="universe-loading-overlay" role="status">
                  <Loader2 size={20} className="spin-icon" />
                  <span>Initializing 3D Code Universe...</span>
                </div>
              )}

              <Canvas
                dpr={[1, 1.75]}
                frameloop={animationsActive ? "always" : "demand"}
                camera={{
                  position: [
                    initialDist * 0.62,
                    initialDist * 0.42,
                    initialDist * 0.85,
                  ],
                  fov: 48,
                  near: 0.2,
                  far: 1200,
                }}
                gl={{ antialias: true, powerPreference: "high-performance" }}
                onPointerMissed={() => onSelectNodeId(null)}
                onCreated={({ gl }) => {
                  setIsCanvasReady(true);
                  gl.domElement.addEventListener(
                    "webglcontextlost",
                    (event) => {
                      event.preventDefault();
                      setContextLost(true);
                    },
                    false
                  );
                }}
              >
                <color attach="background" args={["#06070f"]} />
                <fog attach="fog" args={["#06070f", 55, Math.max(150, universe.boundingRadius * 4)]} />

                <ambientLight intensity={0.55} />
                <pointLight position={[28, 30, 28]} intensity={1.45} color="#a78bfa" />
                <pointLight position={[-28, -18, -24]} intensity={1.15} color="#38bdf8" />
                <pointLight position={[0, -25, 22]} intensity={0.75} color="#22d3ee" />
                <directionalLight position={[0, 20, 12]} intensity={0.65} color="#f5f4ff" />

                <AmbientParticles
                  radius={universe.boundingRadius}
                  isActive={animationsActive}
                />

                <UniverseConnections
                  edges={universe.edges}
                  selectedNodeId={effectiveSelectedId}
                  highlightCycles={highlightCycles}
                  isActive={animationsActive}
                />

                {universe.nodes.map((node) => {
                  const isSelected = node.id === effectiveSelectedId;
                  const isHovered = node.id === hoveredNodeId;
                  const hasSelection = Boolean(effectiveSelectedId);

                  let highlightRole = null;
                  let isDimmed = false;

                  if (hasSelection && !isSelected) {
                    if (highlightContext.outgoingTargets.has(node.id)) {
                      highlightRole = "dependency";
                    } else if (highlightContext.incomingSources.has(node.id)) {
                      highlightRole = "dependent";
                    } else {
                      isDimmed = true;
                    }
                  }

                  return (
                    <UniverseNode
                      key={node.id}
                      node={node}
                      isSelected={isSelected}
                      isHovered={isHovered}
                      highlightRole={highlightRole}
                      isDimmed={isDimmed}
                      showLabel={hubLabelSet.has(node.id)}
                      inCycle={highlightCycles && universe.circularNodeIds.has(node.id)}
                      isActive={animationsActive}
                      onSelect={onSelectNodeId}
                      onFocus={focusNodeById}
                      onHoverChange={setHoveredNodeId}
                    />
                  );
                })}

                <UniverseCameraController
                  controlsRef={controlsRef}
                  cameraCommand={cameraCommand}
                  boundingRadius={universe.boundingRadius}
                />
              </Canvas>

              <div className="universe-hint-bar">
                <span>
                  {hoveredUniverseNode ? (
                    <>
                      <strong>{hoveredUniverseNode.data.fileName}</strong> ·{" "}
                      <code>{hoveredUniverseNode.data.filePath}</code>
                    </>
                  ) : (
                    "Drag to orbit · Scroll to zoom · Right-drag to pan · Double-click node to focus"
                  )}
                </span>
                <span>
                  {universe.nodes.length} nodes · {universe.edges.length} connections ·{" "}
                  {universe.clusters.length} clusters
                </span>
              </div>
            </div>
          )}
        </div>

        <GraphNodeInspector
          selectedGraphNode={selectedUniverseNode?.rawGraphNode || null}
          visibleNodeIds={visibleNodeIds}
          onSelectNode={focusNodeById}
          onClearSelection={() => onSelectNodeId(null)}
          onCenterSelected={() =>
            effectiveSelectedId && focusNodeById(effectiveSelectedId)
          }
          onOpenFile={onOpenFile}
          onExplainWithAI={onExplainWithAI}
        />
      </div>
    </div>
  );
}

export default CodeUniverse3D;
