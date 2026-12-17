"use client";

import { useMemo, useState, type CSSProperties } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Button } from "@/components/arc/button/button";
import { motionTokens } from "@/components/arc/lib/motion-tokens";
import { formatCount, formatDuration, plural } from "@/lib/format/format";
import type { ActivityData, Lane } from "@/lib/session/session-types";
import styles from "./overview.module.css";

const FIRST = 10;
const TONES = 5;

/** Places a moment on the same axis as the activity chart, where idle time is cut. */
function placeOn(starts: number[], time: number): number {
  if (starts.length < 2) return 0;
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((starts[middle] ?? 0) <= time) low = middle;
    else high = middle - 1;
  }
  const start = starts[low] ?? 0;
  const next = starts[low + 1];
  const inside = next === undefined || next <= start ? 0 : Math.min(1, Math.max(0, (time - start) / (next - start)));
  return (low + inside) / starts.length;
}

export function LaneMap({ lanes, activity, onOpen }: { lanes: Lane[]; activity: ActivityData; onOpen: (lane: Lane) => void }) {
  const reduced = useReducedMotion();
  const [all, setAll] = useState(false);
  const placed = useMemo(() => lanes
    .map((lane, index) => ({ lane, tone: index % TONES }))
    .filter(({ lane }) => lane.startedAt !== null)
    .sort((a, b) => (a.lane.startedAt ?? 0) - (b.lane.startedAt ?? 0))
    .map(({ lane, tone }) => {
      const left = placeOn(activity.starts, lane.startedAt ?? 0);
      const right = placeOn(activity.starts, lane.endedAt ?? lane.startedAt ?? 0);
      return { lane, tone, left, width: Math.max(right - left, 0.008) };
    }), [lanes, activity]);
  if (!placed.length) return null;
  const shown = all ? placed : placed.slice(0, FIRST);

  return (
    <section className={styles.section} aria-labelledby="lanes-heading">
      <h3 id="lanes-heading" className={styles.heading}>Subagents <span className={styles.count}>{lanes.length.toLocaleString("en-US")}</span></h3>
      <ol className={styles.lanes}>
        {shown.map(({ lane, tone, left, width }, index) => (
          <li key={lane.id}>
            <button type="button" className={styles.lane} onClick={() => onOpen(lane)}
              aria-label={`${lane.label}, ${plural(lane.stepCount, "step")}, ${formatCount(lane.tokens)} tokens${lane.errorCount ? `, ${plural(lane.errorCount, "error")}` : ""}. Show in the timeline`}>
              <span className={styles.laneName}>{lane.label}</span>
              <span className={styles.laneTrack}>
                <motion.span
                  className={styles.laneBar}
                  style={{ left: `${left * 100}%`, width: `${width * 100}%`, "--tone": `var(--lane-${tone})` } as CSSProperties}
                  initial={reduced ? false : { scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{ ...motionTokens.spring.smooth, delay: Math.min(index, 10) * 0.03 }}
                />
              </span>
              <span className={styles.laneFacts} data-failed={lane.errorCount > 0 || undefined}>
                {lane.errorCount ? plural(lane.errorCount, "error") : lane.startedAt !== null && lane.endedAt !== null ? formatDuration(lane.endedAt - lane.startedAt) : ""}
              </span>
            </button>
          </li>
        ))}
      </ol>
      {placed.length > shown.length && <Button variant="ghost" size="sm" onClick={() => setAll(true)}>Show all {plural(placed.length, "subagent")}</Button>}
    </section>
  );
}
