import { memo } from "react";
import { Handle, Position } from "@xyflow/react";
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, Package } from "lucide-react";
import { FileIcon } from "./FileIcon";

function getDirectoryHint(filePath = "") {
  const idx = filePath.lastIndexOf("/");
  if (idx === -1) return "/";
  const dir = filePath.slice(0, idx);
  return dir.length > 32 ? `.../${dir.slice(-29)}` : dir;
}

export const GraphFileNode = memo(function GraphFileNode({
  data,
  targetPosition = Position.Top,
  sourcePosition = Position.Bottom,
}) {
  const stateClasses = [
    "arch-node",
    "arch-file-node",
    data.isImportant ? "is-important" : "",
    data.highlightRole === "selected" ? "is-selected" : "",
    data.highlightRole === "dependency" ? "is-dependency" : "",
    data.highlightRole === "dependent" ? "is-dependent" : "",
    data.highlightRole === "cycle" || data.cycleHighlighted ? "is-cycle" : "",
    data.isDimmed ? "is-dimmed" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={stateClasses}>
      <Handle type="target" position={targetPosition} className="arch-handle" />

      <div className="arch-node-top">
        <FileIcon name={data.fileName} type="file" size={17} />
        <span className="arch-node-title" title={data.filePath}>
          {data.fileName}
        </span>
        {data.inCycle && (
          <span className="arch-cycle-dot" title="Part of a circular dependency">
            <AlertTriangle size={12} />
          </span>
        )}
      </div>

      <div className="arch-node-dir" title={data.filePath}>
        {getDirectoryHint(data.filePath)}
      </div>

      <div className="arch-node-footer">
        <span className="arch-type-chip">{data.fileType}</span>
        <div className="arch-node-counts">
          <span className="arch-count-in" title="Incoming dependencies">
            <ArrowDownLeft size={12} /> {data.incomingCount}
          </span>
          <span className="arch-count-out" title="Outgoing dependencies">
            <ArrowUpRight size={12} /> {data.outgoingCount}
          </span>
        </div>
      </div>

      <Handle type="source" position={sourcePosition} className="arch-handle" />
    </div>
  );
});

export const GraphExternalPackageNode = memo(function GraphExternalPackageNode({
  data,
  targetPosition = Position.Top,
  sourcePosition = Position.Bottom,
}) {
  const stateClasses = [
    "arch-node",
    "arch-pkg-node",
    data.highlightRole === "selected" ? "is-selected" : "",
    data.highlightRole === "dependency" ? "is-dependency" : "",
    data.isDimmed ? "is-dimmed" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={stateClasses}>
      <Handle type="target" position={targetPosition} className="arch-handle" />

      <div className="arch-node-top">
        <Package size={15} className="arch-pkg-icon" />
        <span className="arch-node-title" title={data.fileName}>
          {data.fileName}
        </span>
      </div>

      <div className="arch-node-footer">
        <span className="arch-type-chip is-external">external pkg</span>
        <div className="arch-node-counts">
          <span title="Imported by files">
            <ArrowDownLeft size={11} /> {data.incomingCount}
          </span>
        </div>
      </div>

      <Handle type="source" position={sourcePosition} className="arch-handle" />
    </div>
  );
});
