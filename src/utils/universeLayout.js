import { buildArchitectureGraphData } from "./graphBuilder.js";

export const FILE_TYPE_COLORS = {
  component: { color: "#a855f7", emissive: "#7c3aed" },
  utility: { color: "#38bdf8", emissive: "#0284c7" },
  config: { color: "#34d399", emissive: "#059669" },
  style: { color: "#f472b6", emissive: "#db2777" },
  module: { color: "#6366f1", emissive: "#4338ca" },
  external: { color: "#2dd4bf", emissive: "#0d9488" },
};

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

function getClusterKey(filePath = "") {
  const parts = filePath.split("/").filter(Boolean);
  if (parts.length <= 1) return "root";
  if (parts.length === 2) return parts[0];
  return `${parts[0]}/${parts[1]}`;
}

function getFibonacciSpherePoint(index, total, radius) {
  if (total <= 1) return [0, 0, 0];
  const y = 1 - (index / (total - 1)) * 2;
  const rAtY = Math.sqrt(Math.max(0, 1 - y * y));
  const theta = GOLDEN_ANGLE * index;
  return [
    Math.cos(theta) * rAtY * radius,
    y * radius * 0.72,
    Math.sin(theta) * rAtY * radius,
  ];
}

function getNodeRadius(data) {
  if (data.kind === "external") {
    return Math.min(1.15, 0.52 + Math.log2(1 + (data.incomingCount || 0)) * 0.18);
  }
  const connectivity = (data.incomingCount || 0) * 1.4 + (data.outgoingCount || 0);
  const base = data.isImportant ? 0.72 : 0.52;
  return Math.min(1.5, base + Math.log2(1 + connectivity) * 0.24);
}

/**
 * Deterministically map repository dependency nodes and edges into a 3D clustered
 * constellation layout without random jitter or overlapping spheres.
 */
export function buildUniverseData(
  dependencyResult,
  {
    activeFilter = "all",
    searchQuery = "",
    nodeLimit = 60,
    showExternalPackages = false,
  } = {}
) {
  const graphData = buildArchitectureGraphData(dependencyResult, {
    activeFilter,
    searchQuery,
    nodeLimit,
    showExternalPackages,
  });

  const internalGraphNodes = graphData.nodes.filter(
    (n) => n.data?.kind !== "external"
  );
  const externalGraphNodes = graphData.nodes.filter(
    (n) => n.data?.kind === "external"
  );

  // Group internal nodes into directory-based clusters
  const clusterMap = new Map();
  for (const node of internalGraphNodes) {
    const clusterKey = getClusterKey(node.data.filePath);
    if (!clusterMap.has(clusterKey)) {
      clusterMap.set(clusterKey, []);
    }
    clusterMap.get(clusterKey).push(node);
  }

  const clusters = Array.from(clusterMap.entries())
    .map(([key, members]) => {
      const sortedMembers = [...members].sort((a, b) => {
        const scoreA = a.data.incomingCount * 2 + a.data.outgoingCount;
        const scoreB = b.data.incomingCount * 2 + b.data.outgoingCount;
        if (scoreB !== scoreA) return scoreB - scoreA;
        return a.id.localeCompare(b.id);
      });
      const totalScore = sortedMembers.reduce(
        (sum, m) => sum + m.data.incomingCount + m.data.outgoingCount + 1,
        0
      );
      return { key, members: sortedMembers, totalScore };
    })
    .sort((a, b) => b.totalScore - a.totalScore || a.key.localeCompare(b.key));

  const clusterCount = clusters.length;
  const clusterSpread = Math.max(11, Math.sqrt(Math.max(1, internalGraphNodes.length)) * 3.1);

  const positionedNodes = [];
  const positionById = new Map();
  const clusterSummaries = [];
  let maxExtent = 12;

  clusters.forEach((cluster, cIdx) => {
    let cx = 0;
    let cy = 0;
    let cz = 0;

    if (clusterCount > 1 && cIdx > 0) {
      const ratio = cIdx / Math.max(1, clusterCount - 1);
      const radialDist = clusterSpread * (0.45 + Math.sqrt(ratio) * 0.78);
      const angle = cIdx * GOLDEN_ANGLE * 2.1;
      const elevation = ((cIdx % 5) - 2) * 2.4;
      cx = Math.cos(angle) * radialDist;
      cy = elevation;
      cz = Math.sin(angle) * radialDist;
    }

    const memberCount = cluster.members.length;
    const localRadius = Math.max(2.6, Math.cbrt(memberCount) * 2.75);

    cluster.members.forEach((node, mIdx) => {
      // Most connected node in a multi-node cluster sits near cluster center
      let lx = 0;
      let ly = 0;
      let lz = 0;
      if (memberCount > 1 && mIdx > 0) {
        const shellFactor = 0.55 + (mIdx / memberCount) * 0.55;
        [lx, ly, lz] = getFibonacciSpherePoint(
          mIdx - 1,
          memberCount - 1,
          localRadius * shellFactor
        );
      }

      const pos = [cx + lx, cy + ly, cz + lz];
      const radius = getNodeRadius(node.data);
      const palette =
        FILE_TYPE_COLORS[node.data.fileType] || FILE_TYPE_COLORS.module;

      const uNode = {
        id: node.id,
        kind: "file",
        position: pos,
        radius,
        color: palette.color,
        emissive: palette.emissive,
        clusterKey: cluster.key,
        data: node.data,
        rawGraphNode: node,
      };

      positionedNodes.push(uNode);
      positionById.set(node.id, uNode);
      maxExtent = Math.max(
        maxExtent,
        Math.hypot(pos[0], pos[1], pos[2]) + radius
      );
    });

    clusterSummaries.push({
      key: cluster.key,
      center: [cx, cy, cz],
      count: memberCount,
    });
  });

  // Deterministic pairwise minimum-distance separation pass to avoid node overlap
  const nodeCount = positionedNodes.length;
  for (let iter = 0; iter < 18; iter += 1) {
    for (let i = 0; i < nodeCount; i += 1) {
      const a = positionedNodes[i];
      for (let j = i + 1; j < nodeCount; j += 1) {
        const b = positionedNodes[j];
        const dx = b.position[0] - a.position[0];
        const dy = b.position[1] - a.position[1];
        const dz = b.position[2] - a.position[2];
        const distSq = dx * dx + dy * dy + dz * dz;
        const minDist = a.radius + b.radius + 1.55;

        if (distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq) || 0.001;
          const push = ((minDist - dist) * 0.5) / dist;
          const px = (dx === 0 && dy === 0 && dz === 0 ? 1 : dx) * push;
          const py = dy * push;
          const pz = dz * push;

          a.position[0] -= px;
          a.position[1] -= py;
          a.position[2] -= pz;
          b.position[0] += px;
          b.position[1] += py;
          b.position[2] += pz;
        }
      }
    }
  }

  // Recompute extent after relaxation before placing optional external packages
  for (const node of positionedNodes) {
    maxExtent = Math.max(
      maxExtent,
      Math.hypot(node.position[0], node.position[1], node.position[2]) + node.radius
    );
  }

  // Position external package nodes on an outer orbital halo toward their importers' centroid
  if (externalGraphNodes.length > 0) {
    const haloRadius = maxExtent + 7.5;
    externalGraphNodes.forEach((extNode, idx) => {
      const importers = extNode.data?.importers || [];
      let sx = 0;
      let sy = 0;
      let sz = 0;
      let count = 0;

      for (const impId of importers) {
        const impNode = positionById.get(impId);
        if (impNode) {
          sx += impNode.position[0];
          sy += impNode.position[1];
          sz += impNode.position[2];
          count += 1;
        }
      }

      let pos;
      if (count > 0 && Math.hypot(sx, sy, sz) > 0.1) {
        const len = Math.hypot(sx, sy, sz);
        const angleJitter = ((idx % 7) - 3) * 0.14;
        const cosA = Math.cos(angleJitter);
        const sinA = Math.sin(angleJitter);
        const nx = (sx / len) * cosA - (sz / len) * sinA;
        const nz = (sx / len) * sinA + (sz / len) * cosA;
        const ny = (sy / len) * 0.65;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        pos = [
          (nx / nLen) * haloRadius,
          (ny / nLen) * haloRadius,
          (nz / nLen) * haloRadius,
        ];
      } else {
        pos = getFibonacciSpherePoint(idx, externalGraphNodes.length, haloRadius);
      }

      const radius = getNodeRadius(extNode.data);
      const uNode = {
        id: extNode.id,
        kind: "external",
        position: pos,
        radius,
        color: FILE_TYPE_COLORS.external.color,
        emissive: FILE_TYPE_COLORS.external.emissive,
        clusterKey: "external",
        data: extNode.data,
        rawGraphNode: extNode,
      };
      positionedNodes.push(uNode);
      positionById.set(extNode.id, uNode);
      maxExtent = Math.max(maxExtent, haloRadius + radius);
    });
  }

  const universeEdges = graphData.edges
    .map((edge) => {
      const sourceNode = positionById.get(edge.source);
      const targetNode = positionById.get(edge.target);
      if (!sourceNode || !targetNode) return null;

      return {
        id: edge.id,
        source: edge.source,
        target: edge.target,
        start: sourceNode.position,
        end: targetNode.position,
        isCircular: Boolean(edge.data?.isCircular),
        isExternal: Boolean(edge.data?.isExternal),
        dependencyType: edge.data?.dependencyType || "import",
      };
    })
    .filter(Boolean);

  return {
    nodes: positionedNodes,
    edges: universeEdges,
    clusters: clusterSummaries,
    availableFilters: graphData.availableFilters,
    totalInternalNodes: graphData.totalInternalNodes,
    matchingInternalCount: graphData.matchingInternalCount,
    displayedInternalCount: graphData.displayedInternalCount,
    isLimited: graphData.isLimited,
    circularNodeIds: graphData.circularNodeIds,
    circularEdgeKeys: graphData.circularEdgeKeys,
    boundingRadius: Math.max(14, maxExtent),
  };
}
