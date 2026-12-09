import dagre from "dagre";
import { Position } from "@xyflow/react";

export const FILE_NODE_WIDTH = 264;
export const FILE_NODE_HEIGHT = 96;
export const PACKAGE_NODE_WIDTH = 214;
export const PACKAGE_NODE_HEIGHT = 76;

function getNodeDimensions(node) {
  const isPackage = node.type === "externalPackageNode";
  return {
    width: isPackage ? PACKAGE_NODE_WIDTH : FILE_NODE_WIDTH,
    height: isPackage ? PACKAGE_NODE_HEIGHT : FILE_NODE_HEIGHT,
  };
}

function partitionConnectedComponents(nodes, edges) {
  const adjacency = new Map();
  const nodeById = new Map();

  for (const node of nodes) {
    nodeById.set(node.id, node);
    adjacency.set(node.id, []);
  }

  for (const edge of edges) {
    if (
      edge.source !== edge.target &&
      adjacency.has(edge.source) &&
      adjacency.has(edge.target)
    ) {
      adjacency.get(edge.source).push(edge.target);
      adjacency.get(edge.target).push(edge.source);
    }
  }

  const visited = new Set();
  const components = [];

  for (const node of nodes) {
    if (visited.has(node.id)) continue;

    const queue = [node.id];
    visited.add(node.id);
    const compNodes = [];
    const compNodeSet = new Set();

    while (queue.length > 0) {
      const currentId = queue.shift();
      compNodes.push(nodeById.get(currentId));
      compNodeSet.add(currentId);

      for (const neighborId of adjacency.get(currentId) || []) {
        if (!visited.has(neighborId)) {
          visited.add(neighborId);
          queue.push(neighborId);
        }
      }
    }

    const compEdges = edges.filter(
      (edge) =>
        edge.source !== edge.target &&
        compNodeSet.has(edge.source) &&
        compNodeSet.has(edge.target)
    );

    components.push({
      nodes: compNodes,
      edges: compEdges,
    });
  }

  // Place primary connected clusters first and standalone nodes afterward
  components.sort((a, b) => {
    if (b.nodes.length !== a.nodes.length) {
      return b.nodes.length - a.nodes.length;
    }
    if (b.edges.length !== a.edges.length) {
      return b.edges.length - a.edges.length;
    }
    return a.nodes[0].id.localeCompare(b.nodes[0].id);
  });

  return components;
}

function layoutSingleComponent(component, isHorizontal) {
  const { nodes, edges } = component;

  if (nodes.length === 1) {
    const dims = getNodeDimensions(nodes[0]);
    return {
      width: dims.width,
      height: dims.height,
      positions: new Map([[nodes[0].id, { x: 0, y: 0, ...dims }]]),
    };
  }

  const dagreGraph = new dagre.graphlib.Graph();
  dagreGraph.setDefaultEdgeLabel(() => ({}));
  dagreGraph.setGraph({
    rankdir: isHorizontal ? "LR" : "TB",
    align: "UL",
    nodesep: isHorizontal ? 26 : 30,
    ranksep: isHorizontal ? 86 : 64,
    marginx: 0,
    marginy: 0,
  });

  const safeKeyById = new Map();
  const dimsById = new Map();

  nodes.forEach((node, index) => {
    const dims = getNodeDimensions(node);
    const safeKey = `n_${index}`;
    safeKeyById.set(node.id, safeKey);
    dimsById.set(node.id, dims);
    dagreGraph.setNode(safeKey, { width: dims.width, height: dims.height });
  });

  for (const edge of edges) {
    const safeSource = safeKeyById.get(edge.source);
    const safeTarget = safeKeyById.get(edge.target);
    if (safeSource && safeTarget && safeSource !== safeTarget) {
      dagreGraph.setEdge(safeSource, safeTarget);
    }
  }

  let layoutSucceeded = true;
  try {
    dagre.layout(dagreGraph);
  } catch {
    layoutSucceeded = false;
  }

  const rawPositions = new Map();
  const fallbackCols = Math.max(1, Math.ceil(Math.sqrt(nodes.length)));

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  nodes.forEach((node, index) => {
    const safeKey = safeKeyById.get(node.id);
    const pos = layoutSucceeded && safeKey ? dagreGraph.node(safeKey) : null;
    const dims = dimsById.get(node.id);

    const x =
      pos && Number.isFinite(pos.x)
        ? pos.x - dims.width / 2
        : (index % fallbackCols) * (dims.width + 28);
    const y =
      pos && Number.isFinite(pos.y)
        ? pos.y - dims.height / 2
        : Math.floor(index / fallbackCols) * (dims.height + 36);

    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + dims.width);
    maxY = Math.max(maxY, y + dims.height);

    rawPositions.set(node.id, { x, y, ...dims });
  });

  // Normalize component bounding box to (0, 0)
  const normalized = new Map();
  for (const [id, rect] of rawPositions.entries()) {
    normalized.set(id, {
      x: rect.x - minX,
      y: rect.y - minY,
      width: rect.width,
      height: rect.height,
    });
  }

  return {
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
    positions: normalized,
  };
}

/**
 * Compute compact, non-overlapping hierarchical coordinates using Dagre per connected
 * component, packed into a balanced 2D grid so initial zoom stays crisp and readable.
 */
export function applyDagreLayout(nodes = [], edges = [], direction = "TB") {
  if (nodes.length === 0) {
    return [];
  }

  const isHorizontal = direction === "LR";
  const components = partitionConnectedComponents(nodes, edges);
  const laidOutComponents = components.map((comp) => ({
    comp,
    ...layoutSingleComponent(comp, isHorizontal),
  }));

  const gapX = 48;
  const gapY = 56;
  const totalArea = laidOutComponents.reduce(
    (sum, item) => sum + (item.width + gapX) * (item.height + gapY),
    0
  );

  // Target balanced ~1.45:1 aspect ratio so graphs fit comfortably without zooming to tiny scale
  const maxCompWidth = Math.max(...laidOutComponents.map((c) => c.width));
  const targetRowWidth = Math.max(
    maxCompWidth,
    Math.min(1850, Math.max(1050, Math.round(Math.sqrt(totalArea) * 1.42)))
  );

  const rows = [];
  let currentRow = { items: [], width: 0, height: 0 };

  for (let i = 0; i < laidOutComponents.length; i += 1) {
    const item = laidOutComponents[i];
    const prevWasCluster =
      i > 0 && laidOutComponents[i - 1].comp.nodes.length > 1;
    const isStandalone = item.comp.nodes.length === 1;

    // Start a fresh row when transitioning from connected clusters to standalone files
    const shouldBreakForStandalone =
      prevWasCluster && isStandalone && currentRow.items.length > 0;
    const nextWidth =
      currentRow.items.length === 0
        ? item.width
        : currentRow.width + gapX + item.width;

    if (
      currentRow.items.length > 0 &&
      (shouldBreakForStandalone || nextWidth > targetRowWidth)
    ) {
      rows.push(currentRow);
      currentRow = { items: [], width: 0, height: 0 };
    }

    currentRow.items.push(item);
    currentRow.width =
      currentRow.items.length === 1
        ? item.width
        : currentRow.width + gapX + item.width;
    currentRow.height = Math.max(currentRow.height, item.height);
  }

  if (currentRow.items.length > 0) {
    rows.push(currentRow);
  }

  const maxRowWidth = Math.max(...rows.map((r) => r.width));
  const finalPositions = new Map();
  let cursorY = 0;

  for (const row of rows) {
    let cursorX = Math.round((maxRowWidth - row.width) / 2);

    for (const item of row.items) {
      for (const [nodeId, rect] of item.positions.entries()) {
        finalPositions.set(nodeId, {
          x: Math.round(cursorX + rect.x),
          y: Math.round(cursorY + rect.y),
          width: rect.width,
          height: rect.height,
        });
      }
      cursorX += item.width + gapX;
    }

    cursorY += row.height + gapY;
  }

  return nodes.map((node) => {
    const rect = finalPositions.get(node.id) || {
      x: 0,
      y: 0,
      ...getNodeDimensions(node),
    };

    return {
      ...node,
      targetPosition: isHorizontal ? Position.Left : Position.Top,
      sourcePosition: isHorizontal ? Position.Right : Position.Bottom,
      position: {
        x: rect.x,
        y: rect.y,
      },
      width: rect.width,
      height: rect.height,
    };
  });
}
