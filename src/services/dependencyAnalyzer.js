import {
  DEFAULT_CONCURRENCY,
  DEFAULT_MAX_FILE_SIZE_BYTES,
  DEFAULT_MAX_FILES,
  DEFAULT_TIMEOUT_MS,
  fetchRepositorySources,
  selectSourceCandidates,
} from "./sourceFetcher.js";
import { parseSourceCode } from "../utils/sourceParser.js";
import { resolveImportSpecifier } from "../utils/importResolver.js";

function getBasename(path) {
  const idx = path.lastIndexOf("/");
  return idx === -1 ? path : path.slice(idx + 1);
}

function getExtension(path) {
  const idx = path.lastIndexOf(".");
  return idx === -1 ? "" : path.slice(idx + 1).toLowerCase();
}

/**
 * Detect circular dependency chains across resolved internal edges using bounded DFS.
 */
function detectCircularDependencies(nodes, edges, maxCycles = 25) {
  const adjacency = new Map();
  for (const node of nodes) {
    adjacency.set(node.id, []);
  }
  for (const edge of edges) {
    if (adjacency.has(edge.source)) {
      adjacency.get(edge.source).push(edge.target);
    }
  }

  const state = new Map(); // 0 = unvisited, 1 = visiting, 2 = visited
  const stack = [];
  const cycles = [];
  const seenCycleKeys = new Set();

  const dfs = (current) => {
    if (cycles.length >= maxCycles) return;
    state.set(current, 1);
    stack.push(current);

    const neighbors = adjacency.get(current) || [];
    for (const next of neighbors) {
      if (cycles.length >= maxCycles) break;
      const nextState = state.get(next) || 0;

      if (nextState === 1) {
        const cycleStartIdx = stack.indexOf(next);
        if (cycleStartIdx !== -1) {
          const cycleNodes = stack.slice(cycleStartIdx);
          const minNode = [...cycleNodes].sort()[0];
          const minIdx = cycleNodes.indexOf(minNode);
          const rotated = [
            ...cycleNodes.slice(minIdx),
            ...cycleNodes.slice(0, minIdx),
          ];
          const key = rotated.join("->");
          if (!seenCycleKeys.has(key)) {
            seenCycleKeys.add(key);
            cycles.push([...cycleNodes, next]);
          }
        }
      } else if (nextState === 0) {
        dfs(next);
      }
    }

    stack.pop();
    state.set(current, 2);
  };

  for (const node of nodes) {
    if (cycles.length >= maxCycles) break;
    if ((state.get(node.id) || 0) === 0) {
      dfs(node.id);
    }
  }

  return cycles;
}

/**
 * Build structured React-Flow-ready dependency nodes, edges, and metrics from
 * already-parsed source files and the full repository file set.
 */
export function buildDependencyGraph(parsedFiles, allRepoFilePaths, meta = {}) {
  const nodeMap = new Map();
  const edgeMap = new Map();
  const externalMap = new Map();
  const unresolvedImports = [];

  for (const file of parsedFiles) {
    nodeMap.set(file.path, {
      id: file.path,
      name: getBasename(file.path),
      path: file.path,
      type: "file",
      extension: file.extension || getExtension(file.path),
      analyzed: true,
      size: file.size ?? null,
      parseError: file.parseError || null,
      functions: file.functions || [],
      classes: file.classes || [],
      exportedFunctions: file.exportedFunctions || [],
      exportedClasses: file.exportedClasses || [],
      imports: [],
      incomingFrom: [],
      outgoingCount: 0,
      incomingCount: 0,
    });
  }

  let internalImportReferences = 0;
  let externalImportReferences = 0;

  for (const file of parsedFiles) {
    const sourceNode = nodeMap.get(file.path);

    for (const imp of file.imports || []) {
      const resolution = resolveImportSpecifier(
        file.path,
        imp.specifier,
        allRepoFilePaths
      );

      const importRecord = {
        rawSpecifier: imp.specifier,
        type: imp.type,
        importKind: imp.importKind,
        specifiers: imp.specifiers || [],
        line: imp.line,
        classification: resolution.classification,
        resolvedPath: resolution.resolvedPath,
        packageName: resolution.packageName,
      };

      sourceNode.imports.push(importRecord);

      if (resolution.classification === "internal" && resolution.resolvedPath) {
        internalImportReferences += 1;
        const targetPath = resolution.resolvedPath;

        if (!nodeMap.has(targetPath)) {
          nodeMap.set(targetPath, {
            id: targetPath,
            name: getBasename(targetPath),
            path: targetPath,
            type: "file",
            extension: getExtension(targetPath),
            analyzed: false,
            size: null,
            parseError: null,
            functions: [],
            classes: [],
            exportedFunctions: [],
            exportedClasses: [],
            imports: [],
            incomingFrom: [],
            outgoingCount: 0,
            incomingCount: 0,
          });
        }

        const edgeKey = `${file.path}->${targetPath}`;
        if (!edgeMap.has(edgeKey)) {
          edgeMap.set(edgeKey, {
            id: edgeKey,
            source: file.path,
            target: targetPath,
            type: imp.type,
            importKind: imp.importKind,
            specifiers: [...(imp.specifiers || [])],
            rawSpecifiers: [imp.specifier],
          });

          sourceNode.outgoingCount += 1;
          const targetNode = nodeMap.get(targetPath);
          targetNode.incomingCount += 1;
          targetNode.incomingFrom.push({
            source: file.path,
            type: imp.type,
            importKind: imp.importKind,
            rawSpecifier: imp.specifier,
          });
        } else {
          const existingEdge = edgeMap.get(edgeKey);
          if (!existingEdge.rawSpecifiers.includes(imp.specifier)) {
            existingEdge.rawSpecifiers.push(imp.specifier);
          }
          for (const specName of imp.specifiers || []) {
            if (!existingEdge.specifiers.includes(specName)) {
              existingEdge.specifiers.push(specName);
            }
          }
        }
      } else if (resolution.classification === "external") {
        externalImportReferences += 1;
        const pkgName = resolution.packageName || imp.specifier;
        if (!externalMap.has(pkgName)) {
          externalMap.set(pkgName, {
            name: pkgName,
            count: 0,
            importers: [],
            specifiers: [],
          });
        }
        const pkgEntry = externalMap.get(pkgName);
        pkgEntry.count += 1;
        if (!pkgEntry.importers.includes(file.path)) {
          pkgEntry.importers.push(file.path);
        }
        if (!pkgEntry.specifiers.includes(imp.specifier)) {
          pkgEntry.specifiers.push(imp.specifier);
        }
      } else {
        unresolvedImports.push({
          source: file.path,
          rawSpecifier: imp.specifier,
          expectedPath: resolution.resolvedPath,
          line: imp.line,
          type: imp.type,
        });
      }
    }
  }

  const nodes = Array.from(nodeMap.values()).sort((a, b) =>
    a.path.localeCompare(b.path)
  );
  const edges = Array.from(edgeMap.values());
  const externalPackages = Array.from(externalMap.values()).sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name)
  );

  const analyzedNodes = nodes.filter((n) => n.analyzed);
  const filesParsedWithErrors = analyzedNodes.filter((n) => Boolean(n.parseError)).length;

  const mostImportedFiles = nodes
    .filter((n) => n.incomingCount > 0)
    .sort((a, b) => b.incomingCount - a.incomingCount || a.path.localeCompare(b.path))
    .slice(0, 8)
    .map((n) => ({
      path: n.path,
      name: n.name,
      count: n.incomingCount,
      analyzed: n.analyzed,
    }));

  const mostOutgoingFiles = analyzedNodes
    .filter((n) => n.outgoingCount > 0)
    .sort((a, b) => b.outgoingCount - a.outgoingCount || a.path.localeCompare(b.path))
    .slice(0, 8)
    .map((n) => ({
      path: n.path,
      name: n.name,
      count: n.outgoingCount,
    }));

  const circularDependencies = detectCircularDependencies(nodes, edges);

  const totalDependencies =
    edges.length + externalImportReferences + unresolvedImports.length;

  return {
    nodes,
    edges,
    externalPackages,
    unresolvedImports,
    circularDependencies,
    failedFiles: meta.failedFiles || [],
    metrics: {
      totalCandidateFiles: meta.totalCandidateFiles ?? analyzedNodes.length,
      filesAnalyzed: analyzedNodes.length,
      filesParsedWithErrors,
      filesFailedToFetch: (meta.failedFiles || []).length,
      excludedCount: meta.excludedCount ?? 0,
      skippedByLimit: meta.skippedByLimit ?? 0,
      skippedBySize: meta.skippedBySize ?? 0,
      totalDependencies,
      internalDependencies: edges.length,
      internalImportReferences,
      externalPackagesCount: externalPackages.length,
      externalImportReferences,
      unresolvedCount: unresolvedImports.length,
      circularCount: circularDependencies.length,
      mostImportedFiles,
      mostOutgoingFiles,
    },
    limits: meta.limits || {
      maxFiles: DEFAULT_MAX_FILES,
      maxFileSizeBytes: DEFAULT_MAX_FILE_SIZE_BYTES,
    },
  };
}

/**
 * Run the full CODEVERSE dependency analysis pipeline on a GitHub repository.
 */
export async function analyzeRepositoryDependencies({
  owner,
  repo,
  branch,
  treeItems,
  maxFiles = DEFAULT_MAX_FILES,
  maxFileSizeBytes = DEFAULT_MAX_FILE_SIZE_BYTES,
  concurrency = DEFAULT_CONCURRENCY,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  signal,
  onProgress,
}) {
  const allRepoFilePaths = new Set(
    (treeItems || [])
      .filter((item) => item && item.type === "blob" && item.path)
      .map((item) => item.path)
  );

  const selection = selectSourceCandidates(treeItems, {
    maxFiles,
    maxFileSizeBytes,
  });

  if (onProgress) {
    onProgress({
      phase: "selecting",
      completed: 0,
      total: selection.selected.length,
      currentFile: "",
      failedCount: 0,
    });
  }

  if (selection.selected.length === 0) {
    return buildDependencyGraph([], allRepoFilePaths, {
      totalCandidateFiles: 0,
      excludedCount: selection.excludedCount,
      skippedByLimit: 0,
      skippedBySize: selection.skippedBySize,
      failedFiles: [],
      limits: { maxFiles, maxFileSizeBytes },
    });
  }

  const fetchResult = await fetchRepositorySources({
    owner,
    repo,
    branch,
    candidates: selection.selected,
    maxFileSizeBytes,
    concurrency,
    timeoutMs,
    signal,
    onProgress,
  });

  const parsedFiles = [];
  const totalToParse = fetchResult.fetchedFiles.length;

  for (let i = 0; i < totalToParse; i += 1) {
    if (signal?.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }

    const file = fetchResult.fetchedFiles[i];
    const parsed = parseSourceCode(file.code, file.path);

    parsedFiles.push({
      path: file.path,
      extension: file.extension,
      size: file.size,
      ...parsed,
    });

    if (onProgress && (i === totalToParse - 1 || i % 10 === 0)) {
      onProgress({
        phase: "parsing",
        completed: i + 1,
        total: totalToParse,
        currentFile: file.path,
        failedCount: fetchResult.failedFiles.length,
      });
    }
  }

  return buildDependencyGraph(parsedFiles, allRepoFilePaths, {
    totalCandidateFiles: selection.totalCandidates,
    excludedCount: selection.excludedCount,
    skippedByLimit: selection.skippedByLimit,
    skippedBySize: selection.skippedBySize + fetchResult.runtimeSkippedBySize,
    failedFiles: fetchResult.failedFiles,
    limits: { maxFiles, maxFileSizeBytes },
  });
}
