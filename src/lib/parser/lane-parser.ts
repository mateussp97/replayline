import type { Step, StepKind, StepPatch, StepStatus, TokenUsage } from "@/lib/session/session-types";
import { contentText, describeToolInput, oneLine, readableText } from "./describe-tool";
import { BOOKKEEPING_TYPES, skippableType } from "./line-types";
import { blockSchema, lineSchema, type SessionBlock, type SessionLine } from "./schemas";
import { normalizeUsage } from "./usage";

/** Where a step lives in its file, so its full content can be read again on demand. */
export interface StepSource {
  offset: number;
  length: number;
  line: number;
  /** Index in the message content, or -1 when the step is the whole line. */
  block: number;
  resultOffset: number;
  resultLength: number;
  resultBlock: number;
}

/** One model response. The same response spans several lines that repeat its usage, so it is keyed by message id. */
export interface ModelResponse {
  time: number | null;
  model: string;
  usage: TokenUsage;
  fast: boolean;
  usOnly: boolean;
}

const decoder = new TextDecoder();

const DENIED = /^(?:the user (?:doesn't|does not) want|user rejected|permission (?:to use|for this)|this command requires approval)/i;

function failureOf(line: SessionLine, text: string): { status: StepStatus; note: string } {
  const head = text.slice(0, 400);
  if (line.toolDenialKind || DENIED.test(head.trimStart())) return { status: "denied", note: "Not allowed" };
  const exit = /^Exit code (\d+)/.exec(head);
  if (exit) return { status: "error", note: `Exit code ${exit[1]}` };
  if (/timed? ?out/i.test(head)) return { status: "error", note: "Timed out" };
  return { status: "error", note: head.startsWith("<tool_use_error>") ? "Tool error" : "Failed" };
}

const parseTime = (value: string | undefined): number | null => {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : time;
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** Reads the lines of one session file, or one subagent file, and turns them into steps. */
export class LaneParser {
  readonly steps: Step[] = [];
  readonly sources: StepSource[] = [];
  readonly responses = new Map<string, ModelResponse>();
  /** Times of every dated line, used to tell active time from idle time. */
  readonly times: number[] = [];
  title: string | null = null;
  firstPrompt: string | null = null;
  hiddenLines = 0;
  rawLines = 0;

  private readonly openTools = new Map<string, number>();
  private readonly changed = new Set<number>();
  private taken = 0;

  constructor(readonly laneId: string) {}

  readLine(bytes: Uint8Array, offset: number, length: number, lineNumber: number): void {
    if (skippableType(bytes)) {
      this.hiddenLines += 1;
      return;
    }
    const at = { offset, length, line: lineNumber };
    const text = decoder.decode(bytes);
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      this.addRaw("Broken line", text, at);
      return;
    }
    const parsed = lineSchema.safeParse(json);
    if (!parsed.success) {
      this.addRaw("Line without a type", text, at);
      return;
    }
    this.readParsed(parsed.data, text, at);
  }

  /** Steps and changes since the last call. */
  take(): { steps: Step[]; patches: StepPatch[] } {
    const steps = this.steps.slice(this.taken);
    const patches: StepPatch[] = [];
    for (const id of this.changed) {
      const step = this.steps[id];
      if (step && id < this.taken) {
        patches.push({ laneId: this.laneId, id, status: step.status, statusNote: step.statusNote, durationMs: step.durationMs, runId: step.runId });
      }
    }
    this.taken = this.steps.length;
    this.changed.clear();
    return { steps, patches };
  }

  /** Reports every step again, for a lane that is opened after it was read. */
  rewind(): void {
    this.taken = 0;
  }

  private readParsed(line: SessionLine, text: string, at: LineAt): void {
    const time = parseTime(line.timestamp);
    if (time !== null) this.times.push(time);
    switch (line.type) {
      case "assistant":
        this.readAssistant(line, time, at);
        return;
      case "user":
        this.readUser(line, time, at);
        return;
      case "system":
        this.readSystem(line, time, at);
        return;
      case "attachment":
        this.add({ kind: "context", name: line.attachment?.type ?? "attachment", title: (line.attachment?.type ?? "attachment").replaceAll("_", " "), startedAt: time, quiet: true }, at);
        return;
      case "ai-title":
        if (line.aiTitle) this.title = line.aiTitle;
        this.hiddenLines += 1;
        return;
      case "custom-title":
        if (line.customTitle) this.title = line.customTitle;
        this.hiddenLines += 1;
        return;
      default:
        if (BOOKKEEPING_TYPES.has(line.type)) this.hiddenLines += 1;
        else this.addRaw(line.type, text, at, time);
    }
  }

  private readAssistant(line: SessionLine, time: number | null, at: LineAt): void {
    const message = line.message;
    if (line.isApiErrorMessage) {
      const reason = [line.error?.replaceAll("_", " "), line.apiErrorStatus].filter(Boolean).join(" ");
      this.add({ kind: "marker", name: "API error", title: oneLine(contentText(message?.content)) || reason, status: "error", statusNote: reason || "API error", startedAt: time }, at);
      return;
    }
    if (message?.usage && message.model && message.model !== "<synthetic>") {
      const id = message.id ?? `${this.laneId}:${at.offset}`;
      // Later lines of the same response carry the larger, final count.
      this.responses.set(id, {
        time: this.responses.get(id)?.time ?? time,
        model: message.model,
        usage: normalizeUsage(message.usage),
        fast: message.usage.speed === "fast",
        usOnly: message.usage.inference_geo === "us",
      });
    }
    this.forEachBlock(message?.content, at, (block, index) => {
      if (block.type === "text") {
        if (block.text?.trim()) this.add({ kind: "reply", name: "Reply", title: oneLine(block.text), startedAt: time }, at, index);
      } else if (block.type === "thinking" || block.type === "redacted_thinking") {
        const thought = block.thinking?.trim();
        this.add({ kind: "thinking", name: "Thinking", title: thought ? oneLine(thought) : "Text not saved in the session", startedAt: time, durationMs: line.thinkingDurationMs ?? null, quiet: !thought }, at, index);
      } else if (block.type === "tool_use" || block.type === "server_tool_use") {
        const name = block.name ?? "Unknown tool";
        const id = this.add({ kind: "tool", name, title: describeToolInput(name, block.input), status: "unfinished", startedAt: time, toolUseId: block.id ?? null }, at, index);
        if (block.id) this.openTools.set(block.id, id);
      } else if (block.tool_use_id) {
        this.finishTool(block, index, line, time, at);
      } else if (block.type === "fallback") {
        this.add({ kind: "marker", name: "Model changed", title: "Another model finished this response", startedAt: time }, at, index);
      } else {
        this.addRaw(`${block.type} block`, JSON.stringify(block), at, time, index);
      }
    });
  }

  private readUser(line: SessionLine, time: number | null, at: LineAt): void {
    const content = line.message?.content;
    if (typeof content === "string") {
      this.addUserText(content, line, time, at, -1);
      return;
    }
    this.forEachBlock(content, at, (block, index) => {
      if (block.type === "tool_result") this.finishTool(block, index, line, time, at);
      else if (block.type === "text") this.addUserText(block.text ?? "", line, time, at, index);
      else if (block.type === "image" || block.type === "document") this.add({ kind: "prompt", name: "Prompt", title: `Attached ${block.type}`, startedAt: time }, at, index);
      else this.addRaw(`${block.type} block`, JSON.stringify(block), at, time, index);
    });
  }

  private addUserText(text: string, line: SessionLine, time: number | null, at: LineAt, block: number): void {
    const trimmed = text.trimStart();
    if (!trimmed) return;
    const step = { title: oneLine(readableText(trimmed.slice(0, 8_000))), startedAt: time };
    if (line.isCompactSummary) this.add({ ...step, kind: "context", name: "Summary of earlier work", quiet: true }, at, block);
    else if (trimmed.startsWith("[Request interrupted")) this.add({ ...step, kind: "marker", name: "Interrupted", title: "Stopped by the person" }, at, block);
    else if (line.isMeta || trimmed.startsWith("<local-command")) this.add({ ...step, kind: "context", name: "Injected context", quiet: true }, at, block);
    else if (trimmed.startsWith("<command-")) {
      const command = /<command-name>\s*([^<]+?)\s*<\/command-name>/.exec(trimmed)?.[1];
      this.add({ ...step, kind: "event", name: "Command", title: command ?? step.title }, at, block);
    } else if (line.origin?.kind && line.origin.kind !== "human") {
      this.add({ ...step, kind: "event", name: "Notification", title: step.title || line.origin.kind }, at, block);
    } else {
      this.firstPrompt ??= step.title;
      this.add({ ...step, kind: "prompt", name: "Prompt" }, at, block);
    }
  }

  private readSystem(line: SessionLine, time: number | null, at: LineAt): void {
    const subtype = line.subtype ?? "system";
    if (subtype === "compact_boundary") {
      const { preTokens, postTokens } = line.compactMetadata ?? {};
      const sizes = preTokens && postTokens ? `${Math.round(preTokens / 1000)}K to ${Math.round(postTokens / 1000)}K tokens` : "Earlier messages were summarized";
      this.add({ kind: "marker", name: "Context compacted", title: sizes, startedAt: time }, at);
      return;
    }
    const text = typeof line.content === "string" ? oneLine(line.content.replace(/<[^>]{1,80}>/g, " ")) : "";
    this.add({ kind: "context", name: subtype.replaceAll("_", " "), title: text || subtype.replaceAll("_", " "), startedAt: time, quiet: true }, at);
  }

  private finishTool(block: SessionBlock, index: number, line: SessionLine, time: number | null, at: LineAt): void {
    const id = block.tool_use_id ? this.openTools.get(block.tool_use_id) : undefined;
    const step = id === undefined ? undefined : this.steps[id];
    const source = id === undefined ? undefined : this.sources[id];
    if (id === undefined || !step || !source || !block.tool_use_id) {
      const failure = block.is_error ? failureOf(line, contentText(block.content)) : null;
      this.add({ kind: "tool", name: "Result without a call", title: oneLine(contentText(block.content)), status: failure?.status ?? "ok", statusNote: failure?.note ?? null, startedAt: time }, at, index);
      return;
    }
    this.openTools.delete(block.tool_use_id);
    source.resultOffset = at.offset;
    source.resultLength = at.length;
    source.resultBlock = index;
    if (time !== null && step.startedAt !== null) step.durationMs = Math.max(0, time - step.startedAt);
    const failed = block.is_error === true || block.type.endsWith("_error");
    const failure = failed ? failureOf(line, contentText(block.content)) : null;
    step.status = failure?.status ?? "ok";
    step.statusNote = failure?.note ?? null;
    if (isRecord(line.toolUseResult) && typeof line.toolUseResult.runId === "string") step.runId = line.toolUseResult.runId;
    this.changed.add(id);
  }

  private forEachBlock(content: unknown, at: LineAt, visit: (block: SessionBlock, index: number) => void): void {
    if (typeof content === "string") {
      if (content) visit({ type: "text", text: content }, -1);
      return;
    }
    if (!Array.isArray(content)) return;
    content.forEach((item: unknown, index) => {
      const block = blockSchema.safeParse(item);
      if (block.success) visit(block.data, index);
      else this.addRaw("Block without a type", JSON.stringify(item) ?? "", at, null, index);
    });
  }

  private addRaw(name: string, text: string, at: LineAt, time: number | null = null, block = -1): void {
    this.rawLines += 1;
    this.add({ kind: "raw", name, title: oneLine(text), startedAt: time }, at, block);
  }

  private add(step: { kind: StepKind; name: string; title: string; startedAt: number | null } & Partial<Step>, at: LineAt, block = -1): number {
    const id = this.steps.length;
    this.steps.push({ status: "none", statusNote: null, durationMs: null, toolUseId: null, runId: null, quiet: false, ...step, id, laneId: this.laneId });
    this.sources.push({ ...at, block, resultOffset: -1, resultLength: 0, resultBlock: -1 });
    return id;
  }
}

interface LineAt {
  offset: number;
  length: number;
  line: number;
}
