export const MAX_VIEWER_FILE_SIZE_BYTES = 512 * 1024; // 512 KB
const VIEWER_TIMEOUT_MS = 12000;
const MAX_CACHE_ENTRIES = 50;

const BINARY_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "ico",
  "bmp",
  "avif",
  "tif",
  "tiff",
  "psd",
  "pdf",
  "zip",
  "tar",
  "gz",
  "tgz",
  "bz2",
  "xz",
  "7z",
  "rar",
  "woff",
  "woff2",
  "ttf",
  "eot",
  "otf",
  "mp4",
  "webm",
  "mov",
  "avi",
  "mkv",
  "mp3",
  "wav",
  "ogg",
  "flac",
  "exe",
  "dll",
  "so",
  "dylib",
  "bin",
  "dat",
  "wasm",
  "pyc",
  "pyo",
  "class",
  "jar",
  "war",
  "o",
  "a",
  "lib",
  "db",
  "sqlite",
  "sqlite3",
  "ds_store",
]);

const fileContentCache = new Map();

export class FileViewerError extends Error {
  constructor(code, message, { status = null, sizeBytes = null } = {}) {
    super(message);
    this.name = "FileViewerError";
    this.code = code;
    this.status = status;
    this.sizeBytes = sizeBytes;
  }
}

export function getFileExtension(filePath = "") {
  const fileName = filePath.split("/").pop() || "";
  const lower = fileName.toLowerCase();
  if (lower.startsWith(".") && lower.indexOf(".", 1) === -1) {
    return lower.slice(1);
  }
  const idx = lower.lastIndexOf(".");
  return idx === -1 ? "" : lower.slice(idx + 1);
}

export function isBinaryFilePath(filePath = "") {
  const ext = getFileExtension(filePath);
  return BINARY_EXTENSIONS.has(ext);
}

function hasBinaryBytes(text) {
  // Check first 4KB for null bytes or high proportion of non-printable control characters
  const sample = text.slice(0, 4096);
  let controlCount = 0;
  for (let i = 0; i < sample.length; i += 1) {
    const code = sample.charCodeAt(i);
    if (code === 0) return true;
    if (code < 32 && code !== 9 && code !== 10 && code !== 13) {
      controlCount += 1;
    }
  }
  return sample.length > 0 && controlCount / sample.length > 0.15;
}

function buildRawUrl(owner, repo, branch, filePath) {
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

export function buildGitHubBlobUrl(owner, repo, branch, filePath) {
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

  return `https://github.com/${encodedOwner}/${encodedRepo}/blob/${encodedBranch}/${encodedPath}`;
}

function setBoundedCache(key, value) {
  if (fileContentCache.has(key)) {
    fileContentCache.delete(key);
  }
  fileContentCache.set(key, value);
  if (fileContentCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = fileContentCache.keys().next().value;
    if (oldestKey) {
      fileContentCache.delete(oldestKey);
    }
  }
}

/**
 * Fetch a single file's text content from a public GitHub repository using raw.githubusercontent.com.
 * Blocks binary files and enforces file-size limits, request timeouts, and rate-limit error handling.
 */
export async function fetchRepositoryFileContent({
  owner,
  repo,
  branch,
  filePath,
  knownSize = null,
  maxFileSizeBytes = MAX_VIEWER_FILE_SIZE_BYTES,
  signal,
}) {
  if (!owner || !repo || !branch || !filePath) {
    throw new FileViewerError(
      "INVALID_REQUEST",
      "Missing repository or file path details."
    );
  }

  if (isBinaryFilePath(filePath)) {
    throw new FileViewerError(
      "BINARY_FILE",
      "Binary and media files cannot be rendered in the source code viewer."
    );
  }

  if (typeof knownSize === "number" && knownSize > maxFileSizeBytes) {
    throw new FileViewerError(
      "OVERSIZED_FILE",
      `This file (${Math.round(knownSize / 1024)} KB) exceeds the ${Math.round(
        maxFileSizeBytes / 1024
      )} KB inline viewer limit.`,
      { sizeBytes: knownSize }
    );
  }

  const cacheKey = `${owner}/${repo}@${branch}:${filePath}`;
  if (fileContentCache.has(cacheKey)) {
    return fileContentCache.get(cacheKey);
  }

  const url = buildRawUrl(owner, repo, branch, filePath);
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
  }, VIEWER_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: "GET",
      signal: requestController.signal,
    });

    if (!response.ok) {
      if (response.status === 429 || response.status === 403) {
        const remaining = response.headers.get("x-ratelimit-remaining");
        if (response.status === 429 || remaining === "0") {
          throw new FileViewerError(
            "RATE_LIMIT",
            "GitHub rate limit reached while loading file content. Please wait a moment and try again.",
            { status: response.status }
          );
        }
        throw new FileViewerError(
          "FORBIDDEN",
          "Access to this file was denied by GitHub.",
          { status: response.status }
        );
      }

      if (response.status === 404) {
        throw new FileViewerError(
          "NOT_FOUND",
          `Could not find "${filePath}" on branch "${branch}".`,
          { status: 404 }
        );
      }

      throw new FileViewerError(
        "FETCH_ERROR",
        `Failed to load file content (HTTP ${response.status}).`,
        { status: response.status }
      );
    }

    const contentLengthHeader = response.headers.get("content-length");
    if (contentLengthHeader) {
      const len = Number(contentLengthHeader);
      if (!Number.isNaN(len) && len > maxFileSizeBytes) {
        throw new FileViewerError(
          "OVERSIZED_FILE",
          `This file (${Math.round(len / 1024)} KB) exceeds the ${Math.round(
            maxFileSizeBytes / 1024
          )} KB inline viewer limit.`,
          { sizeBytes: len }
        );
      }
    }

    const content = await response.text();
    const byteLength = new TextEncoder().encode(content).length;

    if (byteLength > maxFileSizeBytes) {
      throw new FileViewerError(
        "OVERSIZED_FILE",
        `This file (${Math.round(byteLength / 1024)} KB) exceeds the ${Math.round(
          maxFileSizeBytes / 1024
        )} KB inline viewer limit.`,
        { sizeBytes: byteLength }
      );
    }

    if (hasBinaryBytes(content)) {
      throw new FileViewerError(
        "BINARY_FILE",
        "This file appears to contain binary data and cannot be displayed as source text."
      );
    }

    const result = {
      path: filePath,
      content,
      sizeBytes: typeof knownSize === "number" ? knownSize : byteLength,
      isEmpty: content.length === 0,
    };

    setBoundedCache(cacheKey, result);
    return result;
  } catch (error) {
    if (error instanceof FileViewerError || error?.name === "AbortError") {
      throw error;
    }

    throw new FileViewerError(
      "NETWORK_ERROR",
      timedOut
        ? `Timed out after ${Math.round(VIEWER_TIMEOUT_MS / 1000)}s while loading "${filePath}".`
        : "Network error while loading file contents from GitHub. Check your connection and try again."
    );
  } finally {
    clearTimeout(timerId);
    if (signal) {
      signal.removeEventListener("abort", onParentAbort);
    }
  }
}
