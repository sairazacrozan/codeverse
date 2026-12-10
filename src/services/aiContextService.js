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
const MAX_REASON_CHARS = 240;

const SELECTED_FILE_ACTIONS = new Set(["explain", "review", "refactor"]);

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

export function extractQuestionKeywords(question = "") {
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
    "please",
    "diagnose",
    "issue",
    "issues",
    "error",
    "errors",
  ]);
  const tokens = question
    .toLowerCase()
    .split(/[^a-z0-9_./-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !stopWords.has(t));

  return Array.from(new Set(tokens));
}

function escapeRegex(value = "") {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function isRepoOverviewOrPurposeQuestion(question = "") {
  const q = question.trim();
  if (!q) return false;
  return (
    /\b(purpose|overview|summary|summarize|introduction|about|goal|describe)\b.*\b(repo|repository|project|codebase|app|library|package)\b/i.test(
      q
    ) ||
    /\b(repo|repository|project|codebase|library|package)\b.*\b(purpose|overview|summary|about|does|do|for)\b/i.test(
      q
    ) ||
    /\bwhat\s+(?:does|is)\s+(?:this|the)\s+(?:repo|repository|project|codebase|library|package|app)\b/i.test(
      q
    ) ||
    /\bexplain\s+(?:this|the)\s+(?:repo|repository|project|codebase)\b/i.test(q)
  );
}

export function isQuestionReferencingSelectedFile(question = "", selectedFile = null, action = "qa") {
  if (!selectedFile) return false;
  if (SELECTED_FILE_ACTIONS.has(action)) {
    return true;
  }
  if (action === "overview") {
    return false;
  }

  const qLower = question.toLowerCase();
  const normalizedSelected = selectedFile.toLowerCase();
  const baseName = normalizedSelected.split("/").pop() || "";
  const stem = baseName.replace(/\.[^.]+$/, "");

  if (qLower.includes(normalizedSelected)) {
    return true;
  }
  if (baseName && qLower.includes(baseName)) {
    return true;
  }
  if (stem.length >= 3 && new RegExp(`\\b${escapeRegex(stem)}\\b`, "i").test(question)) {
    return true;
  }
  if (
    /\b(this|selected|current|opened|active)\s+(file|module|component|script|code)\b/i.test(
      question
    ) ||
    qLower.includes("selected file")
  ) {
    return true;
  }

  return false;
}

export function detectCodeverseMetaQuestion({
  question = "",
  repo = null,
  keywordMatchCount = 0,
  treePaths = null,
}) {
  const repoFullName = `${repo?.owner || ""}/${repo?.name || ""}`.toLowerCase();
  if (repoFullName.includes("codeverse")) {
    return false;
  }

  const qLower = question.toLowerCase();
  if (qLower.includes("codeverse")) {
    return true;
  }

  const explicitCodeverseRefs = [
    "aiassistant",
    "aicontextservice",
    "aiassistantservice",
    "repodashboard",
    "architectureworkspace",
    "codeuniverse3d",
    "backend/app",
    "schemas.py",
    "providers.py",
  ];
  for (const marker of explicitCodeverseRefs) {
    if (qLower.includes(marker)) {
      const existsInTree =
        treePaths instanceof Set
          ? Array.from(treePaths).some((p) => p.toLowerCase().includes(marker))
          : false;
      if (!existsInTree) {
        return true;
      }
    }
  }

  const asksAboutOwnBackendOrErrors =
    /\b(http\s*(?:422|502|503)|uvicorn|fastapi|pydantic|ai_api_key|ai_model|backend\/\.env|your\s+(?:own|backend|api|assistant)|this\s+(?:app|tool|assistant)|validation\s+error)\b/i.test(
      question
    );

  return asksAboutOwnBackendOrErrors && keywordMatchCount === 0;
}

/**
 * Pure scoring and selection helper so candidate ranking and selected-file gating
 * can be verified deterministically without network requests.
 */
export function selectContextCandidates({
  repo = null,
  treeItems = [],
  dependencyResult = null,
  question = "",
  selectedFile = null,
  action = "qa",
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

  const treePathSet = new Set();
  const isPurposeOrOverviewQuery =
    action === "overview" || isRepoOverviewOrPurposeQuestion(question);
  const wantsSelectedFile =
    action === "overview" || isPurposeOrOverviewQuery
      ? false
      : isQuestionReferencingSelectedFile(question, selectedFile, action);
  const asksAboutEntry =
    qLower.includes("entry") || qLower.includes("start") || isPurposeOrOverviewQuery;
  const asksAboutApi =
    qLower.includes("api") ||
    qLower.includes("fetch") ||
    qLower.includes("network") ||
    qLower.includes("endpoint");
  const asksAboutTests = qLower.includes("test") || qLower.includes("spec");
  const asksAboutExamples =
    qLower.includes("example") ||
    qLower.includes("demo") ||
    (selectedFile || "").toLowerCase().includes("examples/") ||
    (selectedFile || "").toLowerCase().includes("demo/");
  const asksAboutDependencies =
    /\b(dependenc|imports?|exports?|connect|connected|graph|architecture|structure|modules?)\b/i.test(
      question
    );

  const scoredCandidates = [];
  let directKeywordMatchCount = 0;

  for (const item of treeItems) {
    if (!item || item.type !== "blob" || !item.path) continue;
    if (isBinaryFilePath(item.path) || isExcludedPath(item.path)) continue;
    if (item.path.toLowerCase().endsWith(".svg") && !qLower.includes("svg")) continue;
    if (typeof item.size === "number" && item.size > MAX_FILE_FETCH_SIZE) continue;

    treePathSet.add(item.path);
    const pathLower = item.path.toLowerCase();
    const fileName = pathLower.split("/").pop() || "";
    const isRootFile = !pathLower.includes("/");
    const depNode = depNodeByPath.get(item.path);

    let overviewScore = 0;
    let selectedScore = 0;
    let keywordScore = 0;
    let structuralScore = 0;
    let hasDirectKeywordHit = false;
    const reasons = [];

    if (wantsSelectedFile && selectedFile && item.path === selectedFile) {
      selectedScore += 1200;
      reasons.push("Selected file");
    } else if (wantsSelectedFile && relatedPaths.has(item.path)) {
      selectedScore += 420;
      reasons.push("Direct dependency/dependent of selected file");
    }

    for (const kw of keywords) {
      if (fileName.includes(kw)) {
        keywordScore += 260;
        hasDirectKeywordHit = true;
        reasons.push(`Filename matches "${kw}"`);
      } else if (pathLower.includes(kw)) {
        keywordScore += 160;
        hasDirectKeywordHit = true;
        reasons.push(`Path matches "${kw}"`);
      }
    }

    if (hasDirectKeywordHit) {
      directKeywordMatchCount += 1;
    }

    const isRootReadme = isRootFile && /^readme(?:\.(?:md|mdx|txt|rst))?$/i.test(fileName);
    const isRootPackageJson = isRootFile && fileName === "package.json";
    const isRootSecondaryManifest =
      isRootFile &&
      (fileName === "tsconfig.json" ||
        fileName === "pyproject.toml" ||
        fileName === "cargo.toml" ||
        fileName === "go.mod" ||
        fileName.startsWith("vite.config."));
    const isEntryPoint =
      /^(?:src\/)?(?:main|index|app|server|cli)\.[cm]?[jt]sx?$/i.test(item.path) ||
      /^(?:src\/)?(?:main|app|__init__)\.py$/i.test(item.path);

    if (isRootReadme) {
      if (isPurposeOrOverviewQuery) {
        overviewScore += 1500;
        reasons.unshift("Root repository documentation (README)");
      } else {
        structuralScore += 180;
        if (reasons.length === 0) reasons.push("Root repository documentation");
      }
    } else if (isRootPackageJson) {
      if (isPurposeOrOverviewQuery) {
        overviewScore += 1400;
        reasons.unshift("Root package metadata (package.json)");
      } else {
        structuralScore += 170;
        if (reasons.length === 0) reasons.push("Root package metadata");
      }
    } else if (isRootSecondaryManifest) {
      if (isPurposeOrOverviewQuery) {
        overviewScore += 700;
        if (reasons.length === 0) reasons.push("Root configuration manifest");
      } else {
        structuralScore += 110;
        if (reasons.length === 0) reasons.push("Repository configuration");
      }
    } else if (
      fileName === "package.json" ||
      fileName === "readme.md" ||
      fileName === "tsconfig.json" ||
      fileName.startsWith("vite.config.")
    ) {
      structuralScore += isPurposeOrOverviewQuery ? 90 : 60;
      if (reasons.length === 0) {
        reasons.push("Subdirectory manifest/documentation");
      }
    }

    if (asksAboutEntry && isEntryPoint) {
      if (isPurposeOrOverviewQuery) {
        overviewScore += 950;
      }
      keywordScore += 240;
      reasons.push("Application entry file");
    }

    if (asksAboutApi && /(?:api|service|client|fetch|http|request)/i.test(item.path)) {
      keywordScore += 230;
      reasons.push("API/network module");
    }

    if (asksAboutTests && /(?:\.test\.|\.spec\.|__tests__|\/tests?\/)/i.test(item.path)) {
      keywordScore += 180;
      reasons.push("Test module");
    }

    if (asksAboutDependencies && depNode) {
      const connectivity =
        (depNode.incomingCount || 0) * 18 + (depNode.outgoingCount || 0) * 8;
      if (connectivity > 0) {
        keywordScore += Math.min(200, connectivity);
        if (reasons.length === 0) {
          reasons.push("Connected dependency module");
        }
      }
    }

    if (depNode) {
      const connectivity =
        (depNode.incomingCount || 0) * 18 + (depNode.outgoingCount || 0) * 8;
      if (connectivity > 0) {
        structuralScore += Math.min(240, connectivity);
        if (reasons.length === 0) {
          reasons.push("Core dependency hub");
        }
      }
    }

    if (pathLower.startsWith("src/")) {
      structuralScore += 35;
    }

    if (
      !asksAboutTests &&
      (pathLower.includes(".test.") ||
        pathLower.includes(".spec.") ||
        pathLower.includes("__tests__"))
    ) {
      structuralScore -= 80;
    }

    if (
      !asksAboutExamples &&
      (pathLower.startsWith("examples/") ||
        pathLower.startsWith("example/") ||
        pathLower.startsWith("demo/") ||
        pathLower.includes("/examples/") ||
        pathLower.includes("/demo/"))
    ) {
      structuralScore -= 60;
    }

    const totalScore = overviewScore + selectedScore + keywordScore + structuralScore;

    scoredCandidates.push({
      path: item.path,
      size: typeof item.size === "number" ? item.size : null,
      overviewScore,
      selectedScore,
      keywordScore,
      structuralScore,
      score: totalScore,
      reason: (reasons[0] || "Relevant source file").slice(0, MAX_REASON_CHARS),
    });
  }

  const isCodeverseMetaQuestion = detectCodeverseMetaQuestion({
    question,
    repo,
    keywordMatchCount: directKeywordMatchCount,
    treePaths: treePathSet,
  });

  if (isCodeverseMetaQuestion) {
    const repoLabel = repo?.fullName || [repo?.owner, repo?.name].filter(Boolean).join("/");
    return {
      candidates: [],
      meta: {
        isCodeverseMetaQuestion: true,
        usedSelectedFile: false,
        keywordMatchCount: 0,
        noRelevantMatches: true,
        scopeWarning: repoLabel
          ? `Your question appears to be about CODEVERSE itself while inspecting ${repoLabel}. No unrelated files from ${repoLabel} were attached.`
          : "Your question appears to be about CODEVERSE itself.",
      },
    };
  }

  let eligibleCandidates;
  if (isPurposeOrOverviewQuery) {
    eligibleCandidates = scoredCandidates;
  } else if (action === "review" || action === "refactor" || action === "explain") {
    eligibleCandidates = scoredCandidates.filter(
      (c) => c.selectedScore > 0 || c.keywordScore > 0
    );
    // Allow repo-wide review/refactor (when no file is selected and no filenames matched)
    if (
      eligibleCandidates.length === 0 &&
      !selectedFile &&
      (action === "review" || action === "refactor")
    ) {
      eligibleCandidates = scoredCandidates.filter((c) => c.structuralScore > 0);
    }
  } else {
    // Repository Q&A: only keep keyword-matched files or explicitly referenced selected files
    eligibleCandidates = scoredCandidates.filter(
      (c) => c.selectedScore > 0 || c.keywordScore > 0
    );
  }

  eligibleCandidates.sort((a, b) => {
    if (isPurposeOrOverviewQuery) {
      return (
        b.overviewScore - a.overviewScore ||
        b.keywordScore - a.keywordScore ||
        b.structuralScore - a.structuralScore ||
        a.path.localeCompare(b.path)
      );
    }
    return (
      b.selectedScore - a.selectedScore ||
      b.keywordScore - a.keywordScore ||
      b.score - a.score ||
      a.path.localeCompare(b.path)
    );
  });

  const topCandidates = eligibleCandidates.slice(0, MAX_RETRIEVED_FILES);
  const usedSelectedFile = topCandidates.some((c) => c.selectedScore > 0);

  return {
    candidates: topCandidates,
    meta: {
      isCodeverseMetaQuestion: false,
      usedSelectedFile,
      keywordMatchCount: directKeywordMatchCount,
      noRelevantMatches: topCandidates.length === 0,
      scopeWarning: null,
    },
  };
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
  const { candidates: topCandidates, meta } = selectContextCandidates({
    repo,
    treeItems,
    dependencyResult,
    question,
    selectedFile,
    action,
  });

  if (meta.isCodeverseMetaQuestion) {
    return {
      contextFiles: [],
      dependencySummary: null,
      effectiveSelectedFile: null,
      retrievalMeta: meta,
    };
  }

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

  const depNodeByPath = new Map();
  for (const node of dependencyResult?.nodes || []) {
    depNodeByPath.set(node.path, node);
  }
  const effectiveSelectedFile = meta.usedSelectedFile ? selectedFile : null;
  const selectedDepNode = effectiveSelectedFile
    ? depNodeByPath.get(effectiveSelectedFile)
    : null;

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
    effectiveSelectedFile,
    retrievalMeta: meta,
  };
}
