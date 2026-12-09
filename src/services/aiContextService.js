import { fetchRepositoryFileContent, isBinaryFilePath } from "./fileViewerService.js";
import { detectLanguageFromPath } from "../utils/codeIntelligence.js";

const EXCLUDED_DIRS = new Set([
  "node_modules",
  "dist",
  "build",
  "coverage",
  "vendor",
  ".git",
  ".next",
  ".nuxt",
  ".output",
  ".svelte-kit",
  ".cache",
  ".turbo",
  "__pycache__",
  "target",
  ".venv",
  "venv",
]);

const MAX_RETRIEVED_FILES = 8;
const MAX_LINES_PER_FILE = 320;
const MAX_CHARS_PER_FILE = 15000;
const MAX_TOTAL_CONTEXT_CHARS = 54000;
const MAX_FILE_FETCH_SIZE = 250 * 1024;

function isExcludedPath(filePath = "") {
  const parts = filePath.split("/");
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (EXCLUDED_DIRS.has(parts[i].toLowerCase())) {
      return true;
    }
  }
  const name = parts[parts.length - 1].toLowerCase();
  if (
    name.endsWith(".min.js") ||
    name.endsWith(".bundle.js") ||
    name.endsWith("-lock.json") ||
    name === "package-lock.json" ||
    name === "yarn.lock" ||
    name === "pnpm-lock.yaml"
  ) {
    return true;
  }
  return false;
}

function extractQuestionKeywords(question = "") {
  const stopWords = new Set([
    "this",
    "that",
    "with",
    "from",
    "what",
    "where",
    "which",
    "how",
    "does",
    "file",
    "files",
    "code",
    "repo",
    "repository",
    "explain",
    "find",
    "show",
    "about",
    "into",
    "there",
    "their",
  ]);
  const tokens = question
    .toLowerCase()
    .split(/[^a-z0-9_./-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !stopWords.has(t));

  return Array.from(new Set(tokens));
}

function trimContentForContext(content = "") {
  const normalized = content.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const slicedLines = lines.slice(0, MAX_LINES_PER_FILE);
  let text = slicedLines.join("\n");

  if (text.length > MAX_CHARS_PER_FILE) {
    text = text.slice(0, MAX_CHARS_PER_FILE);
    const lastNl = text.lastIndexOf("\n");
    if (lastNl > 200) {
      text = text.slice(0, lastNl);
    }
  }

  const endLine = Math.max(1, text.split("\n").length);
  return {
    content: text,
    startLine: 1,
    endLine,
  };
}

/**
 * Retrieve relevant source files and structured dependency context for the active repository.
 * Reuses existing file-tree metadata, Milestone 3 dependency graph, and Milestone 6 file cache.
 */
export async function retrieveRepositoryContext({
  repo,
  treeItems = [],
  dependencyResult = null,
  question = "",
  selectedFile = null,
  action = "qa",
  signal,
}) {
  const keywords = extractQuestionKeywords(question);
  const qLower = question.toLowerCase();

  const depNodeByPath = new Map();
  for (const node of dependencyResult?.nodes || []) {
    depNodeByPath.set(node.path, node);
  }

  const selectedDepNode = selectedFile ? depNodeByPath.get(selectedFile) : null;
  const relatedPaths = new Set();
  if (selectedDepNode) {
    for (const imp of selectedDepNode.imports || []) {
      if (imp.classification === "internal" && imp.resolvedPath) {
        relatedPaths.add(imp.resolvedPath);
      }
    }
    for (const inc of selectedDepNode.incomingFrom || []) {
      relatedPaths.add(inc.source);
    }
  }

  const candidates = [];

  for (const item of treeItems) {
    if (!item || item.type !== "blob" || !item.path) continue;
    if (isBinaryFilePath(item.path) || isExcludedPath(item.path)) continue;
    if (item.path.toLowerCase().endsWith(".svg") && !qLower.includes("svg")) continue;
    if (typeof item.size === "number" && item.size > MAX_FILE_FETCH_SIZE) continue;

    const pathLower = item.path.toLowerCase();
    const fileName = pathLower.split("/").pop() || "";
    const depNode = depNodeByPath.get(item.path);

    let score = 0;
    const reasons = [];

    if (selectedFile && item.path === selectedFile) {
      score += 1200;
      reasons.push("Selected file");
    }

    if (relatedPaths.has(item.path)) {
      score += 420;
      reasons.push("Direct dependency/dependent of selected file");
    }

    for (const kw of keywords) {
      if (fileName.includes(kw)) {
        score += 260;
        reasons.push(`Filename matches "${kw}"`);
      } else if (pathLower.includes(kw)) {
        score += 160;
        reasons.push(`Path matches "${kw}"`);
      }
    }

    if (
      (qLower.includes("entry") || qLower.includes("start") || action === "overview") &&
      /^(?:src\/)?(?:main|index|app)\.[cm]?[jt]sx?$/i.test(item.path)
    ) {
      score += 240;
      reasons.push("Application entry file");
    }

    if (
      (qLower.includes("api") || qLower.includes("fetch") || qLower.includes("network")) &&
      /(?:api|service|client|fetch|http|request)/i.test(item.path)
    ) {
      score += 230;
      reasons.push("API/network module");
    }

    if (
      fileName === "package.json" ||
      fileName === "readme.md" ||
      fileName === "tsconfig.json" ||
      fileName.startsWith("vite.config.")
    ) {
      score += action === "overview" ? 220 : 120;
      reasons.push("Repository manifest/documentation");
    }

    if (depNode) {
      const connectivity =
        (depNode.incomingCount || 0) * 18 + (depNode.outgoingCount || 0) * 8;
      if (connectivity > 0) {
        score += Math.min(240, connectivity);
        if (reasons.length === 0) {
          reasons.push("Core dependency hub");
        }
      }
    }

    if (pathLower.startsWith("src/")) {
      score += 35;
    }

    // Slightly deprioritize test files unless the user asks about tests
    if (
      !qLower.includes("test") &&
      (pathLower.includes(".test.") ||
        pathLower.includes(".spec.") ||
        pathLower.includes("__tests__"))
    ) {
      score -= 80;
    }

    candidates.push({
      path: item.path,
      size: typeof item.size === "number" ? item.size : null,
      score,
      reason: reasons[0] || "Relevant source file",
    });
  }

  candidates.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
  const topCandidates = candidates.slice(0, MAX_RETRIEVED_FILES);

  const fetchedResults = await Promise.allSettled(
    topCandidates.map(async (candidate) => {
      const fileData = await fetchRepositoryFileContent({
        owner: repo.owner,
        repo: repo.name,
        branch: repo.defaultBranch,
        filePath: candidate.path,
        knownSize: candidate.size,
        maxFileSizeBytes: MAX_FILE_FETCH_SIZE,
        signal,
      });

      const trimmed = trimContentForContext(fileData.content);
      const lang = detectLanguageFromPath(candidate.path);

      return {
        path: candidate.path,
        language: lang.label,
        start_line: trimmed.startLine,
        end_line: trimmed.endLine,
        content: trimmed.content,
        reason: candidate.reason,
      };
    })
  );

  const contextFiles = [];
  let runningChars = 0;

  for (const res of fetchedResults) {
    if (res.status !== "fulfilled") {
      if (res.reason?.name === "AbortError") {
        throw res.reason;
      }
      continue;
    }
    const item = res.value;
    if (runningChars + item.content.length > MAX_TOTAL_CONTEXT_CHARS) {
      continue;
    }
    runningChars += item.content.length;
    contextFiles.push(item);
  }

  let dependencySummary = null;
  if (dependencyResult?.metrics) {
    const metrics = dependencyResult.metrics;
    const selectedImports = (selectedDepNode?.imports || [])
      .filter((i) => i.classification === "internal" && i.resolvedPath)
      .map((i) => i.resolvedPath)
      .slice(0, 25);
    const selectedDependents = (selectedDepNode?.incomingFrom || [])
      .map((i) => i.source)
      .slice(0, 25);
    const selectedSymbols = selectedDepNode?.analyzed
      ? [
          ...(selectedDepNode.exportedFunctions || []).map((n) => `export fn ${n}`),
          ...(selectedDepNode.exportedClasses || []).map((n) => `export class ${n}`),
        ].slice(0, 25)
      : [];

    dependencySummary = {
      files_analyzed: metrics.filesAnalyzed || 0,
      internal_dependencies: metrics.internalDependencies || 0,
      external_packages: (dependencyResult.externalPackages || [])
        .slice(0, 30)
        .map((p) => p.name),
      top_imported_files: (metrics.mostImportedFiles || [])
        .slice(0, 10)
        .map((f) => `${f.path} (${f.count})`),
      circular_dependencies: (dependencyResult.circularDependencies || [])
        .slice(0, 8)
        .map((c) => c.join(" -> ")),
      selected_file_imports: selectedImports,
      selected_file_dependents: selectedDependents,
      selected_file_symbols: selectedSymbols,
    };
  }

  return {
    contextFiles,
    dependencySummary,
  };
}
