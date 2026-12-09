import hljs from "highlight.js/lib/core";
import javascript from "highlight.js/lib/languages/javascript";
import typescript from "highlight.js/lib/languages/typescript";
import python from "highlight.js/lib/languages/python";
import java from "highlight.js/lib/languages/java";
import c from "highlight.js/lib/languages/c";
import cpp from "highlight.js/lib/languages/cpp";
import xml from "highlight.js/lib/languages/xml";
import css from "highlight.js/lib/languages/css";
import json from "highlight.js/lib/languages/json";
import markdown from "highlight.js/lib/languages/markdown";
import sql from "highlight.js/lib/languages/sql";
import yaml from "highlight.js/lib/languages/yaml";

hljs.registerLanguage("javascript", javascript);
hljs.registerLanguage("typescript", typescript);
hljs.registerLanguage("python", python);
hljs.registerLanguage("java", java);
hljs.registerLanguage("c", c);
hljs.registerLanguage("cpp", cpp);
hljs.registerLanguage("xml", xml);
hljs.registerLanguage("css", css);
hljs.registerLanguage("json", json);
hljs.registerLanguage("markdown", markdown);
hljs.registerLanguage("sql", sql);
hljs.registerLanguage("yaml", yaml);

export function escapeHtml(str = "") {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Split highlight.js HTML across newlines while balancing open <span> tags per line.
 */
function splitHighlightedHtmlIntoLines(html) {
  const rawLines = html.split("\n");
  const openTagStack = [];
  const balancedLines = [];

  const tagRegex = /<\/?span(?:\s+[^>]*)?>/gi;

  for (const rawLine of rawLines) {
    const prefix = openTagStack.join("");

    tagRegex.lastIndex = 0;
    let match;
    while ((match = tagRegex.exec(rawLine)) !== null) {
      const tag = match[0];
      if (tag.startsWith("</")) {
        openTagStack.pop();
      } else {
        openTagStack.push(tag);
      }
    }

    const suffix = "</span>".repeat(openTagStack.length);
    balancedLines.push(`${prefix}${rawLine}${suffix}`);
  }

  return balancedLines;
}

/**
 * Highlight source code with highlight.js and return an array of self-contained HTML lines.
 */
export function highlightCodeToLines(code = "", language = "plaintext") {
  const normalized = code.replace(/\r\n?/g, "\n");
  if (!normalized) return [""];

  if (!language || language === "plaintext" || !hljs.getLanguage(language)) {
    return normalized.split("\n").map((line) => escapeHtml(line));
  }

  try {
    const { value } = hljs.highlight(normalized, {
      language,
      ignoreIllegals: true,
    });
    return splitHighlightedHtmlIntoLines(value);
  } catch {
    return normalized.split("\n").map((line) => escapeHtml(line));
  }
}

/**
 * Locate all occurrences of `query` in `code` with line and column coordinates.
 */
export function findCodeMatches(code = "", query = "", { caseSensitive = false } = {}) {
  if (!query) {
    return { matches: [], matchesByLine: new Map() };
  }

  const normalized = code.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const needle = caseSensitive ? query : query.toLowerCase();
  const matches = [];
  const matchesByLine = new Map();

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx += 1) {
    const line = lines[lineIdx];
    const haystack = caseSensitive ? line : line.toLowerCase();
    let searchFrom = 0;

    while (searchFrom <= haystack.length - needle.length) {
      const foundCol = haystack.indexOf(needle, searchFrom);
      if (foundCol === -1) break;

      const matchObj = {
        globalIndex: matches.length,
        lineIndex: lineIdx,
        lineNumber: lineIdx + 1,
        startCol: foundCol,
        endCol: foundCol + needle.length,
      };

      matches.push(matchObj);
      if (!matchesByLine.has(lineIdx)) {
        matchesByLine.set(lineIdx, []);
      }
      matchesByLine.get(lineIdx).push(matchObj);
      searchFrom = foundCol + Math.max(1, needle.length);
    }
  }

  return { matches, matchesByLine };
}

function readEntityToken(str, startIdx) {
  const semiIdx = str.indexOf(";", startIdx);
  if (semiIdx === -1 || semiIdx - startIdx > 10) {
    return { htmlToken: str[startIdx], rawLength: 1, advance: 1 };
  }
  const entity = str.slice(startIdx, semiIdx + 1);
  if (
    entity === "&amp;" ||
    entity === "&lt;" ||
    entity === "&gt;" ||
    entity === "&quot;" ||
    entity === "&#39;" ||
    entity === "&#x27;" ||
    entity === "&#x2F;" ||
    /^&#\d+;$/.test(entity) ||
    /^&#x[0-9a-fA-F]+;$/.test(entity)
  ) {
    return { htmlToken: entity, rawLength: 1, advance: entity.length };
  }
  return { htmlToken: str[startIdx], rawLength: 1, advance: 1 };
}

/**
 * Overlay <mark> search highlights onto a single balanced HTML line without breaking span tags.
 */
export function applySearchMarksToHtmlLine(
  lineHtml,
  lineMatches = [],
  activeGlobalMatchIndex = -1
) {
  if (!lineMatches || lineMatches.length === 0) {
    return lineHtml;
  }

  let out = "";
  let i = 0;
  let col = 0;
  let matchPtr = 0;
  let activeMarkOpen = null;

  while (i < lineHtml.length) {
    if (lineHtml[i] === "<") {
      const closeIdx = lineHtml.indexOf(">", i);
      if (closeIdx !== -1) {
        if (activeMarkOpen !== null) {
          out += "</mark>";
        }
        out += lineHtml.slice(i, closeIdx + 1);
        if (activeMarkOpen !== null) {
          const cls =
            activeMarkOpen.globalIndex === activeGlobalMatchIndex
              ? "code-search-match is-active"
              : "code-search-match";
          out += `<mark class="${cls}">`;
        }
        i = closeIdx + 1;
        continue;
      }
    }

    while (matchPtr < lineMatches.length && col >= lineMatches[matchPtr].endCol) {
      if (activeMarkOpen === lineMatches[matchPtr]) {
        out += "</mark>";
        activeMarkOpen = null;
      }
      matchPtr += 1;
    }

    if (
      matchPtr < lineMatches.length &&
      col >= lineMatches[matchPtr].startCol &&
      col < lineMatches[matchPtr].endCol &&
      activeMarkOpen === null
    ) {
      activeMarkOpen = lineMatches[matchPtr];
      const cls =
        activeMarkOpen.globalIndex === activeGlobalMatchIndex
          ? "code-search-match is-active"
          : "code-search-match";
      out += `<mark class="${cls}" data-match-idx="${activeMarkOpen.globalIndex}">`;
    }

    if (lineHtml[i] === "&") {
      const token = readEntityToken(lineHtml, i);
      out += token.htmlToken;
      col += token.rawLength;
      i += token.advance;
    } else {
      out += lineHtml[i];
      col += 1;
      i += 1;
    }

    if (activeMarkOpen !== null && col >= activeMarkOpen.endCol) {
      out += "</mark>";
      activeMarkOpen = null;
      matchPtr += 1;
    }
  }

  if (activeMarkOpen !== null) {
    out += "</mark>";
  }

  return out;
}
