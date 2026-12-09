const SOURCE_EXTENSIONS = new Set([
  "js",
  "jsx",
  "ts",
  "tsx",
  "mjs",
  "cjs",
  "mts",
  "cts",
]);

const EXCLUDED_DIRECTORY_NAMES = new Set([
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
  ".vercel",
  "out",
  "__pycache__",
  "target",
]);

const GENERATED_FILE_PATTERN =
  /(?:\.min\.|\.bundle\.|\.chunk\.|\.generated\.|\.gen\.)(?:[cm]?[jt]sx?)$/i;

export const DEFAULT_MAX_FILES = 150;
export const DEFAULT_MAX_FILE_SIZE_BYTES = 250 * 1024; // 250 KB
export const DEFAULT_CONCURRENCY = 6;
export const DEFAULT_TIMEOUT_MS = 10000;

function getExtension(path) {
  const idx = path.lastIndexOf(".");
  return idx === -1 ? "" : path.slice(idx + 1).toLowerCase();
}

function isExcludedPath(path) {
  const parts = path.split("/");
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (EXCLUDED_DIRECTORY_NAMES.has(parts[i].toLowerCase())) {
      return true;
    }
  }
  const fileName = parts[parts.length - 1];
  if (GENERATED_FILE_PATTERN.test(fileName)) {
    return true;
  }
  if (/\.d\.[cm]?ts$/i.test(fileName)) {
    return true;
  }
  return false;
}

function getSourcePriority(path) {
  const ext = getExtension(path);
  const depth = path.split("/").length;
  const lower = path.toLowerCase();

  let score = 0;
  if (ext === "jsx" || ext === "tsx" || ext === "js" || ext === "ts") {
    score += 100;
  } else {
    score += 60;
  }

  if (
    lower.startsWith("src/") ||
    lower.startsWith("app/") ||
    lower.startsWith("lib/") ||
    lower.startsWith("packages/") ||
    lower.startsWith("components/") ||
    lower.startsWith("pages/")
  ) {
    score += 40;
  }

  if (
    lower.includes(".test.") ||
    lower.includes(".spec.") ||
    lower.includes("/__tests__/") ||
    lower.includes("/__mocks__/") ||
    lower.includes("/tests/") ||
    lower.includes("/test/")
  ) {
    score -= 35;
  }

  // Prefer shallower entry points when breaking ties
  score -= depth * 2;
  return score;
}

/**
 * Filter and prioritize JS/JSX/TS/TSX candidate source files from the repository tree.
 */
export function selectSourceCandidates(
  treeItems = [],
  {
    maxFiles = DEFAULT_MAX_FILES,
    maxFileSizeBytes = DEFAULT_MAX_FILE_SIZE_BYTES,
  } = {}
) {
  const candidates = [];
  let excludedCount = 0;
  let skippedBySize = 0;

  for (const item of treeItems) {
    if (!item || item.type !== "blob" || !item.path) continue;

    const ext = getExtension(item.path);
    if (!SOURCE_EXTENSIONS.has(ext)) continue;

    if (isExcludedPath(item.path)) {
      excludedCount += 1;
      continue;
    }

    if (typeof item.size === "number" && item.size > maxFileSizeBytes) {
      skippedBySize += 1;
      continue;
    }

    candidates.push({
      path: item.path,
      size: typeof item.size === "number" ? item.size : null,
      extension: ext,
      priority: getSourcePriority(item.path),
    });
  }

  candidates.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return a.path.localeCompare(b.path);
  });

  const selected = candidates.slice(0, maxFiles);
  const skippedByLimit = Math.max(0, candidates.length - selected.length);

  return {
    selected,
    totalCandidates: candidates.length,
    excludedCount,
    skippedBySize,
    skippedByLimit,
  };
}

function buildRawGitHubUrl(owner, repo, branch, filePath) {
  const encodedOwner = encodeURIComponent(owner);
  const encodedRepo = encodeURIComponent(repo);
  const encodedBranch = branch
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");
  const encodedPath = filePath
    .split("/")
    .map((part) => encodeURIComponent(part))
    .join("/");

  return `https://raw.githubusercontent.com/${encodedOwner}/${encodedRepo}/${encodedBranch}/${encodedPath}`;
}

async function fetchSingleSourceFile({
  owner,
  repo,
  branch,
  filePath,
  maxFileSizeBytes,
  timeoutMs,
  signal,
}) {
  const url = buildRawGitHubUrl(owner, repo, branch, filePath);
  const requestController = new AbortController();

  const onParentAbort = () => requestController.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    signal.addEventListener("abort", onParentAbort, { once: true });
  }

  let timedOut = false;
  const timerId = setTimeout(() => {
    timedOut = true;
    requestController.abort();
  }, timeoutMs);

  try {
    const response = await fetch(url, {
      method: "GET",
      signal: requestController.signal,
    });

    if (!response.ok) {
      return {
        path: filePath,
        ok: false,
        error: `HTTP ${response.status} while fetching raw source`,
      };
    }

    const contentLengthHeader = response.headers.get("content-length");
    if (contentLengthHeader) {
      const byteLength = Number(contentLengthHeader);
      if (!Number.isNaN(byteLength) && byteLength > maxFileSizeBytes) {
        return {
          path: filePath,
          ok: false,
          skippedBySize: true,
          error: `Skipped: file size (${Math.round(byteLength / 1024)} KB) exceeds limit`,
        };
      }
    }

    const code = await response.text();
    if (code.length > maxFileSizeBytes) {
      return {
        path: filePath,
        ok: false,
        skippedBySize: true,
        error: "Skipped: file content exceeds size limit",
      };
    }

    return {
      path: filePath,
      ok: true,
      code,
    };
  } catch (error) {
    if (signal?.aborted) {
      throw error;
    }

    return {
      path: filePath,
      ok: false,
      error: timedOut
        ? `Request timed out after ${Math.round(timeoutMs / 1000)}s`
        : error?.message || "Failed to fetch source file",
    };
  } finally {
    clearTimeout(timerId);
    if (signal) {
      signal.removeEventListener("abort", onParentAbort);
    }
  }
}

/**
 * Fetch selected public repository source files concurrently from raw.githubusercontent.com
 * with configurable concurrency, size limits, request timeouts, cancellation, and progress events.
 */
export async function fetchRepositorySources({
  owner,
  repo,
  branch,
  candidates,
  maxFileSizeBytes = DEFAULT_MAX_FILE_SIZE_BYTES,
  concurrency = DEFAULT_CONCURRENCY,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  signal,
  onProgress,
}) {
  const total = candidates.length;
  const fetchedFiles = [];
  const failedFiles = [];
  let runtimeSkippedBySize = 0;

  if (total === 0) {
    return { fetchedFiles, failedFiles, runtimeSkippedBySize };
  }

  let nextIndex = 0;
  let completed = 0;
  const workerCount = Math.min(concurrency, total);

  const runWorker = async () => {
    while (nextIndex < total) {
      if (signal?.aborted) {
        throw new DOMException("Aborted", "AbortError");
      }

      const currentIndex = nextIndex;
      nextIndex += 1;
      const candidate = candidates[currentIndex];

      const result = await fetchSingleSourceFile({
        owner,
        repo,
        branch,
        filePath: candidate.path,
        maxFileSizeBytes,
        timeoutMs,
        signal,
      });

      completed += 1;

      if (result.ok) {
        fetchedFiles.push({
          path: candidate.path,
          extension: candidate.extension,
          size: candidate.size ?? result.code.length,
          code: result.code,
        });
      } else if (result.skippedBySize) {
        runtimeSkippedBySize += 1;
      } else {
        failedFiles.push({
          path: candidate.path,
          error: result.error,
        });
      }

      if (onProgress) {
        onProgress({
          phase: "fetching",
          completed,
          total,
          currentFile: candidate.path,
          failedCount: failedFiles.length,
        });
      }
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

  return {
    fetchedFiles,
    failedFiles,
    runtimeSkippedBySize,
  };
}
