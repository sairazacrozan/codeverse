function splitNormalizedLines(text = "") {
  if (!text) return [];
  const normalized = text.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  return lines;
}

/**
 * Compute a readable line-by-line before/after diff using LCS on bounded inputs
 * with a linear fallback for very large line counts.
 */
export function computeLineDiff(originalText = "", proposedText = "") {
  const oldLines = splitNormalizedLines(originalText);
  const newLines = splitNormalizedLines(proposedText);

  let prefix = 0;
  while (
    prefix < oldLines.length &&
    prefix < newLines.length &&
    oldLines[prefix] === newLines[prefix]
  ) {
    prefix += 1;
  }

  let oldSuffix = oldLines.length - 1;
  let newSuffix = newLines.length - 1;
  while (
    oldSuffix >= prefix &&
    newSuffix >= prefix &&
    oldLines[oldSuffix] === newLines[newSuffix]
  ) {
    oldSuffix -= 1;
    newSuffix -= 1;
  }

  const diffRows = [];
  for (let i = 0; i < prefix; i += 1) {
    diffRows.push({
      type: "context",
      oldLine: i + 1,
      newLine: i + 1,
      text: oldLines[i],
    });
  }

  const midOld = oldLines.slice(prefix, oldSuffix + 1);
  const midNew = newLines.slice(prefix, newSuffix + 1);
  const m = midOld.length;
  const n = midNew.length;

  if (m * n <= 250000) {
    const dp = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));
    for (let i = m - 1; i >= 0; i -= 1) {
      for (let j = n - 1; j >= 0; j -= 1) {
        if (midOld[i] === midNew[j]) {
          dp[i][j] = dp[i + 1][j + 1] + 1;
        } else {
          dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < m && j < n) {
      if (midOld[i] === midNew[j]) {
        diffRows.push({
          type: "context",
          oldLine: prefix + i + 1,
          newLine: prefix + j + 1,
          text: midOld[i],
        });
        i += 1;
        j += 1;
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        diffRows.push({
          type: "removed",
          oldLine: prefix + i + 1,
          newLine: null,
          text: midOld[i],
        });
        i += 1;
      } else {
        diffRows.push({
          type: "added",
          oldLine: null,
          newLine: prefix + j + 1,
          text: midNew[j],
        });
        j += 1;
      }
    }

    while (i < m) {
      diffRows.push({
        type: "removed",
        oldLine: prefix + i + 1,
        newLine: null,
        text: midOld[i],
      });
      i += 1;
    }
    while (j < n) {
      diffRows.push({
        type: "added",
        oldLine: null,
        newLine: prefix + j + 1,
        text: midNew[j],
      });
      j += 1;
    }
  } else {
    for (let i = 0; i < m; i += 1) {
      diffRows.push({
        type: "removed",
        oldLine: prefix + i + 1,
        newLine: null,
        text: midOld[i],
      });
    }
    for (let j = 0; j < n; j += 1) {
      diffRows.push({
        type: "added",
        oldLine: null,
        newLine: prefix + j + 1,
        text: midNew[j],
      });
    }
  }

  for (let offset = 1; oldSuffix + offset < oldLines.length; offset += 1) {
    diffRows.push({
      type: "context",
      oldLine: oldSuffix + offset + 1,
      newLine: newSuffix + offset + 1,
      text: oldLines[oldSuffix + offset],
    });
  }

  let added = 0;
  let removed = 0;
  let unchanged = 0;
  for (const row of diffRows) {
    if (row.type === "added") added += 1;
    else if (row.type === "removed") removed += 1;
    else unchanged += 1;
  }

  return {
    lines: diffRows,
    stats: { added, removed, unchanged },
  };
}
