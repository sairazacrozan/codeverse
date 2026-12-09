const RESOLVABLE_EXTENSIONS = [
  ".js",
  ".jsx",
  ".ts",
  ".tsx",
  ".mjs",
  ".cjs",
  ".mts",
  ".cts",
  ".json",
  ".css",
  ".scss",
  ".sass",
  ".less",
  ".svg",
];

const INDEX_CANDIDATES = [
  "index.js",
  "index.jsx",
  "index.ts",
  "index.tsx",
  "index.mjs",
  "index.cjs",
  "index.mts",
  "index.cts",
];

const TS_EQUIVALENT_MAP = {
  ".js": [".ts", ".tsx", ".jsx"],
  ".jsx": [".tsx"],
  ".mjs": [".mts"],
  ".cjs": [".cts"],
};

function normalizePosixSegments(segments) {
  const stack = [];
  for (const seg of segments) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (stack.length === 0) {
        return null;
      }
      stack.pop();
    } else {
      stack.push(seg);
    }
  }
  return stack.join("/");
}

function getDirname(filePath) {
  const idx = filePath.lastIndexOf("/");
  return idx === -1 ? "" : filePath.slice(0, idx);
}

function tryResolveCandidate(basePath, allRepoFilePaths) {
  if (!basePath) return null;

  if (allRepoFilePaths.has(basePath)) {
    return basePath;
  }

  for (const ext of RESOLVABLE_EXTENSIONS) {
    const withExt = `${basePath}${ext}`;
    if (allRepoFilePaths.has(withExt)) {
      return withExt;
    }
  }

  // Handle TypeScript ESM convention where code imports './foo.js' for './foo.ts'
  const dotIdx = basePath.lastIndexOf(".");
  if (dotIdx > basePath.lastIndexOf("/")) {
    const currentExt = basePath.slice(dotIdx).toLowerCase();
    const stem = basePath.slice(0, dotIdx);
    const equivalents = TS_EQUIVALENT_MAP[currentExt];
    if (equivalents) {
      for (const altExt of equivalents) {
        const altPath = `${stem}${altExt}`;
        if (allRepoFilePaths.has(altPath)) {
          return altPath;
        }
      }
    }
  }

  for (const indexFile of INDEX_CANDIDATES) {
    const indexPath = `${basePath}/${indexFile}`;
    if (allRepoFilePaths.has(indexPath)) {
      return indexPath;
    }
  }

  return null;
}

/**
 * Extract the npm package name from an external import specifier.
 */
export function extractPackageName(specifier) {
  if (!specifier) return "";
  if (specifier.startsWith("node:")) {
    return specifier.split("/")[0];
  }
  if (specifier.startsWith("@")) {
    const parts = specifier.split("/");
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : specifier;
  }
  return specifier.split("/")[0];
}

/**
 * Resolve an imported module specifier from `fromFilePath` against all repository file paths.
 * Returns classification: "internal", "external", or "unresolved".
 */
export function resolveImportSpecifier(fromFilePath, rawSpecifier, allRepoFilePaths) {
  const cleanSpecifier = (rawSpecifier || "").split("?")[0].split("#")[0].trim();

  if (!cleanSpecifier) {
    return {
      classification: "unresolved",
      rawSpecifier,
      resolvedPath: null,
      packageName: null,
    };
  }

  // Relative import: ./foo, ../bar, ., ..
  if (
    cleanSpecifier.startsWith("./") ||
    cleanSpecifier.startsWith("../") ||
    cleanSpecifier === "." ||
    cleanSpecifier === ".."
  ) {
    const fromDir = getDirname(fromFilePath);
    const combined = fromDir
      ? [...fromDir.split("/"), ...cleanSpecifier.split("/")]
      : cleanSpecifier.split("/");
    const normalized = normalizePosixSegments(combined);

    if (normalized === null) {
      return {
        classification: "unresolved",
        rawSpecifier,
        resolvedPath: null,
        packageName: null,
      };
    }

    if (normalized === "") {
      for (const indexFile of INDEX_CANDIDATES) {
        if (allRepoFilePaths.has(indexFile)) {
          return {
            classification: "internal",
            rawSpecifier,
            resolvedPath: indexFile,
            packageName: null,
          };
        }
      }
      return {
        classification: "unresolved",
        rawSpecifier,
        resolvedPath: null,
        packageName: null,
      };
    }

    const resolved = tryResolveCandidate(normalized, allRepoFilePaths);
    if (resolved) {
      return {
        classification: "internal",
        rawSpecifier,
        resolvedPath: resolved,
        packageName: null,
      };
    }

    return {
      classification: "unresolved",
      rawSpecifier,
      resolvedPath: normalized,
      packageName: null,
    };
  }

  // Root-relative local import: /src/foo
  if (cleanSpecifier.startsWith("/")) {
    const normalized = normalizePosixSegments(cleanSpecifier.slice(1).split("/"));
    const resolved = normalized
      ? tryResolveCandidate(normalized, allRepoFilePaths)
      : null;

    return {
      classification: resolved ? "internal" : "unresolved",
      rawSpecifier,
      resolvedPath: resolved || normalized,
      packageName: null,
    };
  }

  // Common Vite/TS root alias '@/...' (empty scope is never a valid npm package)
  if (cleanSpecifier.startsWith("@/") || cleanSpecifier.startsWith("~/")) {
    const subPath = cleanSpecifier.slice(2);
    const normalizedSub = normalizePosixSegments(subPath.split("/"));

    if (normalizedSub) {
      const fromSrc = tryResolveCandidate(`src/${normalizedSub}`, allRepoFilePaths);
      if (fromSrc) {
        return {
          classification: "internal",
          rawSpecifier,
          resolvedPath: fromSrc,
          packageName: null,
        };
      }

      const fromRoot = tryResolveCandidate(normalizedSub, allRepoFilePaths);
      if (fromRoot) {
        return {
          classification: "internal",
          rawSpecifier,
          resolvedPath: fromRoot,
          packageName: null,
        };
      }
    }

    return {
      classification: "unresolved",
      rawSpecifier,
      resolvedPath: normalizedSub,
      packageName: null,
    };
  }

  // External package or Node built-in
  return {
    classification: "external",
    rawSpecifier,
    resolvedPath: null,
    packageName: extractPackageName(cleanSpecifier),
  };
}
