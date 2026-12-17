/*
 * Arc Pro. Copyright (c) Elia Kuratli, https://uiarc.dev. Licensed source, not covered by this project's MIT license.
 * Adapted for Replayline: rows read as a share of their own peak instead of a distance from a baseline, the columns are
 * intervals of a session instead of days, and choosing an interval reports it.
 */
"use client";

import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { animate, motion, useMotionValue, useReducedMotion, useTransform, type Transition } from "motion/react";
import { motionTokens } from "../../lib/motion-tokens";
import styles from "./horizon-chart.module.css";

export interface HorizonSeries {
  id: string;
  name: string;
  /** One value per interval, from zero up. */
  values: number[];
  /** Draws the row in the danger color. */
  danger?: boolean;
  /** Formats one value for the readout. */
  format: (value: number) => string;
  /** What the row shows while nothing is selected. */
  total: string;
}

export interface HorizonInterval {
  /** Label on the axis. */
  short: string;
  /** Full label for the readout and screen readers. */
  long: string;
}

export interface HorizonChartProps {
  title: string;
  series: HorizonSeries[];
  intervals: HorizonInterval[];
  ticks: { index: number; label: string }[];
  /** Called when a person clicks an interval or presses Enter on it. */
  onSelect?: (index: number) => void;
  className?: string;
}

const { spring } = motionTokens;
/** The crosshair trails the pointer by a short beat and lands exactly on the interval it reports. */
const follow: Transition = { ...spring.snappy };
/** The columns rise once, when the numbers first arrive. */
const rise: Transition = { ...spring.smooth, visualDuration: .6 };

/** Each row folds into three bands. A layer adds the same opacity, so the busiest moments read darkest. */
const layers = [0, 1, 2] as const;
const bands = layers.length;
const layerAlpha = (1 - Math.pow(1 - .92, 1 / bands)).toFixed(4);

/** One column per interval, in a unit box: x is the interval index, y runs from 0 to -1. Counts are not a curve, so nothing is drawn between them. */
function columnsPath(values: number[]): string {
  const peak = Math.max(...values, 0);
  if (values.length === 0 || peak === 0) return "";
  let d = "M0,0";
  values.forEach((value, i) => {
    const y = value === 0 ? 0 : -Math.round((value / peak) * 10000) / 10000;
    d += `V${y}H${i + 1}`;
  });
  return `${d}V0Z`;
}

export function HorizonChart({ title, series, intervals, ticks, onSelect, className }: HorizonChartProps) {
  const id = useId();
  const reduce = useReducedMotion();
  const [announcement, setAnnouncement] = useState("");
  const count = Math.max(1, intervals.length);
  const last = count - 1;
  const rows = useMemo(() => series.map(item => ({ ...item, path: columnsPath(item.values) })), [series]);

  /* Crosshair: changes write straight to the DOM, so scrubbing never renders React. */
  const current = useRef<number | null>(null);
  const valueNodes = useRef(new Map<string, HTMLSpanElement>());
  const dateNode = useRef<HTMLSpanElement>(null);
  const crossNode = useRef<HTMLDivElement>(null);
  const hitNode = useRef<HTMLDivElement>(null);
  const crossX = useMotionValue(0);
  const crossLeft = useTransform(crossX, value => `${value}%`);
  const crossAnimation = useRef<ReturnType<typeof animate> | null>(null);

  const write = (index: number | null) => {
    for (const row of rows) {
      const node = valueNodes.current.get(row.id);
      if (node) node.textContent = index === null ? row.total : row.format(row.values[index] ?? 0);
    }
    if (dateNode.current) dateNode.current.textContent = index === null ? "Whole session" : intervals[index]?.long ?? "";
  };
  const show = (index: number | null) => {
    const previous = current.current;
    if (index === previous) return;
    current.current = index;
    write(index);
    crossNode.current?.toggleAttribute("data-on", index !== null);
    if (index === null) return;
    const target = ((index + .5) / count) * 100;
    crossAnimation.current?.stop();
    if (reduce || previous === null) crossX.set(target);
    else crossAnimation.current = animate(crossX, target, follow);
  };
  // Values written to the DOM must follow new numbers, since React renders the totals.
  useEffect(() => { write(current.current); });

  const fromPointer = (event: PointerEvent<HTMLDivElement>) => {
    const rect = hitNode.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return null;
    return Math.min(last, Math.max(0, Math.floor(((event.clientX - rect.left) / rect.width) * count)));
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" || event.buttons > 0) show(fromPointer(event));
  };
  const onPointerLeave = (event: PointerEvent<HTMLDivElement>) => {
    // A tap keeps its interval on touch screens so the values stay readable; a mouse clears it on leave.
    if (event.pointerType === "mouse" && document.activeElement !== event.currentTarget.closest("[data-chart]")) show(null);
  };

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const announce = (index: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const busy = rows.filter(row => (row.values[index] ?? 0) > 0).map(row => `${row.name} ${row.format(row.values[index] ?? 0)}`);
      setAnnouncement(`${intervals[index]?.long ?? ""}. ${busy.join(", ") || "No activity"}.`);
    }, 220);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = current.current ?? last;
    const step = event.shiftKey ? 8 : 1;
    let next: number | null | undefined;
    if (event.key === "ArrowLeft") next = Math.max(0, at - step);
    else if (event.key === "ArrowRight") next = Math.min(last, at + step);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = last;
    else if (event.key === "Escape") next = null;
    else if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSelect?.(at); return; }
    if (next === undefined) return;
    event.preventDefault();
    show(next);
    if (next !== null) announce(next);
  };

  return <section className={`${styles.root} ${className ?? ""}`} style={{ "--bands": bands, "--alpha": layerAlpha } as CSSProperties} aria-labelledby={`${id}-title`}>
    <header className={styles.header}>
      <h2 id={`${id}-title`} className={styles.title}>{title}</h2>
      <span ref={dateNode} className={styles.date}>Whole session</span>
    </header>
    <div className={styles.chart} data-chart="" tabIndex={0} role="group" aria-label={`${title}, ${rows.length} rows`} aria-describedby={`${id}-hint`}
      onKeyDown={onKeyDown} onFocus={event => { if (event.currentTarget.matches(":focus-visible") && current.current === null) { show(0); announce(0); } }} onBlur={() => show(null)}>
      <div className={styles.body}>
        <ol className={styles.rows}>
          {rows.map(row => <li key={row.id} className={styles.row} data-danger={row.danger || undefined}>
            <span className={styles.name} title={row.name}>{row.name}</span>
            <span className={styles.plot}>
              <motion.svg className={styles.svg} viewBox={`0 0 ${count} 1`} preserveAspectRatio="none" aria-hidden="true" focusable="false"
                initial={reduce ? false : { scaleY: 0 }} animate={{ scaleY: 1 }} transition={reduce ? { duration: 0 } : rise}>
                {layers.map(layer => <path key={layer} className={styles.area} d={row.path} style={{ "--layer": layer + 1 } as CSSProperties} />)}
              </motion.svg>
            </span>
            <span className={styles.value} ref={node => { if (node) valueNodes.current.set(row.id, node); else valueNodes.current.delete(row.id); }}>{row.total}</span>
          </li>)}
        </ol>
        <div className={styles.overlay} aria-hidden="true">
          <div ref={crossNode} className={styles.crossLayer}>
            <motion.span className={styles.crossTrack} style={{ x: crossLeft }}><span className={styles.crossLine} /></motion.span>
          </div>
          <div ref={hitNode} className={styles.hit} onPointerDown={event => show(fromPointer(event))} onPointerMove={onPointerMove} onPointerLeave={onPointerLeave}
            onClick={() => { if (current.current !== null) onSelect?.(current.current); }} />
        </div>
      </div>
      <div className={styles.axis} aria-hidden="true">
        <span className={styles.axisTrack}>
          {ticks.map(tick => <span key={`${tick.index}-${tick.label}`} className={styles.tick} style={{ left: `${(tick.index / count) * 100}%` }}>{tick.label}</span>)}
        </span>
      </div>
    </div>
    <p id={`${id}-hint`} className={styles.srOnly}>Use the left and right arrow keys to move through the session, Shift with an arrow to move faster, Enter to jump the timeline to that moment, and Escape to clear it.</p>
    <p className={styles.srOnly} role="status" aria-live="polite">{announcement}</p>
  </section>;
}
