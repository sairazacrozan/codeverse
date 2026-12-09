const GITHUB_API_BASE = "https://api.github.com";

const GITHUB_HEADERS = {
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
};

export class GitHubApiError extends Error {
  constructor(code, message, { status = null, details = null, rateLimitReset = null } = {}) {
    super(message);
    this.name = "GitHubApiError";
    this.code = code;
    this.status = status;
    this.details = details;
    this.rateLimitReset = rateLimitReset;
  }
}

/**
 * Fetch repository details, languages, and recursive file tree from the public GitHub REST API.
 */
export async function analyzeGitHubRepository(owner, repo, { signal } = {}) {
  const encodedOwner = encodeURIComponent(owner);
  const encodedRepo = encodeURIComponent(repo);
  const repoEndpoint = `${GITHUB_API_BASE}/repos/${encodedOwner}/${encodedRepo}`;

  const repoData = await fetchGitHubJson(repoEndpoint, {
    signal,
    context: "repository",
    owner,
    repo,
  });

  if (repoData.private) {
    throw new GitHubApiError(
      "PRIVATE_REPO",
      "This repository is private and cannot be analyzed without authentication.",
      { status: 403 }
    );
  }

  const defaultBranch = repoData.default_branch;
  const languagesEndpoint = `${repoEndpoint}/languages`;

  let treeData = { tree: [], truncated: false };
  let isEmpty = repoData.size === 0 || !defaultBranch;
  let languagesRaw = {};

  if (!isEmpty) {
    const treeEndpoint = `${repoEndpoint}/git/trees/${encodeURIComponent(defaultBranch)}?recursive=1`;

    const [treeResult, languagesResult] = await Promise.allSettled([
      fetchGitHubJson(treeEndpoint, {
        signal,
        context: "tree",
        owner,
        repo,
      }),
      fetchGitHubJson(languagesEndpoint, {
        signal,
        context: "languages",
        owner,
        repo,
      }),
    ]);

    if (treeResult.status === "rejected") {
      const err = treeResult.reason;
      if (err instanceof GitHubApiError && err.code === "EMPTY_REPO") {
        isEmpty = true;
        treeData = { tree: [], truncated: false };
      } else {
        throw err;
      }
    } else {
      treeData = treeResult.value;
      if (!Array.isArray(treeData.tree) || treeData.tree.length === 0) {
        isEmpty = true;
      }
    }

    if (languagesResult.status === "fulfilled") {
      languagesRaw = languagesResult.value || {};
    } else if (
      languagesResult.reason instanceof GitHubApiError &&
      languagesResult.reason.code === "RATE_LIMIT"
    ) {
      throw languagesResult.reason;
    }
  }

  const languages = normalizeLanguages(languagesRaw, repoData.language);

  return {
    repository: {
      id: repoData.id,
      name: repoData.name,
      fullName: repoData.full_name,
      owner: repoData.owner?.login ?? owner,
      ownerAvatar: repoData.owner?.avatar_url ?? "",
      description: repoData.description ?? "",
      stars: repoData.stargazers_count ?? 0,
      forks: repoData.forks_count ?? 0,
      openIssues: repoData.open_issues_count ?? 0,
      primaryLanguage: repoData.language ?? (languages[0]?.name || null),
      defaultBranch: defaultBranch || "main",
      visibility: repoData.visibility || (repoData.private ? "private" : "public"),
      updatedAt: repoData.pushed_at || repoData.updated_at || null,
      htmlUrl: repoData.html_url || `https://github.com/${owner}/${repo}`,
    },
    languages,
    treeItems: Array.isArray(treeData.tree) ? treeData.tree : [],
    truncated: Boolean(treeData.truncated),
    isEmpty,
  };
}

async function fetchGitHubJson(url, { signal, context, owner, repo }) {
  let response;
  try {
    response = await fetch(url, {
      method: "GET",
      headers: GITHUB_HEADERS,
      signal,
    });
  } catch (error) {
    if (error?.name === "AbortError") {
      throw error;
    }

    throw new GitHubApiError(
      "NETWORK_ERROR",
      "Unable to reach the GitHub API. Check your internet connection and try again.",
      { details: error?.message || null }
    );
  }

  if (response.ok) {
    return response.json();
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  const apiMessage = payload?.message || "";
  const rateRemaining = response.headers.get("x-ratelimit-remaining");
  const rateResetHeader = response.headers.get("x-ratelimit-reset");
  const rateLimitReset = rateResetHeader ? Number(rateResetHeader) * 1000 : null;

  if (
    response.status === 429 ||
    (response.status === 403 &&
      (rateRemaining === "0" || /rate limit/i.test(apiMessage)))
  ) {
    const resetText = formatRateReset(rateLimitReset);
    throw new GitHubApiError(
      "RATE_LIMIT",
      `GitHub API rate limit exceeded for unauthenticated requests.${resetText ? ` Limit resets around ${resetText}.` : " Please wait a little while and try again."}`,
      { status: response.status, details: apiMessage, rateLimitReset }
    );
  }

  if (response.status === 409 || /git repository is empty/i.test(apiMessage)) {
    throw new GitHubApiError(
      "EMPTY_REPO",
      "This repository is empty and has no committed files yet.",
      { status: response.status, details: apiMessage }
    );
  }

  if (response.status === 404) {
    if (context === "repository") {
      throw new GitHubApiError(
        "NOT_FOUND",
        `Repository "${owner}/${repo}" was not found. It may not exist, or it may be a private repository (private repositories require authentication and cannot be accessed here).`,
        { status: 404, details: apiMessage }
      );
    }

    throw new GitHubApiError(
      "NOT_FOUND",
      `Could not load repository ${context} for "${owner}/${repo}".`,
      { status: 404, details: apiMessage }
    );
  }

  if (response.status === 401 || response.status === 403) {
    throw new GitHubApiError(
      "PRIVATE_OR_FORBIDDEN",
      `Access to "${owner}/${repo}" was denied by GitHub (${response.status}). Private or restricted repositories require authentication and are not supported here.`,
      { status: response.status, details: apiMessage }
    );
  }

  throw new GitHubApiError(
    "API_ERROR",
    apiMessage
      ? `GitHub API error (${response.status}): ${apiMessage}`
      : `GitHub API returned an unexpected status (${response.status}).`,
    { status: response.status, details: apiMessage }
  );
}

function normalizeLanguages(languagesMap, fallbackPrimary) {
  const entries = Object.entries(languagesMap || {}).filter(
    ([, bytes]) => typeof bytes === "number" && bytes > 0
  );

  if (entries.length === 0) {
    return fallbackPrimary
      ? [{ name: fallbackPrimary, bytes: 0, percentage: 100 }]
      : [];
  }

  const totalBytes = entries.reduce((sum, [, bytes]) => sum + bytes, 0);

  return entries
    .sort(([, a], [, b]) => b - a)
    .map(([name, bytes]) => ({
      name,
      bytes,
      percentage: totalBytes > 0 ? Math.round((bytes / totalBytes) * 1000) / 10 : 0,
    }));
}

function formatRateReset(timestampMs) {
  if (!timestampMs || Number.isNaN(timestampMs)) return "";
  try {
    return new Date(timestampMs).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}
