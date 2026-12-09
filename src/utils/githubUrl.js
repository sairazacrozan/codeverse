const OWNER_REGEX = /^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$/;
const REPO_REGEX = /^[a-zA-Z0-9._-]+$/;

/**
 * Validate and extract the GitHub repository owner and name from user input.
 * Accepts standard https://github.com/owner/repo URLs, with optional trailing
 * slashes or .git suffixes, while rejecting empty inputs and external domains.
 */
export function parseGitHubRepoUrl(rawInput) {
  const trimmed = typeof rawInput === "string" ? rawInput.trim() : "";

  if (!trimmed) {
    return {
      valid: false,
      error: "Please enter a GitHub repository URL to analyze.",
    };
  }

  let candidate = trimmed;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate)) {
    if (/^(www\.)?github\.com\//i.test(candidate)) {
      candidate = `https://${candidate}`;
    } else {
      return {
        valid: false,
        error:
          "Please enter a full GitHub URL (for example, https://github.com/facebook/react).",
      };
    }
  }

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      valid: false,
      error: "That does not look like a valid URL. Use https://github.com/owner/repository.",
    };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return {
      valid: false,
      error: "Only http:// or https:// GitHub repository URLs are supported.",
    };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (hostname !== "github.com" && hostname !== "www.github.com") {
    return {
      valid: false,
      error: "Only github.com repository URLs are supported. External URLs are not allowed.",
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      error: "Please provide a public GitHub repository URL without embedded credentials.",
    };
  }

  const segments = parsed.pathname
    .split("/")
    .map((segment) => segment.trim())
    .filter(Boolean);

  if (segments.length !== 2) {
    return {
      valid: false,
      error:
        "Please enter a direct repository URL in the format https://github.com/owner/repository.",
    };
  }

  const [rawOwner, rawRepo] = segments;
  const owner = decodeSafe(rawOwner);
  let repo = decodeSafe(rawRepo).replace(/\.git$/i, "");

  if (!owner || !repo || repo === "." || repo === "..") {
    return {
      valid: false,
      error: "Could not determine both the repository owner and name from that URL.",
    };
  }

  if (!OWNER_REGEX.test(owner) || !REPO_REGEX.test(repo)) {
    return {
      valid: false,
      error: "The repository owner or name contains invalid GitHub characters.",
    };
  }

  return {
    valid: true,
    owner,
    repo,
    normalizedUrl: `https://github.com/${owner}/${repo}`,
  };
}

function decodeSafe(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return "";
  }
}
