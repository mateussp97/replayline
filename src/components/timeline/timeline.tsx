"use client";

import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, type KeyboardEvent, type Ref } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { animate, motion, useMotionValue, useReducedMotion } from "motion/react";
import { SearchX } from "lucide-react";
import { Button } from "@/components/arc/button/button";
import { ChipGroup } from "@/components/arc/chip-group/chip-group";
import { EmptyState } from "@/components/arc/empty-state/empty-state";
import { motionTokens } from "@/components/arc/lib/motion-tokens";
import { Progress } from "@/components/arc/progress/progress";
import { useSession } from "@/components/session/use-session";
import { formatBytes, plural } from "@/lib/format/format";
import type { SessionFilters } from "@/components/session/use-session-view";
import { sessionStore } from "@/lib/session/session-store";
import { MAIN_LANE, type Lane } from "@/lib/session/session-types";
import { stepKey, toolOptions, type TimelineRow } from "@/lib/session/timeline-rows";
import { TimelineRowView } from "./timeline-row";
import styles from "./timeline.module.css";

const ROW_HEIGHT: Record<TimelineRow["type"], number> = { step: 38, lane: 38, pause: 30, note: 30 };
const LANE_TONES = 4;
const ERRORS = "only:errors";

export interface TimelineHandle {
  focus: () => void;
}

interface TimelineProps {
  rows: TimelineRow[];
  filters: SessionFilters;
  onFiltersChange: (filters: SessionFilters) => void;
  /** Called when Enter or a click asks for the details of a step. */
  onOpen: (viaKeyboard: boolean) => void;
  ref?: Ref<TimelineHandle>;
}

const isSelectable = (row: TimelineRow | undefined): boolean => row?.type === "step" || row?.type === "lane";

function selectRow(row: TimelineRow): void {
  if (row.type === "step") sessionStore.select({ laneId: row.step.laneId, id: row.step.id });
  else if (row.type === "lane") sessionStore.select({ laneId: row.lane.id, id: -1 });
}

const toggleRow = (row: TimelineRow, open?: boolean): void => {
  if (row.type === "lane") sessionStore.toggle(row.key, [row.lane], open);
  else if (row.type === "step" && row.lanes.length) sessionStore.toggle(row.key, row.lanes, open);
};

/** Gives each subagent a color that stays the same while the session is open. */
function useLaneTones(lanes: Lane[]): Map<string, number> {
  return useMemo(() => new Map(lanes.map((lane, index) => [lane.id, index % LANE_TONES])), [lanes]);
}

export function Timeline({ rows, filters, onFiltersChange, onOpen, ref }: TimelineProps) {
  const selected = useSession(state => state.selected);
  const status = useSession(state => state.status);
  const stopped = useSession(state => state.stopped);
  const progress = useSession(state => state.progress);
  const lanes = useSession(state => state.lanes);
  const mainSteps = useSession(state => state.steps[MAIN_LANE]);
  const tones = useLaneTones(lanes);
  const reduced = useReducedMotion();
  const scroller = useRef<HTMLDivElement>(null);

  // The library keeps its own measurements, so the compiler leaves this component alone.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: index => ROW_HEIGHT[rows[index]?.type ?? "step"],
    getItemKey: index => rows[index]?.key ?? index,
    overscan: 14,
    paddingStart: 8,
    paddingEnd: 56,
  });

  useImperativeHandle(ref, () => ({ focus: () => scroller.current?.focus({ preventScroll: true }) }), []);

  const selectedIndex = useMemo(() => {
    if (!selected) return -1;
    const key = selected.id === -1 ? `lane:${selected.laneId}` : stepKey(selected.laneId, selected.id);
    return rows.findIndex(row => row.key === key);
  }, [rows, selected]);

  // Rows have fixed heights, so the highlight can be placed without waiting for a row to be drawn.
  const offsets = useMemo(() => {
    const starts = new Float64Array(rows.length + 1);
    starts[0] = 8;
    rows.forEach((row, index) => { starts[index + 1] = (starts[index] ?? 0) + ROW_HEIGHT[row.type]; });
    return starts;
  }, [rows]);

  useEffect(() => { virtualizer.measure(); }, [rows, virtualizer]);

  const y = useMotionValue(0);
  const placedAt = useRef<number | null>(null);
  const top = selectedIndex === -1 ? null : (offsets[selectedIndex] ?? 0);
  useLayoutEffect(() => {
    if (top === null) {
      placedAt.current = null;
      return;
    }
    const view = scroller.current;
    const far = placedAt.current === null || !view || Math.abs(top - placedAt.current) > view.clientHeight;
    placedAt.current = top;
    if (far || reduced) y.jump(top);
    else animate(y, top, motionTokens.spring.snappy);
    if (!view) return;
    const margin = ROW_HEIGHT.step * 2;
    if (far && (top < view.scrollTop || top > view.scrollTop + view.clientHeight - margin)) view.scrollTop = Math.max(0, top - view.clientHeight / 3);
    else if (top < view.scrollTop + margin) view.scrollTop = Math.max(0, top - margin);
    else if (top > view.scrollTop + view.clientHeight - margin * 1.5) view.scrollTop = top - view.clientHeight + margin * 1.5;
  }, [top, reduced, y]);

  // Moving down into a subagent that is still being read waits for its first step instead of skipping it.
  const waiting = useRef<string | null>(null);
  useEffect(() => {
    const next = rows[selectedIndex + 1];
    if (waiting.current === null || rows[selectedIndex]?.key !== waiting.current) {
      waiting.current = null;
      return;
    }
    if (!next || next.type === "note") return;
    waiting.current = null;
    if (isSelectable(next)) selectRow(next);
  }, [rows, selectedIndex]);

  const move = (from: number, delta: number) => {
    const here = rows[from];
    if (delta === 1 && here && rows[from + 1]?.type === "note") {
      const inside = here.type === "lane" ? here.lane : here.type === "step" ? here.lanes[0] : undefined;
      if (inside && !sessionStore.getState().steps[inside.id] && inside.state !== "failed") {
        waiting.current = here.key;
        return;
      }
    }
    let index = from;
    const direction = Math.sign(delta);
    let left = Math.abs(delta);
    let found = -1;
    while (left > 0) {
      index += direction;
      const row = rows[index];
      if (!row) break;
      if (!isSelectable(row)) continue;
      found = index;
      left -= 1;
    }
    const target = rows[found];
    if (target) selectRow(target);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const row = rows[selectedIndex];
    const page = Math.max(1, Math.floor((scroller.current?.clientHeight ?? 400) / ROW_HEIGHT.step) - 2);
    switch (event.key) {
      case "ArrowDown": move(selectedIndex, 1); break;
      case "ArrowUp": move(selectedIndex === -1 ? 1 : selectedIndex, -1); break;
      case "PageDown": move(selectedIndex, page); break;
      case "PageUp": move(selectedIndex, -page); break;
      case "Home": move(-1, 1); break;
      case "End": move(rows.length, -1); break;
      case "ArrowRight": if (row) toggleRow(row, true); break;
      case "ArrowLeft": {
        if (!row) break;
        if ((row.type === "step" || row.type === "lane") && row.expanded) toggleRow(row, false);
        else if (row.depth > 0) {
          const parent = rows.findLastIndex((candidate, index) => index < selectedIndex && candidate.depth < row.depth && isSelectable(candidate));
          const target = rows[parent];
          if (target) selectRow(target);
        }
        break;
      }
      case "Enter":
      case " ":
        if (row?.type === "lane") toggleRow(row);
        else if (row) onOpen(true);
        break;
      default: return;
    }
    event.preventDefault();
  };

  const onSelect = useCallback((row: TimelineRow) => {
    if (!isSelectable(row)) return;
    selectRow(row);
    onOpen(false);
  }, [onOpen]);
  const onToggle = useCallback((row: TimelineRow) => toggleRow(row), []);

  const chips = useMemo(() => {
    const tools = toolOptions(mainSteps ?? []).slice(0, 6).map(({ value, label }) => ({ value, label }));
    const extra = [...filters.tools].filter(tool => !tools.some(option => option.value === tool)).map(tool => ({ value: tool, label: tool }));
    return [{ value: ERRORS, label: "Errors" }, ...tools, ...extra];
  }, [mainSteps, filters.tools]);
  const active = [...(filters.errorsOnly ? [ERRORS] : []), ...filters.tools];
  const clear = () => onFiltersChange({ ...filters, errorsOnly: false, tools: new Set() });

  /** Which lanes a row sits in, from the outside in. Rows are in reading order, so the nearest shallower row is the parent. */
  const railsOf = (index: number): number[] => {
    const rails: number[] = [];
    let depth = rows[index]?.depth ?? 0;
    for (let at = index - 1; at >= 0 && depth > 0; at -= 1) {
      const row = rows[at];
      if (!row || row.depth >= depth) continue;
      const lane = row.type === "lane" ? row.lane : row.type === "step" ? row.lanes[0] : undefined;
      rails.unshift(lane ? (tones.get(lane.id) ?? 0) : 0);
      depth = row.depth;
    }
    return rails;
  };

  const reading = status === "reading" || status === "lanes";
  const shown = rows.filter(isSelectable).length;

  return (
    <section className={styles.frame} style={{ containerType: "inline-size", containerName: "timeline" }} aria-labelledby="timeline-heading">
      <div className={styles.toolbar}>
        <h2 id="timeline-heading" className={styles.heading}>Timeline <span className={styles.count}>{plural(shown, "step")}</span></h2>
        <ChipGroup
          className={styles.chips}
          label="Filter steps"
          options={chips}
          value={active}
          onValueChange={value => onFiltersChange({ ...filters, errorsOnly: value.includes(ERRORS), tools: new Set(value.filter(item => item !== ERRORS)) })}
        />
      </div>
      {rows.length === 0 && !reading ? (
        <div className={styles.empty}>
          <EmptyState
            icon={<SearchX size={24} strokeWidth={1.5} />}
            title={active.length ? "No step matches these filters" : "This session has no steps"}
            description={active.length ? "Clear the filters to see the whole session again." : "The file was read, but it has no messages or tool calls in it."}
            action={active.length ? <Button variant="secondary" onClick={clear}>Clear filters</Button> : undefined}
          />
        </div>
      ) : (
        <div
          ref={scroller}
          className={styles.scroller}
          role="tree"
          tabIndex={0}
          aria-labelledby="timeline-heading"
          aria-busy={reading}
          aria-activedescendant={selectedIndex === -1 ? undefined : `row-${rows[selectedIndex]?.key}`}
          onKeyDown={onKeyDown}
          onFocus={event => { if (selectedIndex === -1 && event.currentTarget.matches(":focus-visible")) move(-1, 1); }}
        >
          <div className={styles.canvas} style={{ height: virtualizer.getTotalSize() }}>
            {top !== null && <motion.div className={styles.highlight} style={{ y, height: ROW_HEIGHT.step }} aria-hidden="true" />}
            {virtualizer.getVirtualItems().map(item => {
              const row = rows[item.index];
              if (!row) return null;
              return (
                <TimelineRowView
                  key={row.key}
                  id={`row-${row.key}`}
                  row={row}
                  index={item.index}
                  total={rows.length}
                  start={offsets[item.index] ?? item.start}
                  size={ROW_HEIGHT[row.type]}
                  selected={item.index === selectedIndex}
                  rails={row.depth ? railsOf(item.index) : NO_RAILS}
                  onSelect={onSelect}
                  onToggle={onToggle}
                />
              );
            })}
          </div>
        </div>
      )}
      {reading && progress && (
        <div className={styles.progress}>
          <Progress value={progress.totalBytes ? (progress.readBytes / progress.totalBytes) * 100 : 0} aria-label={status === "reading" ? "Reading the session" : "Reading the subagents"} />
          <span className={styles.progressText}>{status === "reading" ? "Session" : "Subagents"}: {formatBytes(progress.readBytes)} of {formatBytes(progress.totalBytes)}</span>
          <Button size="sm" variant="ghost" disabled={stopped} onClick={() => sessionStore.cancel()}>Stop</Button>
        </div>
      )}
    </section>
  );
}

const NO_RAILS: number[] = [];
