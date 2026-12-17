"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { motion, useReducedMotion } from "motion/react";
import SegmentedControl from "@/components/arc/segmented-control/segmented-control";
import { Button } from "@/components/arc/button/button";
import { motionTokens } from "@/components/arc/lib/motion-tokens";
import { changedSpans, pairRows, type SideBySideRow } from "@/lib/diff/line-diff";
import { plural } from "@/lib/format/format";
import { shortPath } from "@/lib/parser/describe-tool";
import type { DiffLine, FileDiff } from "@/lib/session/session-types";
import styles from "./diff-view.module.css";

type Layout = "split" | "unified";

const LAYOUTS = [{ value: "split", label: "Side by side" }, { value: "unified", label: "One column" }];
const FIRST_ROWS = 400;
const NARROW = "(max-width: 900px)";
const MARKS = { context: "", removed: "−", added: "+" } as const;

const watchNarrow = (onChange: () => void) => {
  const query = matchMedia(NARROW);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};

function LineText({ line, other }: { line: DiffLine; other: DiffLine | null }) {
  if (line.kind === "context" || !other || other.kind === "context") return <>{line.text || " "}</>;
  return <>{changedSpans(line.text, other.text).map((span, index) => (span.changed ? <mark key={index} className={styles.changed}>{span.text}</mark> : span.text))}</>;
}

interface CellProps {
  line: DiffLine | null;
  other: DiffLine | null;
  side: "old" | "new";
  order: number;
  animated: boolean;
}

/** One side of a row. A changed line wipes in from its edge, removed lines first, so the edit reads in the order it happened. */
function Cell({ line, other, side, order, animated }: CellProps) {
  if (!line) return <div className={styles.cell} data-kind="none" aria-hidden="true" />;
  const number = side === "old" ? line.oldNumber : line.newNumber;
  const wipes = animated && line.kind !== "context";
  return (
    <div className={styles.cell} data-kind={line.kind}>
      {line.kind !== "context" && (
        <motion.span
          className={styles.tint}
          aria-hidden="true"
          initial={wipes ? { scaleX: 0 } : false}
          animate={{ scaleX: 1 }}
          transition={{ ...motionTokens.spring.smooth, delay: Math.min(order, 14) * 0.018 + (line.kind === "added" ? 0.09 : 0) }}
        />
      )}
      <span className={styles.number}>{number ?? ""}</span>
      <span className={styles.mark} aria-hidden="true">{MARKS[line.kind]}</span>
      <code className={styles.code}>
        {line.kind !== "context" && <span className="visually-hidden">{line.kind === "removed" ? "Removed: " : "Added: "}</span>}
        <LineText line={line} other={other} />
      </code>
    </div>
  );
}

const toUnified = (rows: SideBySideRow[]): { line: DiffLine; other: DiffLine | null }[] => {
  const lines: { line: DiffLine; other: DiffLine | null }[] = [];
  let added: { line: DiffLine; other: DiffLine | null }[] = [];
  for (const { left, right } of rows) {
    if (left?.kind === "context") {
      lines.push(...added, { line: left, other: null });
      added = [];
      continue;
    }
    if (left) lines.push({ line: left, other: right });
    if (right) added.push({ line: right, other: left });
  }
  return [...lines, ...added];
};

function FileDiffView({ diff, layout }: { diff: FileDiff; layout: Layout }) {
  const reduced = useReducedMotion();
  const [all, setAll] = useState(false);
  const hunks = useMemo(() => diff.hunks.map(hunk => pairRows(hunk.lines)), [diff]);
  const total = hunks.reduce((sum, rows) => sum + rows.length, 0);
  const limit = all ? Infinity : FIRST_ROWS;
  const starts = hunks.map((_, index) => hunks.slice(0, index).reduce((sum, rows) => sum + rows.length, 0));

  return (
    <figure className={styles.file}>
      <figcaption className={styles.caption}>
        <span className={styles.path} title={diff.path}>{shortPath(diff.path) || "File"}</span>
        <span className={styles.added}>+{diff.added}</span>
        <span className={styles.removed}>−{diff.removed}</span>
      </figcaption>
      <div className={styles.lines} data-layout={layout} tabIndex={0} role="group" aria-label={`Changes in ${shortPath(diff.path) || "the file"}`}>
        {hunks.map((rows, hunkIndex) => {
          const start = starts[hunkIndex] ?? 0;
          const visible = rows.slice(0, Math.max(0, limit - start));
          if (!visible.length) return null;
          return (
            <div key={hunkIndex} className={styles.hunk}>
              {layout === "split"
                ? visible.map((row, index) => (
                    <div key={index} className={styles.pair}>
                      <Cell line={row.left} other={row.right} side="old" order={start + index} animated={!reduced} />
                      <Cell line={row.right} other={row.left} side="new" order={start + index} animated={!reduced} />
                    </div>
                  ))
                : toUnified(visible).map(({ line, other }, index) => <Cell key={index} line={line} other={other} side={line.kind === "removed" ? "old" : "new"} order={start + index} animated={!reduced} />)}
            </div>
          );
        })}
      </div>
      {total > limit && <Button variant="ghost" size="sm" onClick={() => setAll(true)}>Show all {plural(total, "row")}</Button>}
      {!diff.hasFileLines && <p className={styles.footnote}>The session kept only the text that changed, so line numbers start at 1.</p>}
    </figure>
  );
}

export function DiffView({ diffs }: { diffs: FileDiff[] }) {
  const narrow = useSyncExternalStore(watchNarrow, () => matchMedia(NARROW).matches, () => false);
  const [chosen, setChosen] = useState<Layout | null>(null);
  const layout = chosen ?? (narrow ? "unified" : "split");
  return (
    <div className={styles.root}>
      <SegmentedControl label="Diff layout" options={LAYOUTS} value={layout} onValueChange={value => setChosen(value === "split" ? "split" : "unified")} />
      {diffs.map((diff, index) => <FileDiffView key={`${diff.path}:${index}`} diff={diff} layout={layout} />)}
    </div>
  );
}
