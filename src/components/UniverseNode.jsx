import { memo, useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";

// Shared GPU geometries to avoid duplicate allocations across hundreds of nodes
const SHARED_SPHERE_GEO = new THREE.IcosahedronGeometry(1, 2);
const SHARED_OCTA_GEO = new THREE.OctahedronGeometry(1, 0);
const SHARED_RING_GEO = new THREE.RingGeometry(1.22, 1.38, 32);

export const UniverseNode = memo(function UniverseNode({
  node,
  isSelected,
  isHovered,
  highlightRole,
  isDimmed,
  showLabel,
  inCycle,
  isActive,
  onSelect,
  onFocus,
  onHoverChange,
}) {
  const meshRef = useRef(null);
  const ringRef = useRef(null);

  const material = useMemo(() => {
    return new THREE.MeshStandardMaterial({
      color: node.color,
      emissive: node.emissive,
      emissiveIntensity: 0.45,
      roughness: 0.28,
      metalness: 0.35,
      transparent: true,
      opacity: 0.96,
    });
  }, [node.color, node.emissive]);

  const ringMaterial = useMemo(() => {
    return new THREE.MeshBasicMaterial({
      color: "#c084fc",
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.8,
    });
  }, []);

  useEffect(() => {
    return () => {
      material.dispose();
      ringMaterial.dispose();
    };
  }, [material, ringMaterial]);

  useEffect(() => {
    let targetColor = node.color;
    let targetEmissive = node.emissive;
    let emissiveIntensity = node.data.isImportant ? 0.85 : 0.42;
    let opacity = 0.96;

    if (isSelected) {
      targetColor = "#e9d5ff";
      targetEmissive = "#c084fc";
      emissiveIntensity = 1.6;
    } else if (highlightRole === "dependency") {
      targetColor = "#7dd3fc";
      targetEmissive = "#38bdf8";
      emissiveIntensity = 1.2;
    } else if (highlightRole === "dependent") {
      targetColor = "#c4b5fd";
      targetEmissive = "#8b5cf6";
      emissiveIntensity = 1.2;
    } else if (inCycle) {
      targetColor = "#fde68a";
      targetEmissive = "#f59e0b";
      emissiveIntensity = 1.1;
    } else if (isDimmed) {
      emissiveIntensity = 0.14;
      opacity = 0.28;
    }

    if (isHovered && !isSelected) {
      emissiveIntensity += 0.45;
      opacity = Math.max(opacity, 0.95);
    }

    material.color.set(targetColor);
    material.emissive.set(targetEmissive);
    material.emissiveIntensity = emissiveIntensity;
    material.opacity = opacity;

    if (isSelected) {
      ringMaterial.color.set("#d8b4fe");
      ringMaterial.opacity = 0.9;
    } else if (inCycle) {
      ringMaterial.color.set("#fbbf24");
      ringMaterial.opacity = 0.72;
    } else {
      ringMaterial.color.set("#60caff");
      ringMaterial.opacity = 0.45;
    }
  }, [
    material,
    ringMaterial,
    node.color,
    node.emissive,
    node.data.isImportant,
    isSelected,
    isHovered,
    highlightRole,
    isDimmed,
    inCycle,
  ]);

  useFrame(({ clock }) => {
    if (!isActive || !meshRef.current) return;

    let targetScale = node.radius;
    if (isSelected) {
      const pulse = 1 + Math.sin(clock.elapsedTime * 3.2) * 0.08;
      targetScale = node.radius * 1.24 * pulse;
    } else if (isHovered) {
      targetScale = node.radius * 1.18;
    } else if (highlightRole === "dependency" || highlightRole === "dependent") {
      targetScale = node.radius * 1.1;
    } else if (isDimmed) {
      targetScale = node.radius * 0.88;
    }

    const current = meshRef.current.scale.x;
    const next = current + (targetScale - current) * 0.16;
    meshRef.current.scale.setScalar(next);

    if (node.kind === "external") {
      meshRef.current.rotation.y += 0.008;
    }

    if (ringRef.current) {
      ringRef.current.rotation.z += 0.012;
    }
  });

  const showHaloRing = isSelected || isHovered || node.data.isImportant || inCycle;
  const geometry = node.kind === "external" ? SHARED_OCTA_GEO : SHARED_SPHERE_GEO;

  return (
    <group position={node.position}>
      <mesh
        ref={meshRef}
        geometry={geometry}
        material={material}
        scale={node.radius}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(node.id);
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          onFocus(node.id);
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          document.body.style.cursor = "pointer";
          onHoverChange(node.id);
        }}
        onPointerOut={(e) => {
          e.stopPropagation();
          document.body.style.cursor = "auto";
          onHoverChange(null);
        }}
      />

      {showHaloRing && (
        <mesh
          ref={ringRef}
          geometry={SHARED_RING_GEO}
          material={ringMaterial}
          scale={node.radius}
          rotation={[Math.PI / 2.4, 0, 0]}
        />
      )}

      {(isHovered || isSelected || showLabel) && (
        <Html
          position={[0, node.radius + 0.85, 0]}
          center
          distanceFactor={26}
          style={{ pointerEvents: "none" }}
        >
          <div
            className={`universe-node-label ${isSelected ? "is-selected" : ""} ${
              isHovered ? "is-hovered" : ""
            }`}
          >
            <div className="universe-label-top">
              <span>{node.data.fileName}</span>
              {(isHovered || isSelected) && (
                <small>
                  ↓{node.data.incomingCount} · ↑{node.data.outgoingCount}
                </small>
              )}
            </div>
            {isHovered && node.data.filePath && (
              <div className="universe-label-path">{node.data.filePath}</div>
            )}
          </div>
        </Html>
      )}
    </group>
  );
});
