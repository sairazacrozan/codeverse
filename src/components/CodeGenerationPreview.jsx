import { useMemo, useState } from "react";
import {
  Check,
  Code2,
  Copy,
  Diff,
  ExternalLink,
  FilePlus2,
  FilePenLine,
  ShieldAlert,
} from "lucide-react";
import { FileIcon } from "./FileIcon";
import { MarkdownMessage } from "./MarkdownMessage";
import { detectLanguageFromPath } from "../utils/codeIntelligence";
import { highlightCodeToLines } from "../utils/syntaxHighlight";
import { computeLineDiff } from "../utils/codeDiff";

export function CodeGenerationPreview({ result, onOpenFile }) {
  const isModify = result.mode === "modify";
  const [viewTab, setViewTab] = useState(isModify ? "diff" : "preview");
  const [copiedCode, setCopiedCode] = useState(false);

  const fileName = result.file_path.split("/").pop() || result.file_path;
  const languageInfo = useMemo(
    () => detectLanguageFromPath(result.file_path),
    [result.file_path]
  );

  const highlightedLines = useMemo(
    () => highlightCodeToLines(result.proposed_code || "", languageInfo.hljs),
    [result.proposed_code, languageInfo.hljs]
  );

  const diffData = useMemo(() => {
    if (!isModify) return null;
    return computeLineDiff(result.original_code || "", result.proposed_code || "");
  }, [isModify, result.original_code, result.proposed_code]);

  const handleCopyCode = async () => {
    if (!result.proposed_code) return;
    try {
      await navigator.clipboard.writeText(result.proposed_code);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      setCopiedCode(false);
    }
  };

  return (
    <div className="codegen-preview-card" aria-label="Generated Code Proposal">
      <div className="codegen-review-banner" role="note">
        <ShieldAlert size={15} />
        <span>
          <strong>Proposal Only — Not Applied:</strong> Review this generated code carefully and copy
          changes manually. CODEVERSE does not modify or push files to GitHub.
        </span>
      </div>

      <div className="codegen-preview-header">
        <div className="codegen-file-meta">
          <FileIcon name={fileName} type="file" size={18} />
          <div>
            <div className="codegen-title-badges">
              <span className={`codegen-mode-badge ${isModify ? "is-modify" : "is-create"}`}>
                {isModify ? <FilePenLine size={12} /> : <FilePlus2 size={12} />}
                {isModify ? "Modification Proposal" : "New File Proposal"}
              </span>
              <span className="repo-badge">{languageInfo.label}</span>
              {diffData && (
                <span className="codegen-diff-stats">
                  <span className="is-added">+{diffData.stats.added}</span>
                  <span className="is-removed">-{diffData.stats.removed}</span>
                  <span className="is-unchanged">{diffData.stats.unchanged} unchanged</span>
                </span>
              )}
            </div>
            <code className="codegen-file-path">{result.file_path}</code>
          </div>
        </div>

        <div className="codegen-preview-actions">
          {isModify && (
            <div className="codegen-tab-group" role="tablist" aria-label="Proposal view mode">
              <button
                type="button"
                role="tab"
                aria-selected={viewTab === "diff"}
                className={`codegen-tab-btn ${viewTab === "diff" ? "is-active" : ""}`}
                onClick={() => setViewTab("diff")}
              >
                <Diff size={13} />
                Before / After Diff
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewTab === "preview"}
                className={`codegen-tab-btn ${viewTab === "preview" ? "is-active" : ""}`}
                onClick={() => setViewTab("preview")}
              >
                <Code2 size={13} />
                Proposed Code
              </button>
            </div>
          )}

          {isModify && typeof onOpenFile === "function" && (
            <button
              type="button"
              className="explorer-action-btn"
              onClick={() => onOpenFile(result.file_path)}
              title="Open original file in Code Viewer"
            >
              <ExternalLink size={13} />
              Original
            </button>
          )}

          <button
            type="button"
            className="btn-secondary codegen-copy-btn"
            onClick={handleCopyCode}
          >
            {copiedCode ? <Check size={13} /> : <Copy size={13} />}
            {copiedCode ? "Copied" : "Copy code"}
          </button>
        </div>
      </div>

      {result.explanation && (
        <div className="codegen-explanation">
          <MarkdownMessage content={result.explanation} />
        </div>
      )}

      {isModify && viewTab === "diff" && diffData ? (
        <div className="codegen-diff-surface" role="region" aria-label="Before and after diff">
          {diffData.lines.map((row, idx) => (
            <div key={idx} className={`codegen-diff-row is-${row.type}`}>
              <span className="codegen-diff-linenum" aria-hidden="true">
                {row.oldLine ?? ""}
              </span>
              <span className="codegen-diff-linenum" aria-hidden="true">
                {row.newLine ?? ""}
              </span>
              <span className="codegen-diff-sign" aria-hidden="true">
                {row.type === "added" ? "+" : row.type === "removed" ? "-" : " "}
              </span>
              <code className="codegen-diff-code">{row.text || " "}</code>
            </div>
          ))}
        </div>
      ) : (
        <div className="codegen-code-surface" role="region" aria-label="Generated code preview">
          {highlightedLines.map((lineHtml, idx) => (
            <div className="code-line-row" key={idx}>
              <span className="code-line-num" aria-hidden="true">
                {idx + 1}
              </span>
              <code
                className="code-line-content hljs"
                dangerouslySetInnerHTML={{ __html: lineHtml || " " }}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
