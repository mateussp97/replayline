import type { ActivityData, ActivityRow, TokenUsage } from "./session-types";

/** A pause longer than this counts as idle: the session was left open, nobody was working. */
export const IDLE_AFTER_MS = 5 * 60_000;
export const INTERVALS = 96;
const TOOL_ROWS = 7;

export interface TokenPoint {
  time: number;
  usage: TokenUsage;
}

export interface ToolPoint {
  time: number;
  name: string;
  failed: boolean;
}

/** Sums the gaps between events, counting each pause for five minutes at most. */
export function activeTime(sortedTimes: ArrayLike<number>): number {
  let total = 0;
  for (let i = 1; i < sortedTimes.length; i += 1) total += Math.min((sortedTimes[i] ?? 0) - (sortedTimes[i - 1] ?? 0), IDLE_AFTER_MS);
  return total;
}

function intervalFinder(sorted: Float64Array): { starts: number[]; intervalMs: number; find: (time: number) => number } {
  const elapsed = new Float64Array(sorted.length);
  for (let i = 1; i < sorted.length; i += 1) elapsed[i] = (elapsed[i - 1] ?? 0) + Math.min((sorted[i] ?? 0) - (sorted[i - 1] ?? 0), IDLE_AFTER_MS);
  const total = elapsed[elapsed.length - 1] ?? 0;
  const intervalMs = Math.max(total / INTERVALS, 1);
  const starts = new Array<number>(INTERVALS).fill(0);
  let cursor = 0;
  for (let i = 0; i < INTERVALS; i += 1) {
    while (cursor < elapsed.length - 1 && (elapsed[cursor] ?? 0) < i * intervalMs) cursor += 1;
    starts[i] = sorted[cursor] ?? 0;
  }
  const find = (time: number) => {
    let low = 0;
    let high = sorted.length - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((sorted[middle] ?? 0) < time) low = middle + 1;
      else high = middle;
    }
    return Math.min(INTERVALS - 1, Math.floor((elapsed[low] ?? 0) / intervalMs));
  };
  return { starts, intervalMs, find };
}

/** Spreads tokens, calls and errors over equal slices of active time, so idle hours do not flatten the chart. */
export function buildActivity(sortedTimes: Float64Array, tokens: TokenPoint[], tools: ToolPoint[]): ActivityData {
  if (sortedTimes.length < 2) return { starts: [], intervalMs: 0, rows: [] };
  const { starts, intervalMs, find } = intervalFinder(sortedTimes);
  const row = (id: string, name: string, unit: ActivityRow["unit"]): ActivityRow => ({ id, name, unit, values: new Array<number>(INTERVALS).fill(0) });
  const bump = (target: ActivityRow, index: number, amount: number) => {
    target.values[index] = (target.values[index] ?? 0) + amount;
  };

  const output = row("output", "Output tokens", "tokens");
  const fresh = row("fresh", "New input tokens", "tokens");
  const cached = row("cached", "Cached input tokens", "tokens");
  for (const { time, usage } of tokens) {
    const index = find(time);
    bump(output, index, usage.output);
    bump(fresh, index, usage.input + usage.cacheWrite5m + usage.cacheWrite1h);
    bump(cached, index, usage.cacheRead);
  }

  const counts = new Map<string, number>();
  for (const tool of tools) counts.set(tool.name, (counts.get(tool.name) ?? 0) + 1);
  const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, TOOL_ROWS).map(([name]) => name);
  const toolRows = new Map(top.map(name => [name, row(`tool:${name}`, name, "calls")]));
  const errors = row("errors", "Errors", "errors");
  for (const tool of tools) {
    const index = find(tool.time);
    const target = toolRows.get(tool.name);
    if (target) bump(target, index, 1);
    if (tool.failed) bump(errors, index, 1);
  }
  return { starts, intervalMs, rows: [output, fresh, cached, ...toolRows.values(), errors].filter(item => item.values.some(value => value > 0)) };
}
