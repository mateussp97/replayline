"use client";

import { useMemo } from "react";
import { HorizonChart, type HorizonInterval, type HorizonSeries } from "@/components/arc/blocks/horizon-chart/horizon-chart";
import { formatCount, formatDay, formatDuration, formatMoment, formatShortClock, plural } from "@/lib/format/format";
import { toolLabel } from "@/lib/parser/describe-tool";
import type { ActivityData } from "@/lib/session/session-types";
import styles from "./overview.module.css";

const TICKS = 4;
const DAY = 24 * 3_600_000;
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

export function ActivityChart({ activity, onSelect }: { activity: ActivityData; onSelect: (time: number) => void }) {
  const { series, intervals, ticks } = useMemo(() => {
    const first = activity.starts[0] ?? 0;
    const long = (activity.starts.at(-1) ?? 0) - first > DAY;
    const label = long ? formatDay : formatShortClock;
    return {
      series: activity.rows.map((row): HorizonSeries => ({
        id: row.id,
        name: row.unit === "calls" ? toolLabel(row.name) : row.name,
        values: row.values,
        danger: row.unit === "errors",
        format: value => (value === 0 ? "0" : formatCount(value)),
        total: formatCount(sum(row.values)),
      })),
      intervals: activity.starts.map((start): HorizonInterval => ({ short: label(start), long: formatMoment(start) })),
      ticks: Array.from({ length: TICKS }, (_, index) => {
        const at = Math.round((index / TICKS) * activity.starts.length);
        return { index: at, label: label(activity.starts[at] ?? first) };
      }).filter((tick, index, all) => index === 0 || tick.label !== all[index - 1]?.label),
    };
  }, [activity]);

  if (!series.length) return null;
  return (
    <div className={styles.section}>
      <HorizonChart title="Activity" series={series} intervals={intervals} ticks={ticks} onSelect={index => { const start = activity.starts[index]; if (start !== undefined) onSelect(start); }} />
      <p className={styles.caption}>
        Each column is {formatDuration(activity.intervalMs)} of active time, and darker means busier for that row. Pauses over 5 minutes are cut. Choose a moment to see its steps.
        <span className="visually-hidden"> {series.map(row => `${row.name}: ${row.total}`).join(", ")}. {plural(intervals.length, "interval")}.</span>
      </p>
    </div>
  );
}
