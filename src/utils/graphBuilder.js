const COMPONENT_DIR_REGEX = /(?:^|\/)(?:components|pages|views|screens|layouts|ui|features|widgets)\//i;
const UTILITY_DIR_REGEX = /(?:^|\/)(?:utils|util|helpers|lib|hooks|services|api|store|stores|context|contexts|state|shared|core)\//i;
const CONFIG_FILE_REGEX = /(?:^|\/)(?:vite|vitest|jest|babel|eslint|prettier|tailwind|postcss|webpack|rollup|tsup|next|nuxt|svelte|astro)\.config\.|(?:^|\/)(?:tsconfig|jsconfig|package|oxlintrc|\.eslintrc|\.prettierrc).*\.json$|(?:^|\/)\.[a-z0-9_-]+rc(?:\.[a-z]+)?$/i;

const TS_EXTENSIONS = new Set(["ts", "tsx", "mts", "cts"]);
const JS_EXTENSIONS = new Set(["js", "jsx", "mjs", "cjs"]);

/**
 * Classify a repository file node into an architectural category supported by its path and extension.
 */
export function classifyFileNode(node) {
  const path = node.path || "";
  const name = (node.name || "").toLowerCase();
  const ext = (node.extension || "").toLowerCase();

  if (CONFIG_FILE_REGEX.test(path) || ext === "json") {
    return "config";
  }

  if (ext === "css" || ext === "scss" || ext === "sass" || ext === "less") {
    return "style";
  }

  if (
    ext === "jsx" ||
    ext === "tsx" ||
    COMPONENT_DIR_REGEX.test(path) ||
    name === "app.js" ||
    name === "app.ts"
  ) {
    return "component";
  }

  if (
    UTILITY_DIR_REGEX.test(path) ||
    name.startsWith("use") ||
    ext === "ts" ||
    ext === "js" ||
    ext === "mjs" ||
    ext === "cjs" ||
    ext === "mts" ||
    ext === "cts"
  ) {
    return "utility";
  }

  return "module";
}

export function getLanguageFamily(extension = "") {
  const ext = extension.toLowerCase();
  if (TS_EXTENSIONS.has(ext)) return "typescript";
  if (JS_EXTENSIONS.has(ext)) return "javascript";
  return "other";
}

/**
 * Determine which filter pills are actually supported by the repository's analyzed dependency nodes.
 */
export function getAvailableGraphFilters(nodes = []) {
  if (nodes.length === 0) return [];

  const counts = {
    all: nodes.length,
    component: 0,
    utility: 0,
    config: 0,
    typescript: 0,
    javascript: 0,
  };

  for (const node of nodes) {
    const fileType = classifyFileNode(node);
    const langFamily = getLanguageFamily(node.extension);

    if (fileType === "component") counts.component += 1;
    if (fileType === "utility") counts.utility += 1;
    if (fileType === "config") counts.config += 1;
    if (langFamily === "typescript") counts.typescript += 1;
    if (langFamily === "javascript") counts.javascript += 1;
  }

  const filters = [{ id: "all", label: "All files", count: counts.all }];

  if (counts.component > 0) {
    filters.push({ id: "component", label: "Components", count: counts.component });
  }
  if (counts.utility > 0) {
    filters.push({ id: "utility", label: "Utilities", count: counts.utility });
  }
  if (counts.config > 0) {
    filters.push({ id: "config", label: "Configuration files", count: counts.config });
  }
  if (counts.typescript > 0) {
    filters.push({ id: "typescript", label: "TypeScript", count: counts.typescript });
  }
  if (counts.javascript > 0) {
    filters.push({ id: "javascript", label: "JavaScript", count: counts.javascript });
  }

  return filters;
}

/**
 * Build verified circular node and edge sets strictly from circularDependencies chains.
 */
export function getCircularSets(circularDependencies = []) {
  const circularNodeIds = new Set();
  const circularEdgeKeys = new Set();

  for (const cycle of circularDependencies) {
    if (!Array.isArray(cycle) || cycle.length < 2) continue;
    for (let i = 0; i < cycle.length - 1; i += 1) {
      const source = cycle[i];
      const target = cycle[i + 1];
      circularNodeIds.add(source);
      circularNodeIds.add(target);
      circularEdgeKeys.add(`${source}->${target}`);
    }
  }

  return { circularNodeIds, circularEdgeKeys };
}

/**
 * Transform Milestone 3 dependency data into filtered React Flow graph nodes and edges,
 * respecting configurable node limits without silently discarding nodes.
 */
export function buildArchitectureGraphData(
  dependencyResult,
  {
    activeFilter = "all",
    searchQuery = "",
    nodeLimit = 60,
    showExternalPackages = false,
  } = {}
) {
  const rawNodes = dependencyResult?.nodes || [];
  const rawEdges = dependencyResult?.edges || [];
  const circularDependencies = dependencyResult?.circularDependencies || [];

  const { circularNodeIds, circularEdgeKeys } = getCircularSets(circularDependencies);

  const enrichedInternalNodes = rawNodes.map((node) => ({
    ...node,
    fileType: classifyFileNode(node),
    languageFamily: getLanguageFamily(node.extension),
    inCycle: circularNodeIds.has(node.id),
    isImportant:
      node.incomingCount >= 3 ||
      node.outgoingCount >= 4 ||
      /^(?:app|main|index)\.[cm]?[jt]sx?$/i.test(node.name || ""),
  }));

  const availableFilters = getAvailableGraphFilters(rawNodes);
  const query = searchQuery.trim().toLowerCase();

  const matchingInternalNodes = enrichedInternalNodes.filter((node) => {
    if (activeFilter === "component" && node.fileType !== "component") return false;
    if (activeFilter === "utility" && node.fileType !== "utility") return false;
    if (activeFilter === "config" && node.fileType !== "config") return false;
    if (activeFilter === "typescript" && node.languageFamily !== "typescript") return false;
    if (activeFilter === "javascript" && node.languageFamily !== "javascript") return false;

    if (query) {
      return (
        node.name.toLowerCase().includes(query) ||
        node.path.toLowerCase().includes(query)
      );
    }
    return true;
  });

  // Prioritize connected / hub nodes when applying nodeLimit so architecture remains coherent
  const rankedNodes = [...matchingInternalNodes].sort((a, b) => {
    const scoreA = a.incomingCount * 2 + a.outgoingCount + (a.analyzed ? 1 : 0);
    const scoreB = b.incomingCount * 2 + b.outgoingCount + (b.analyzed ? 1 : 0);
    if (scoreB !== scoreA) return scoreB - scoreA;
    return a.path.localeCompare(b.path);
  });

  const effectiveLimit =
    typeof nodeLimit === "number" && nodeLimit > 0 ? nodeLimit : rankedNodes.length;
  const limitedInternalNodes = rankedNodes.slice(0, effectiveLimit);
  const isLimited = matchingInternalNodes.length > limitedInternalNodes.length;

  const visibleInternalIds = new Set(limitedInternalNodes.map((n) => n.id));

  const internalEdges = rawEdges
    .filter(
      (edge) =>
        visibleInternalIds.has(edge.source) && visibleInternalIds.has(edge.target)
    )
    .map((edge) => {
      const isCircular = circularEdgeKeys.has(`${edge.source}->${edge.target}`);
      return {
        id: edge.id,
        source: edge.source,
        target: edge.target,
        type: "smoothstep",
        data: {
          sourceFile: edge.source,
          targetFile: edge.target,
          dependencyType: edge.type,
          importKind: edge.importKind,
          specifiers: edge.specifiers || [],
          isCircular,
          isExternal: false,
        },
      };
    });

  const graphNodes = limitedInternalNodes.map((node) => ({
    id: node.id,
    type: "fileNode",
    position: { x: 0, y: 0 },
    data: {
      kind: "file",
      filePath: node.path,
      fileName: node.name,
      extension: node.extension,
      outgoingCount: node.outgoingCount,
      incomingCount: node.incomingCount,
      fileType: node.fileType,
      languageFamily: node.languageFamily,
      analyzed: node.analyzed,
      isImportant: node.isImportant,
      inCycle: node.inCycle,
      rawNode: node,
    },
  }));

  const graphEdges = [...internalEdges];

  if (showExternalPackages) {
    const pkgUsageMap = new Map();

    for (const node of limitedInternalNodes) {
      for (const imp of node.imports || []) {
        if (imp.classification !== "external" || !imp.packageName) continue;

        if (!pkgUsageMap.has(imp.packageName)) {
          pkgUsageMap.set(imp.packageName, {
            packageName: imp.packageName,
            importers: new Set(),
            specifiers: new Set(),
          });
        }
        const entry = pkgUsageMap.get(imp.packageName);
        entry.importers.add(node.id);
        entry.specifiers.add(imp.rawSpecifier);
      }
    }

    for (const [packageName, pkgInfo] of pkgUsageMap.entries()) {
      const pkgNodeId = `pkg:${packageName}`;
      const importersList = Array.from(pkgInfo.importers).sort();

      graphNodes.push({
        id: pkgNodeId,
        type: "externalPackageNode",
        position: { x: 0, y: 0 },
        data: {
          kind: "external",
          filePath: packageName,
          fileName: packageName,
          extension: "npm",
          outgoingCount: 0,
          incomingCount: importersList.length,
          fileType: "external",
          importers: importersList,
          specifiers: Array.from(pkgInfo.specifiers),
        },
      });

      for (const sourceId of importersList) {
        graphEdges.push({
          id: `ext:${sourceId}->${pkgNodeId}`,
          source: sourceId,
          target: pkgNodeId,
          type: "smoothstep",
          data: {
            sourceFile: sourceId,
            targetFile: packageName,
            dependencyType: "external-package",
            importKind: "value",
            specifiers: [],
            isCircular: false,
            isExternal: true,
          },
        });
      }
    }
  }

  return {
    nodes: graphNodes,
    edges: graphEdges,
    availableFilters,
    totalInternalNodes: rawNodes.length,
    matchingInternalCount: matchingInternalNodes.length,
    displayedInternalCount: limitedInternalNodes.length,
    isLimited,
    circularEdgeKeys,
    circularNodeIds,
  };
}
