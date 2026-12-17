/** Shared shapes between the worker and the interface. Everything here must survive structured clone. */

export type StepKind =
  | "prompt"
  | "reply"
  | "thinking"
  | "tool"
  | "event"
  | "marker"
  | "context"
  | "raw";

export type StepStatus = "ok" | "error" | "denied" | "unfinished" | "none";

export interface Step {
  /** Position inside its lane, in file order. */
  id: number;
  /** "main" or the id of the subagent that ran it. */
  laneId: string;
  kind: StepKind;
  /** Tool name, or the original line type for markers, context and raw lines. */
  name: string;
  /** One line of text. Already masked when masking is on. */
  title: string;
  status: StepStatus;
  /** Short reason for a failure, such as "Exit code 1". */
  statusNote: string | null;
  startedAt: number | null;
  durationMs: number | null;
  /** The tool call id, used to attach subagent lanes to the call that started them. */
  toolUseId: string | null;
  /** Set when this call started a workflow run; its lanes carry the same id. */
  runId: string | null;
  /** Hidden until the person asks for everything: injected context and thinking whose text was not saved. */
  quiet: boolean;
}

export interface StepPatch {
  laneId: string;
  id: number;
  status?: StepStatus;
  statusNote?: string | null;
  durationMs?: number | null;
  title?: string;
  runId?: string | null;
}

export interface TokenUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
}

export type LaneState = "pending" | "reading" | "ready" | "failed";

export interface Lane {
  id: string;
  /** The tool call that started it, when known. */
  toolUseId: string | null;
  /** The workflow run it belongs to, when it has one. */
  runId: string | null;
  agentType: string;
  label: string;
  model: string | null;
  state: LaneState;
  stepCount: number;
  toolCount: number;
  errorCount: number;
  startedAt: number | null;
  endedAt: number | null;
  tokens: number;
}

export interface ToolStat {
  name: string;
  count: number;
  errors: number;
  totalMs: number;
}

export interface CostEstimate {
  usd: number;
  /** Models seen in the session that have no price in the table. */
  unpricedModels: string[];
  pricesAsOf: string;
}

export interface SessionSummary {
  title: string | null;
  models: string[];
  startedAt: number | null;
  endedAt: number | null;
  activeMs: number;
  stepCount: number;
  toolCount: number;
  errorCount: number;
  deniedCount: number;
  tools: ToolStat[];
  usage: TokenUsage;
  mainUsage: TokenUsage;
  cost: CostEstimate;
  /** Lines the timeline does not show: bookkeeping the viewer knows about. */
  hiddenLines: number;
  /** Unknown types and broken lines, which the timeline shows as raw. */
  rawLines: number;
  lanesTotal: number;
  lanesRead: number;
}

export interface ActivityRow {
  id: string;
  name: string;
  values: number[];
  unit: "tokens" | "calls" | "errors";
}

export interface ActivityData {
  /** Start of each interval as epoch milliseconds. */
  starts: number[];
  /** Length of one interval in active time. */
  intervalMs: number;
  rows: ActivityRow[];
}

export interface DiffLine {
  kind: "context" | "removed" | "added";
  text: string;
  oldNumber: number | null;
  newNumber: number | null;
}

export interface DiffHunk {
  lines: DiffLine[];
}

export interface FileDiff {
  path: string;
  hunks: DiffHunk[];
  added: number;
  removed: number;
  /** False when the session only kept the old and new text, so line numbers are relative. */
  hasFileLines: boolean;
}

export interface TextBlock {
  text: string;
  /** Length before it was cut for display. */
  fullLength: number;
}

export interface ConversationTool {
  id: number;
  name: string;
  summary: string;
  status: StepStatus;
  output: string;
  current: boolean;
}

export interface ConversationTurn {
  prompt: string;
  thinking: string;
  tools: ConversationTool[];
  hiddenTools: number;
  reply: string;
  model: string | null;
}

export interface StepDetail {
  laneId: string;
  id: number;
  /** Message, thinking or marker text. */
  text: TextBlock | null;
  input: unknown;
  output: TextBlock | null;
  images: string[];
  diffs: FileDiff[];
  conversation: ConversationTurn | null;
  raw: TextBlock;
  model: string | null;
  usage: TokenUsage | null;
  line: number;
}

export interface SearchHit {
  laneId: string;
  id: number;
  snippet: string;
}

export const MAIN_LANE = "main";
