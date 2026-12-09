import { classifyFileNode } from "./graphBuilder.js";

const LANGUAGE_MAP = {
  js: { label: "JavaScript", hljs: "javascript" },
  mjs: { label: "JavaScript (ESM)", hljs: "javascript" },
  cjs: { label: "JavaScript (CJS)", hljs: "javascript" },
  jsx: { label: "JSX", hljs: "javascript" },
  ts: { label: "TypeScript", hljs: "typescript" },
  mts: { label: "TypeScript (ESM)", hljs: "typescript" },
  cts: { label: "TypeScript (CJS)", hljs: "typescript" },
  tsx: { label: "TSX", hljs: "typescript" },
  py: { label: "Python", hljs: "python" },
  pyw: { label: "Python", hljs: "python" },
  java: { label: "Java", hljs: "java" },
  c: { label: "C", hljs: "c" },
  h: { label: "C Header", hljs: "c" },
  cpp: { label: "C++", hljs: "cpp" },
  cc: { label: "C++", hljs: "cpp" },
  cxx: { label: "C++", hljs: "cpp" },
  hpp: { label: "C++ Header", hljs: "cpp" },
  hh: { label: "C++ Header", hljs: "cpp" },
  html: { label: "HTML", hljs: "xml" },
  htm: { label: "HTML", hljs: "xml" },
  svg: { label: "SVG / XML", hljs: "xml" },
  xml: { label: "XML", hljs: "xml" },
  css: { label: "CSS", hljs: "css" },
  scss: { label: "SCSS", hljs: "css" },
  sass: { label: "Sass", hljs: "css" },
  less: { label: "Less", hljs: "css" },
  json: { label: "JSON", hljs: "json" },
  jsonc: { label: "JSONC", hljs: "json" },
  md: { label: "Markdown", hljs: "markdown" },
  mdx: { label: "MDX", hljs: "markdown" },
  sql: { label: "SQL", hljs: "sql" },
  yml: { label: "YAML", hljs: "yaml" },
  yaml: { label: "YAML", hljs: "yaml" },
  txt: { label: "Plain Text", hljs: "plaintext" },
  env: { label: "Environment Config", hljs: "plaintext" },
  gitignore: { label: "Git Ignore", hljs: "plaintext" },
};

const ROLE_DESCRIPTIONS = {
  component: "UI / View Component",
  utility: "Utility / Service / Logic Module",
  config: "Configuration / Manifest File",
  style: "Stylesheet / Visual Styling",
  module: "Source Module",
};

export function detectLanguageFromPath(filePath = "") {
  const fileName = (filePath.split("/").pop() || "").toLowerCase();
  if (fileName === "package.json" || fileName === "tsconfig.json") {
    return LANGUAGE_MAP.json;
  }

  const idx = fileName.lastIndexOf(".");
  const ext = idx === -1 ? fileName : fileName.slice(idx + 1);
  return LANGUAGE_MAP[ext] || { label: ext ? ext.toUpperCase() : "Plain Text", hljs: "plaintext" };
}

export function formatByteSize(bytes) {
  if (typeof bytes !== "number" || bytes < 0) return "Unknown size";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Generate a deterministic, local structural explanation from AST metadata and repository
 * dependency relationships. Clearly marked as non-AI and designed for future backend hooks.
 */
export function buildStructuralExplanation({
  filePath,
  fileSize,
  languageLabel,
  lineCount,
  dependencyNode,
  hasDependencyAnalysis,
  circularDependencies = [],
}) {
  const fileName = filePath.split("/").pop() || filePath;
  const ext = fileName.includes(".") ? fileName.split(".").pop().toLowerCase() : "";
  const roleKey = classifyFileNode({ path: filePath, name: fileName, extension: ext });
  const roleLabel = ROLE_DESCRIPTIONS[roleKey] || "Repository File";

  const bullets = [
    `Classified as ${roleLabel} (${languageLabel}) located at ${filePath}.`,
  ];

  if (typeof lineCount === "number") {
    bullets.push(
      `Contains ${lineCount.toLocaleString()} ${lineCount === 1 ? "line" : "lines"}${
        typeof fileSize === "number" ? ` (${formatByteSize(fileSize)})` : ""
      }.`
    );
  }

  if (!hasDependencyAnalysis) {
    bullets.push(
      "AST dependency analysis has not been executed for this repository yet. Run Analyze Dependencies to inspect imports, dependents, and symbols."
    );

    return {
      mode: "structural",
      badge: "Structural Explanation (Local)",
      disclaimer:
        "Generated deterministically from repository metadata. No AI model or backend service is connected yet.",
      summary: `${fileName} is a ${roleLabel.toLowerCase()} in ${languageLabel}.`,
      bullets,
      aiReady: {
        supported: false,
        status: "Not connected (prepared for future secure backend endpoint)",
      },
    };
  }

  if (!dependencyNode || !dependencyNode.analyzed) {
    const incomingCount = dependencyNode?.incomingFrom?.length || 0;
    bullets.push(
      incomingCount > 0
        ? `Referenced as an import target by ${incomingCount} analyzed ${
            incomingCount === 1 ? "file" : "files"
          }, though its own AST was not parsed in the current analysis set.`
        : "This file was not included in the AST-parsed JavaScript/TypeScript source subset."
    );

    return {
      mode: "structural",
      badge: "Structural Explanation (Local)",
      disclaimer:
        "Generated deterministically from available repository metadata and Milestone 3 dependency graph.",
      summary: `${fileName} is a ${roleLabel.toLowerCase()}${
        incomingCount > 0 ? ` imported by ${incomingCount} file(s)` : ""
      }.`,
      bullets,
      aiReady: {
        supported: false,
        status: "Not connected (prepared for future secure backend endpoint)",
      },
    };
  }

  const internalImports = (dependencyNode.imports || []).filter(
    (imp) => imp.classification === "internal"
  );
  const externalPackages = new Set(
    (dependencyNode.imports || [])
      .filter((imp) => imp.classification === "external" && imp.packageName)
      .map((imp) => imp.packageName)
  );
  const unresolvedCount = (dependencyNode.imports || []).filter(
    (imp) => imp.classification === "unresolved"
  ).length;
  const incomingCount = dependencyNode.incomingFrom?.length || 0;

  bullets.push(
    `Depends on ${internalImports.length} internal ${
      internalImports.length === 1 ? "file" : "files"
    } and ${externalPackages.size} external ${
      externalPackages.size === 1 ? "package" : "packages"
    }, and is imported by ${incomingCount} analyzed ${
      incomingCount === 1 ? "file" : "files"
    }.`
  );

  if (dependencyNode.exportedFunctions.length > 0 || dependencyNode.exportedClasses.length > 0) {
    const exported = [
      ...dependencyNode.exportedFunctions,
      ...dependencyNode.exportedClasses,
    ];
    bullets.push(
      `Exports ${exported.length} primary symbol${exported.length === 1 ? "" : "s"}: ${exported
        .slice(0, 6)
        .join(", ")}${exported.length > 6 ? `, +${exported.length - 6} more` : ""}.`
    );
  } else if (dependencyNode.functions.length > 0 || dependencyNode.classes.length > 0) {
    bullets.push(
      `Declares ${dependencyNode.functions.length} function(s) and ${dependencyNode.classes.length} class(es) internally.`
    );
  }

  if (unresolvedCount > 0) {
    bullets.push(
      `Contains ${unresolvedCount} unresolved local/alias import${
        unresolvedCount === 1 ? "" : "s"
      } that could not be matched to repository files.`
    );
  }

  const participatingCycles = circularDependencies.filter((cycle) =>
    cycle.includes(filePath)
  );
  if (participatingCycles.length > 0) {
    bullets.push(
      `Participates in ${participatingCycles.length} verified circular dependency chain(s).`
    );
  }

  const summary =
    incomingCount >= 3
      ? `${fileName} acts as a shared ${roleLabel.toLowerCase()} consumed across ${incomingCount} files.`
      : internalImports.length >= 4
        ? `${fileName} orchestrates ${internalImports.length} internal modules as a high-connectivity ${roleLabel.toLowerCase()}.`
        : `${fileName} is a ${roleLabel.toLowerCase()} with ${internalImports.length} internal import(s) and ${incomingCount} dependent(s).`;

  return {
    mode: "structural",
    badge: "Structural Explanation (Local)",
    disclaimer:
      "Generated deterministically from AST metadata and Milestone 3 dependency relationships. No AI model is connected yet.",
    summary,
    bullets,
    aiReady: {
      supported: false,
      status: "Not connected (prepared for future secure backend endpoint)",
    },
  };
}
