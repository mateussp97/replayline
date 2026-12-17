import { memo, type CSSProperties } from "react";
import { Bot, ChevronRight } from "lucide-react";
import { formatClock, formatCount, formatDuration, formatMoment, plural } from "@/lib/format/format";
import { toolLabel } from "@/lib/parser/describe-tool";
import type { Lane, Step } from "@/lib/session/session-types";
import { laneErrors, type TimelineRow } from "@/lib/session/timeline-rows";
import { StepIcon } from "./step-icon";
import styles from "./timeline.module.css";

const STATUS_WORDS: Record<Step["status"], string> = { ok: "", none: "", error: "failed", denied: "not allowed", unfinished: "no result" };

/** Durations span from milliseconds to hours, so the bar grows with the order of magnitude. */
const barShare = (ms: number) => Math.min(1, Math.max(0.04, Math.log10(Math.max(ms, 10) / 10) / Math.log10(60_000)));

function laneFacts(lanes: Lane[]): string {
  const steps = lanes.reduce((sum, lane) => sum + lane.stepCount, 0);
  const tokens = lanes.reduce((sum, lane) => sum + lane.tokens, 0);
  if (lanes.some(lane => lane.state === "pending")) return lanes.length === 1 ? "Reading" : plural(lanes.length, "subagent");
  return [lanes.length > 1 ? plural(lanes.length, "subagent") : "", plural(steps, "step"), `${formatCount(tokens)} tokens`].filter(Boolean).join(", ");
}

interface RowViewProps {
  row: TimelineRow;
  id: string;
  index: number;
  total: number;
  start: number;
  size: number;
  selected: boolean;
  /** Color index of every lane from the outside in. */
  rails: number[];
  onSelect: (row: TimelineRow) => void;
  onToggle: (row: TimelineRow) => void;
}

function Duration({ ms }: { ms: number | null }) {
  if (ms === null) return <span className={styles.duration} />;
  return (
    <span className={styles.duration}>
      <span className="visually-hidden">took </span>
      <span className={styles.bar} style={{ "--share": barShare(ms) } as CSSProperties} />
      {formatDuration(ms)}
    </span>
  );
}

export const TimelineRowView = memo(function TimelineRowView({ row, id, index, total, start, size, selected, rails, onSelect, onToggle }: RowViewProps) {
  const canOpen = row.type === "lane" || (row.type === "step" && row.lanes.length > 0);
  const expanded = canOpen ? row.expanded : undefined;
  const time = row.type === "step" ? row.step.startedAt : row.type === "lane" ? row.lane.startedAt : null;
  const errors = row.type === "lane" ? row.lane.errorCount : row.type === "step" ? laneErrors(row.lanes) : 0;
  const status = row.type === "step" ? row.step.status : row.type === "lane" && errors > 0 ? "inside" : "none";

  return (
    <div
      id={id}
      role="treeitem"
      className={styles.row}
      data-type={row.type}
      data-kind={row.type === "step" ? row.step.kind : undefined}
      data-status={status}
      data-quiet={(row.type === "step" && row.step.quiet) || undefined}
      aria-level={row.depth + 1}
      aria-posinset={index + 1}
      aria-setsize={total}
      aria-selected={selected}
      aria-expanded={expanded}
      style={{ height: size, transform: `translateY(${start}px)`, "--depth": row.depth } as CSSProperties}
      onClick={() => onSelect(row)}
      onDoubleClick={() => canOpen && onToggle(row)}
    >
      <span className={styles.time} aria-hidden="true">{time === null ? "" : formatClock(time)}</span>
      <span className={styles.rail} aria-hidden="true">
        {Array.from({ length: row.depth + 1 }, (_, level) => (
          <span key={level} className={styles.line} data-pause={row.type === "pause" && level === row.depth ? "" : undefined} style={{ "--level": level, "--tone": level === 0 ? "var(--border-strong)" : `var(--lane-${rails[level - 1] ?? 0})` } as CSSProperties} />
        ))}
        {(row.type === "step" || row.type === "lane") && <span className={styles.node}>{row.type === "step" ? <StepIcon step={row.step} /> : <Bot size={14} strokeWidth={1.75} aria-hidden="true" />}</span>}
      </span>
      {row.type === "pause" && <span className={styles.pause}>Paused for {formatDuration(row.ms)}, back {formatMoment(row.until)}</span>}
      {row.type === "note" && <span className={styles.pause}>{row.text}</span>}
      {(row.type === "step" || row.type === "lane") && (
        <span className={styles.body}>
          <span className={styles.name}>{row.type === "step" ? toolLabel(row.step.name) : row.lane.agentType}</span>
          <span className={styles.title}>{row.type === "step" ? row.step.title : row.lane.label}</span>
          {row.type === "step" && STATUS_WORDS[row.step.status] && <span className="visually-hidden">{STATUS_WORDS[row.step.status]}</span>}
          {canOpen && <span className="visually-hidden">{laneFacts(row.type === "lane" ? [row.lane] : row.lanes)}</span>}
          {canOpen && (
            <button type="button" tabIndex={-1} aria-hidden="true" className={styles.toggle} data-open={expanded || undefined} onClick={event => { event.stopPropagation(); onToggle(row); }}>
              <span className={styles.facts}>{laneFacts(row.type === "lane" ? [row.lane] : row.lanes)}</span>
              <ChevronRight size={14} strokeWidth={1.75} aria-hidden="true" />
            </button>
          )}
          {errors > 0 && <span className={styles.note} data-tone="danger">{plural(errors, "error")}</span>}
          {row.type === "step" && row.step.statusNote && <span className={styles.note} data-tone={row.step.status === "error" ? "danger" : "warning"}>{row.step.statusNote}</span>}
          <Duration ms={row.type === "step" ? row.step.durationMs : row.lane.startedAt !== null && row.lane.endedAt !== null ? row.lane.endedAt - row.lane.startedAt : null} />
        </span>
      )}
    </div>
  );
});
