"use client";

import { useCallback, useMemo, useState } from "react";
import { sessionStore } from "@/lib/session/session-store";
import { buildRows, findFailure, type TimelineRow } from "@/lib/session/timeline-rows";
import { useSession } from "./use-session";

export interface SessionFilters {
  tools: ReadonlySet<string>;
  errorsOnly: boolean;
  showQuiet: boolean;
}

export interface SessionView {
  rows: TimelineRow[];
  filters: SessionFilters;
  setFilters: (filters: SessionFilters) => void;
  /** Goes to the next failure, opening a subagent when the failure is inside it. False when nothing failed. */
  goToFailure: (from: "start" | "selection", direction?: 1 | -1) => Promise<boolean>;
}

const keyOfSelection = () => {
  const { selected } = sessionStore.getState();
  if (!selected) return null;
  return selected.id === -1 ? `lane:${selected.laneId}` : `${selected.laneId}:${selected.id}`;
};

/** Waits for the steps of a subagent that was just opened. */
function laneRead(laneId: string): Promise<void> {
  return new Promise(resolve => {
    const ready = () => sessionStore.getState().steps[laneId] !== undefined;
    if (ready()) {
      resolve();
      return;
    }
    const stop = sessionStore.subscribe(() => {
      if (!ready()) return;
      stop();
      resolve();
    });
  });
}

export function useSessionView(): SessionView {
  const steps = useSession(state => state.steps);
  const lanes = useSession(state => state.lanes);
  const expanded = useSession(state => state.expanded);
  const [filters, setFilters] = useState<SessionFilters>({ tools: new Set(), errorsOnly: false, showQuiet: false });
  const rows = useMemo(() => buildRows({ steps, lanes, expanded, ...filters }), [steps, lanes, expanded, filters]);

  const goToFailure = useCallback(async (from: "start" | "selection", direction: 1 | -1 = 1) => {
    const read = () => {
      const state = sessionStore.getState();
      return buildRows({ steps: state.steps, lanes: state.lanes, expanded: state.expanded, ...filters });
    };
    let current = read();
    let at = from === "start" ? -1 : current.findIndex(row => row.key === keyOfSelection());
    // Each pass either lands on a failed step or opens one more level, so it ends after a few.
    for (let level = 0; level < 12; level += 1) {
      const index = findFailure(current, at, direction);
      const row = current[index];
      if (!row) return false;
      if (row.type === "step" && row.step.status === "error") {
        sessionStore.select({ laneId: row.step.laneId, id: row.step.id });
        return true;
      }
      const inside = row.type === "lane" ? [row.lane] : row.type === "step" ? row.lanes : [];
      sessionStore.toggle(row.key, inside, true);
      const only = inside.length === 1 ? inside[0] : undefined;
      if (only) await laneRead(only.id);
      current = read();
      const opened = current.findIndex(candidate => candidate.key === row.key);
      // Walking back, the search has to start after the rows that were just opened.
      at = direction === 1 ? opened : current.findIndex((candidate, position) => position > opened && candidate.depth <= row.depth);
      if (at === -1) at = direction === 1 ? opened : current.length;
    }
    return false;
  }, [filters]);

  return { rows, filters, setFilters, goToFailure };
}
