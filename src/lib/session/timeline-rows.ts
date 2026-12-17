import { toolLabel } from "@/lib/parser/describe-tool";
import { MAIN_LANE, type Lane, type Step } from "./session-types";

/** Pauses longer than this get their own row, so idle hours read as a gap and not as slow work. */
const PAUSE_AFTER_MS = 5 * 60_000;

export interface StepRow {
  type: "step";
  key: string;
  step: Step;
  depth: number;
  /** Subagents this call started. */
  lanes: Lane[];
  expanded: boolean;
}

export interface LaneRow {
  type: "lane";
  key: string;
  lane: Lane;
  depth: number;
  expanded: boolean;
}

export interface PauseRow {
  type: "pause";
  key: string;
  ms: number;
  until: number;
  depth: number;
}

export interface NoteRow {
  type: "note";
  key: string;
  text: string;
  depth: number;
}

export type TimelineRow = StepRow | LaneRow | PauseRow | NoteRow;

export interface TimelineInput {
  steps: Readonly<Record<string, Step[]>>;
  lanes: Lane[];
  expanded: ReadonlySet<string>;
  /** Empty means every tool. */
  tools: ReadonlySet<string>;
  errorsOnly: boolean;
  showQuiet: boolean;
}

export const stepKey = (laneId: string, id: number) => `${laneId}:${id}`;
export const laneKey = (laneId: string) => `lane:${laneId}`;

export const laneErrors = (lanes: Lane[]): number => lanes.reduce((sum, lane) => sum + lane.errorCount, 0);

function groupBy(lanes: Lane[], keyOf: (lane: Lane) => string | null): Map<string, Lane[]> {
  const groups = new Map<string, Lane[]>();
  for (const lane of lanes) {
    const key = keyOf(lane);
    if (!key) continue;
    const group = groups.get(key);
    if (group) group.push(lane);
    else groups.set(key, [lane]);
  }
  return groups;
}

/** Flattens the main lane and the opened subagents into the rows on screen, in the order they are read. */
export function buildRows({ steps, lanes, expanded, tools, errorsOnly, showQuiet }: TimelineInput): TimelineRow[] {
  const byCall = groupBy(lanes, lane => lane.toolUseId);
  const byRun = groupBy(lanes, lane => (lane.toolUseId ? null : lane.runId));
  const placed = new Set<string>();
  const rows: TimelineRow[] = [];
  const filtering = errorsOnly || tools.size > 0;

  const lanesOf = (step: Step): Lane[] => [
    ...(step.toolUseId ? (byCall.get(step.toolUseId) ?? []) : []),
    ...(step.runId ? (byRun.get(step.runId) ?? []) : []),
  ];

  const matches = (step: Step, children: Lane[]): boolean => {
    if (step.quiet && !showQuiet) return false;
    if (errorsOnly && step.status !== "error" && laneErrors(children) === 0) return false;
    return tools.size === 0 || (step.kind === "tool" && tools.has(step.name)) || (children.length > 0 && expanded.has(stepKey(step.laneId, step.id)));
  };

  const addLaneSteps = (lane: Lane, depth: number) => {
    const laneSteps = steps[lane.id];
    if (!laneSteps) {
      rows.push({ type: "note", key: `${laneKey(lane.id)}:note`, text: lane.state === "failed" ? "This subagent file could not be read" : "Reading the subagent", depth });
      return;
    }
    const before = rows.length;
    addSteps(laneSteps, depth);
    if (rows.length === before) rows.push({ type: "note", key: `${laneKey(lane.id)}:note`, text: filtering ? "Nothing here matches the filters" : "This subagent has no steps", depth });
  };

  const addSteps = (laneSteps: Step[], depth: number) => {
    let lastEnd: number | null = null;
    for (const step of laneSteps) {
      const children = lanesOf(step);
      for (const lane of children) placed.add(lane.id);
      if (matches(step, children)) {
        if (!filtering && lastEnd !== null && step.startedAt !== null && step.startedAt - lastEnd > PAUSE_AFTER_MS) {
          rows.push({ type: "pause", key: `pause:${stepKey(step.laneId, step.id)}`, ms: step.startedAt - lastEnd, until: step.startedAt, depth });
        }
        const key = stepKey(step.laneId, step.id);
        const open = children.length > 0 && expanded.has(key);
        rows.push({ type: "step", key, step, depth, lanes: children, expanded: open });
        if (open) {
          const only = children.length === 1 ? children[0] : undefined;
          if (only) addLaneSteps(only, depth + 1);
          else for (const lane of children) addLane(lane, depth + 1);
        }
      }
      if (step.startedAt !== null) lastEnd = Math.max(lastEnd ?? 0, step.startedAt + (step.durationMs ?? 0));
    }
  };

  const addLane = (lane: Lane, depth: number) => {
    if (errorsOnly && lane.errorCount === 0) return;
    const open = expanded.has(laneKey(lane.id));
    rows.push({ type: "lane", key: laneKey(lane.id), lane, depth, expanded: open });
    if (open) addLaneSteps(lane, depth + 1);
  };

  addSteps(steps[MAIN_LANE] ?? [], 0);

  // Subagents whose call is not in the file still get a row, at the end. Nested ones wait until their parent is opened.
  const openedAll = lanes.every(lane => steps[lane.id]);
  for (const lane of lanes) {
    if (!placed.has(lane.id) && (openedAll || (!lane.toolUseId && !lane.runId))) addLane(lane, 0);
  }
  return rows;
}

export const isFailure = (row: TimelineRow): boolean => {
  if (row.type === "step") return row.step.status === "error" || (!row.expanded && laneErrors(row.lanes) > 0);
  return row.type === "lane" && !row.expanded && row.lane.errorCount > 0;
};

/** The next failure after a row, going around the end. A closed subagent with errors counts as one. */
export function findFailure(rows: TimelineRow[], from: number, direction: 1 | -1 = 1): number {
  for (let distance = 1; distance <= rows.length; distance += 1) {
    const index = (from + direction * distance + rows.length * 2) % rows.length;
    const row = rows[index];
    if (row && isFailure(row)) return index;
  }
  return -1;
}

export interface ToolOption {
  value: string;
  label: string;
  count: number;
}

export function toolOptions(steps: Step[]): ToolOption[] {
  const counts = new Map<string, number>();
  for (const step of steps) if (step.kind === "tool") counts.set(step.name, (counts.get(step.name) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).map(([value, count]) => ({ value, label: toolLabel(value), count }));
}
