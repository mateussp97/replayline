import { diffFromPatch, diffFromText } from "@/lib/diff/line-diff";
import { maskSecrets, maskValue } from "@/lib/secrets/mask-secrets";
import type { ConversationTool, ConversationTurn, FileDiff, Step, StepDetail, TextBlock } from "@/lib/session/session-types";
import { contentText } from "./describe-tool";
import type { StepSource } from "./lane-parser";
import { blockSchema, editResultSchema, lineSchema, type SessionBlock, type SessionLine } from "./schemas";
import { normalizeUsage } from "./usage";

const MAX_TEXT = 200_000;
const MAX_IMAGES = 6;
const TOOLS_AROUND = 12;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const asText = (value: unknown): string | null => (typeof value === "string" ? value : null);

export interface LineStore {
  read(offset: number, length: number): Promise<string>;
}

interface ReadLine {
  text: string;
  json: unknown;
  line: SessionLine | null;
}

async function readAt(store: LineStore, offset: number, length: number): Promise<ReadLine> {
  const text = await store.read(offset, length);
  try {
    const json: unknown = JSON.parse(text);
    const parsed = lineSchema.safeParse(json);
    return { text, json, line: parsed.success ? parsed.data : null };
  } catch {
    return { text, json: null, line: null };
  }
}

function blockAt(line: SessionLine | null, index: number): SessionBlock | null {
  const content = line?.message?.content;
  if (typeof content === "string") return { type: "text", text: content };
  if (!Array.isArray(content) || index < 0) return null;
  const block = blockSchema.safeParse(content[index]);
  return block.success ? block.data : null;
}

function cut(text: string, mask: boolean): TextBlock {
  // Mask before cutting, so a key that crosses the cut is still recognized.
  const visible = mask ? maskSecrets(text.slice(0, MAX_TEXT + 4_000)) : text;
  return { text: visible.slice(0, MAX_TEXT), fullLength: text.length };
}

function imagesIn(content: unknown): string[] {
  if (!Array.isArray(content)) return [];
  const images: string[] = [];
  for (const block of content) {
    if (!isRecord(block) || block.type !== "image" || !isRecord(block.source)) continue;
    const { media_type: mediaType, data } = block.source;
    if (typeof mediaType === "string" && /^image\/(?:png|jpeg|gif|webp)$/.test(mediaType) && typeof data === "string") images.push(`data:${mediaType};base64,${data}`);
    if (images.length === MAX_IMAGES) break;
  }
  return images;
}

/** Builds the diff of an edit from the saved patch, or from the old and new text when the patch is missing. */
export function diffsOf(tool: string, input: unknown, result: unknown): FileDiff[] {
  const edited = editResultSchema.safeParse(result);
  const patch = edited.success ? edited.data.structuredPatch : undefined;
  const fields = isRecord(input) ? input : {};
  const path = (edited.success ? edited.data.filePath : undefined) ?? asText(fields.file_path) ?? asText(fields.notebook_path) ?? "";
  if (patch?.length) return [diffFromPatch(path, patch)];
  if (tool === "Edit") {
    const before = asText(fields.old_string);
    const after = asText(fields.new_string);
    return before === null && after === null ? [] : [diffFromText(path, before ?? "", after ?? "")];
  }
  if (tool === "MultiEdit" && Array.isArray(fields.edits)) {
    const diffs = fields.edits.filter(isRecord).map(edit => diffFromText(path, asText(edit.old_string) ?? "", asText(edit.new_string) ?? ""));
    return diffs.length ? [{ path, hunks: diffs.flatMap(diff => diff.hunks), added: diffs.reduce((sum, diff) => sum + diff.added, 0), removed: diffs.reduce((sum, diff) => sum + diff.removed, 0), hasFileLines: false }] : [];
  }
  if (tool === "Write") {
    const content = asText(fields.content);
    const original = isRecord(result) ? (asText(result.originalFile) ?? "") : "";
    return content === null ? [] : [diffFromText(path, original, content, true)];
  }
  if (tool === "NotebookEdit") {
    const source = asText(fields.new_source);
    return source === null ? [] : [diffFromText(path, "", source)];
  }
  return [];
}

function maskDiff(diff: FileDiff): FileDiff {
  return { ...diff, path: maskSecrets(diff.path), hunks: diff.hunks.map(hunk => ({ lines: hunk.lines.map(line => ({ ...line, text: maskSecrets(line.text) })) })) };
}

async function stepText(store: LineStore, source: StepSource | undefined): Promise<string> {
  if (!source) return "";
  const { line } = await readAt(store, source.offset, source.length);
  const block = blockAt(line, source.block);
  return block?.text ?? block?.thinking ?? "";
}

/** The exchange around a step: the prompt that led to it, the calls near it and the reply that followed. */
async function conversationAround(store: LineStore, steps: Step[], sources: StepSource[], id: number, mask: boolean): Promise<ConversationTurn | null> {
  let start = id;
  while (start > 0 && steps[start]?.kind !== "prompt") start -= 1;
  let end = id + 1;
  while (end < steps.length && steps[end]?.kind !== "prompt") end += 1;
  const turn = steps.slice(start, end);
  if (turn.length === 0) return null;

  const tools = turn.filter(step => step.kind === "tool");
  const currentIndex = tools.findIndex(step => step.id >= id);
  const from = Math.max(0, (currentIndex === -1 ? tools.length : currentIndex) - TOOLS_AROUND / 2);
  const shown = tools.slice(from, from + TOOLS_AROUND);
  const thinking = turn.findLast(step => step.kind === "thinking" && !step.quiet && step.id <= id) ?? turn.find(step => step.kind === "thinking" && !step.quiet);
  const reply = turn.find(step => step.kind === "reply" && step.id >= id) ?? turn.findLast(step => step.kind === "reply");
  const visible = (text: string) => (mask ? maskSecrets(text) : text).slice(0, 12_000);

  const conversationTools: ConversationTool[] = [];
  for (const step of shown) {
    const source = sources[step.id];
    let output = "";
    if (source && source.resultOffset >= 0) {
      const { line } = await readAt(store, source.resultOffset, source.resultLength);
      output = contentText(blockAt(line, source.resultBlock)?.content).slice(0, 600);
    }
    conversationTools.push({ id: step.id, name: step.name, summary: visible(step.title), status: step.status, output: visible(output), current: step.id === id });
  }
  const first = turn[0];
  const replyLine = reply && sources[reply.id] ? await readAt(store, sources[reply.id]?.offset ?? 0, sources[reply.id]?.length ?? 0) : null;
  return {
    prompt: first?.kind === "prompt" ? visible(await stepText(store, sources[first.id])) : "",
    thinking: thinking ? visible(await stepText(store, sources[thinking.id])) : "",
    tools: conversationTools,
    hiddenTools: tools.length - shown.length,
    reply: reply ? visible(await stepText(store, sources[reply.id])) : "",
    model: replyLine?.line?.message?.model ?? null,
  };
}

export async function readStepDetail(store: LineStore, steps: Step[], sources: StepSource[], id: number, mask: boolean): Promise<StepDetail | null> {
  const step = steps[id];
  const source = sources[id];
  if (!step || !source) return null;
  const call = await readAt(store, source.offset, source.length);
  const block = blockAt(call.line, source.block);
  const result = source.resultOffset >= 0 ? await readAt(store, source.resultOffset, source.resultLength) : null;
  const orphan = step.kind === "tool" && block?.type === "tool_result";
  const resultBlock = orphan ? block : result ? blockAt(result.line, source.resultBlock) : null;
  const diffs = step.kind === "tool" && step.status !== "error" && step.status !== "denied" ? diffsOf(step.name, block?.input, result?.line?.toolUseResult) : step.kind === "tool" ? diffsOf(step.name, block?.input, null) : [];

  const text = block?.text ?? block?.thinking ?? (typeof call.line?.content === "string" ? call.line.content : null);
  const raw = step.kind === "raw" && call.json === null
    ? call.text
    : [call, result].filter(entry => entry !== null).map(entry => JSON.stringify(mask ? maskValue(entry.json) : entry.json, null, 2)).join("\n\n");
  const usage = call.line?.message?.usage;

  return {
    laneId: step.laneId,
    id,
    text: step.kind !== "tool" && step.kind !== "raw" && text ? cut(text, mask) : null,
    input: step.kind === "tool" && !orphan ? (mask ? maskValue(block?.input) : block?.input) : undefined,
    output: resultBlock ? cut(contentText(resultBlock.content), mask) : null,
    images: [...imagesIn(resultBlock?.content), ...(step.kind === "prompt" ? imagesIn(call.line?.message?.content) : [])],
    diffs: mask ? diffs.map(maskDiff) : diffs,
    conversation: step.kind === "raw" ? null : await conversationAround(store, steps, sources, id, mask),
    raw: cut(raw, mask),
    model: call.line?.message?.model ?? null,
    usage: usage ? normalizeUsage(usage) : null,
    line: source.line,
  };
}
