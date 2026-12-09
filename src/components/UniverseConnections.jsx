import { memo, useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Line } from "@react-three/drei";
import * as THREE from "three";

const PULSE_SPHERE_GEO = new THREE.SphereGeometry(0.18, 10, 10);

function AnimatedEdgePulses({ edges, isActive }) {
  const instancedRef = useRef(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const pulseEdges = useMemo(() => edges.slice(0, 48), [edges]);

  const pulseMaterial = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#7dd3fc",
        transparent: true,
        opacity: 0.95,
      }),
    []
  );

  useEffect(() => {
    return () => {
      pulseMaterial.dispose();
    };
  }, [pulseMaterial]);

  useFrame(({ clock }) => {
    if (!isActive || !instancedRef.current || pulseEdges.length === 0) return;

    const time = clock.elapsedTime;
    for (let i = 0; i < pulseEdges.length; i += 1) {
      const edge = pulseEdges[i];
      const t = (time * 0.55 + i * 0.17) % 1;
      const x = edge.start[0] + (edge.end[0] - edge.start[0]) * t;
      const y = edge.start[1] + (edge.end[1] - edge.start[1]) * t;
      const z = edge.start[2] + (edge.end[2] - edge.start[2]) * t;

      dummy.position.set(x, y, z);
      dummy.scale.setScalar(edge.isCircular ? 1.25 : 1);
      dummy.updateMatrix();
      instancedRef.current.setMatrixAt(i, dummy.matrix);
    }

    instancedRef.current.instanceMatrix.needsUpdate = true;
  });

  if (pulseEdges.length === 0) return null;

  return (
    <instancedMesh
      ref={instancedRef}
      args={[PULSE_SPHERE_GEO, pulseMaterial, pulseEdges.length]}
    />
  );
}

export const UniverseConnections = memo(function UniverseConnections({
  edges,
  selectedNodeId,
  highlightCycles,
  isActive,
}) {
  const { baseEdges, highlightedEdges } = useMemo(() => {
    const base = [];
    const highlighted = [];
    const hasSelection = Boolean(selectedNodeId);

    for (const edge of edges) {
      const isConnected =
        hasSelection &&
        (edge.source === selectedNodeId || edge.target === selectedNodeId);
      const isCircular = highlightCycles && edge.isCircular;

      if (isConnected || isCircular) {
        highlighted.push({
          ...edge,
          isConnected,
          isOutgoing: hasSelection && edge.source === selectedNodeId,
        });
      } else {
        base.push(edge);
      }
    }

    return { baseEdges: base, highlightedEdges: highlighted };
  }, [edges, selectedNodeId, highlightCycles]);

  const baseGeometry = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    const count = baseEdges.length;
    const positions = new Float32Array(count * 6);
    const colors = new Float32Array(count * 6);

    const hasSelection = Boolean(selectedNodeId);
    const dimFactor = hasSelection ? 0.28 : 1;

    const srcInternal = new THREE.Color("#7c3aed");
    const dstInternal = new THREE.Color("#38bdf8");
    const srcExternal = new THREE.Color("#14b8a6");
    const dstExternal = new THREE.Color("#0ea5e9");

    for (let i = 0; i < count; i += 1) {
      const edge = baseEdges[i];
      const offset = i * 6;

      positions[offset] = edge.start[0];
      positions[offset + 1] = edge.start[1];
      positions[offset + 2] = edge.start[2];
      positions[offset + 3] = edge.end[0];
      positions[offset + 4] = edge.end[1];
      positions[offset + 5] = edge.end[2];

      const c1 = edge.isExternal ? srcExternal : srcInternal;
      const c2 = edge.isExternal ? dstExternal : dstInternal;

      colors[offset] = c1.r * dimFactor;
      colors[offset + 1] = c1.g * dimFactor;
      colors[offset + 2] = c1.b * dimFactor;
      colors[offset + 3] = c2.r * dimFactor;
      colors[offset + 4] = c2.g * dimFactor;
      colors[offset + 5] = c2.b * dimFactor;
    }

    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    return geo;
  }, [baseEdges, selectedNodeId]);

  const baseMaterial = useMemo(() => {
    return new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: selectedNodeId ? 0.2 : 0.45,
    });
  }, [selectedNodeId]);

  useEffect(() => {
    return () => {
      baseGeometry.dispose();
    };
  }, [baseGeometry]);

  useEffect(() => {
    return () => {
      baseMaterial.dispose();
    };
  }, [baseMaterial]);

  return (
    <group>
      {baseEdges.length > 0 && (
        <lineSegments geometry={baseGeometry} material={baseMaterial} />
      )}

      {highlightedEdges.map((edge) => {
        const color =
          highlightCycles && edge.isCircular
            ? "#fbbf24"
            : edge.isOutgoing
              ? "#60caff"
              : "#c084fc";

        return (
          <Line
            key={edge.id}
            points={[edge.start, edge.end]}
            color={color}
            lineWidth={edge.isConnected ? 2.4 : 1.9}
            transparent
            opacity={0.95}
            dashed={edge.isExternal}
            dashScale={2}
          />
        );
      })}

      <AnimatedEdgePulses edges={highlightedEdges} isActive={isActive} />
    </group>
  );
});
