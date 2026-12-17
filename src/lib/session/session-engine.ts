import { contentText } from "@/lib/parser/describe-tool";
import { LaneParser } from "@/lib/parser/lane-parser";
import { readLines } from "@/lib/parser/line-reader";
import { blockSchema, journalLineSchema, laneMetaSchema, lineSchema } from "@/lib/parser/schemas";
import { readStepDetail, type LineStore } from "@/lib/parser/step-detail";
import { addUsage, emptyUsage, totalTokens } from "@/lib/parser/usage";
import { maskSecrets } from "@/lib/secrets/mask-secrets";
import type { FromWorker, LaneFile, SessionFiles } from "@/workers/worker-protocol";
import { activeTime, buildActivity, type TokenPoint, type ToolPoint } from "./activity";
import { costOf, PRICES_AS_OF } from "./pricing";
import { MAIN_LANE, type Lane, type SearchHit, type SessionSummary, type Step, type ToolStat } from "./session-types";

const FLUSH_EVERY_MS = 120;
const SUMMARY_EVERY_MS = 900;
const PARALLEL_LANES = 4;
/** Subagent steps kept in memory after they are counted. Past this, a lane is read again when it is opened. */
const KEEP_STEPS = 120_000;
const MAX_HITS = 50;

const storeFor = (file: Blob): LineStore => ({ read: (offset, length) => file.slice(offset, offset + length).text() });
const pause = () => new Promise<void>(resolve => setTimeout(resolve, 0));

/** Lets waiting messages in, such as a cancel, without paying for a timer on every chunk. */
function breather(): () => Promise<void> {
  let restedAt = performance.now();
  return async () => {
    if (performance.now() - restedAt < 50) return;
    await pause();
    restedAt = performance.now();
  };
}

/** Reads a session and answers questions about it. It runs inside the worker and has no access to the page. */
export class SessionEngine {
  private files: SessionFiles | null = null;
  private main = new LaneParser(MAIN_LANE);
  private lanes = new Map<string, Lane>();
  private laneFiles = new Map<string, LaneFile>();
  private kept = new Map<string, LaneParser>();
  private keptSteps = 0;
  private opened = new Set<string>();
  private abort = new AbortController();
  private searchAbort = new AbortController();

  private usage = emptyUsage();
  private mainUsage = emptyUsage();
  private cost = 0;
  private models = new Set<string>();
  private unpriced = new Set<string>();
  private countedResponses = new Set<string>();
  private tokenPoints: TokenPoint[] = [];
  private toolPoints: ToolPoint[] = [];
  private laneTimes: number[] = [];
  private mainCounted = false;
  private tools = new Map<string, ToolStat>();
  private totals = { steps: 0, tools: 0, errors: 0, denied: 0, hidden: 0, raw: 0 };

  constructor(private readonly emit: (message: FromWorker) => void, private mask = true) {}

  async open(files: SessionFiles): Promise<void> {
    this.files = files;
    const { signal } = this.abort;
    try {
      await this.readMain(files, signal);
      this.emit({ type: "main-done" });
      await this.readLaneMeta(files);
      this.emitLanes();
      this.emitSummary();
      await this.readLanes(files, signal);
      this.emitSummary();
      this.emit({ type: "done" });
    } catch (error) {
      if (signal.aborted) {
        this.finishMain();
        this.emitSummary();
        this.emit({ type: "done" });
        return;
      }
      this.emit({ type: "failed", message: error instanceof Error ? error.message : String(error) });
    }
  }

  cancel(): void {
    this.abort.abort();
  }

  setMask(mask: boolean): void {
    if (mask === this.mask) return;
    this.mask = mask;
    const parsers = [this.main, ...[...this.opened].map(id => this.kept.get(id)).filter(parser => parser !== undefined)];
    for (const parser of parsers) {
      const patches = parser.steps.flatMap(step => {
        const masked = maskSecrets(step.title);
        return masked === step.title ? [] : [{ laneId: step.laneId, id: step.id, title: mask ? masked : step.title }];
      });
      if (patches.length) this.emit({ type: "steps", laneId: parser.laneId, steps: [], patches, complete: true });
    }
    this.emitLanes();
    this.emitSummary();
  }

  async openLane(laneId: string): Promise<void> {
    const file = this.laneFiles.get(laneId);
    if (!file) return;
    this.opened.add(laneId);
    const parser = await this.laneParser(file);
    parser.rewind();
    this.flush(parser, true);
  }

  async detail(laneId: string, id: number) {
    const file = laneId === MAIN_LANE ? this.files?.main : this.laneFiles.get(laneId)?.file;
    const parser = laneId === MAIN_LANE ? this.main : await this.parserById(laneId);
    if (!file || !parser) return null;
    return readStepDetail(storeFor(file), parser.steps, parser.sources, id, this.mask);
  }

  /** Looks for text in the whole session, newest request wins. Reports hits as it finds them. */
  async search(query: string, report: (hits: SearchHit[], complete: boolean) => void): Promise<void> {
    this.searchAbort.abort();
    this.searchAbort = new AbortController();
    const { signal } = this.searchAbort;
    const needle = query.trim().toLowerCase();
    const hits: SearchHit[] = [];
    if (needle.length < 2 || !this.files) {
      report([], true);
      return;
    }
    try {
      await this.searchLane(this.files.main, this.main, needle, hits, signal);
      report([...hits], false);
      for (const lane of this.files.lanes) {
        if (hits.length >= MAX_HITS) break;
        const before = hits.length;
        await this.searchLane(lane.file, () => this.laneParser(lane), needle, hits, signal);
        if (hits.length > before) report([...hits], false);
      }
      report(hits, true);
    } catch (error) {
      if (!signal.aborted) throw error;
    }
  }

  private async searchLane(file: Blob, source: LaneParser | (() => Promise<LaneParser>), needle: string, hits: SearchHit[], signal: AbortSignal): Promise<void> {
    const found: { offset: number; snippet: string; block: number }[] = [];
    const decoder = new TextDecoder();
    const escaped = JSON.stringify(needle).slice(1, -1);
    await readLines(file, (bytes, offset) => {
      if (hits.length + found.length >= MAX_HITS) return;
      const text = decoder.decode(bytes);
      if (!text.toLowerCase().includes(escaped)) return;
      let parsed;
      try {
        parsed = lineSchema.safeParse(JSON.parse(text));
      } catch {
        return;
      }
      if (!parsed.success || (parsed.data.type !== "assistant" && parsed.data.type !== "user")) return;
      const content = parsed.data.message?.content;
      const blocks = typeof content === "string" ? [{ type: "text", text: content }] : Array.isArray(content) ? content : [];
      blocks.forEach((item, index) => {
        const block = blockSchema.safeParse(item);
        if (!block.success) return;
        const { text: words, thinking, input, content: output } = block.data;
        const haystack = words ?? thinking ?? (input === undefined ? contentText(output) : JSON.stringify(input));
        // Search what the person can see, so a hidden secret cannot be found by typing it.
        const visible = this.mask ? maskSecrets(haystack) : haystack;
        const at = visible.toLowerCase().indexOf(needle);
        if (at === -1) return;
        const start = Math.max(0, at - 40);
        found.push({ offset, block: typeof content === "string" ? -1 : index, snippet: `${start > 0 ? "…" : ""}${visible.slice(start, at + needle.length + 80).replace(/\s+/g, " ")}` });
      });
    }, { signal, onProgress: breather() });
    if (!found.length) return;
    const parser = typeof source === "function" ? await source() : source;
    const byPlace = new Map<string, number>();
    parser.sources.forEach((place, id) => {
      byPlace.set(`${place.offset}:${place.block}`, id);
      if (place.resultOffset >= 0) byPlace.set(`${place.resultOffset}:${place.resultBlock}`, id);
    });
    const seen = new Set(hits.map(hit => `${hit.laneId}:${hit.id}`));
    for (const { offset, block, snippet } of found) {
      const id = byPlace.get(`${offset}:${block}`);
      const key = `${parser.laneId}:${id}`;
      if (id === undefined || seen.has(key) || hits.length >= MAX_HITS) continue;
      seen.add(key);
      hits.push({ laneId: parser.laneId, id, snippet });
    }
  }

  private async readMain(files: SessionFiles, signal: AbortSignal): Promise<void> {
    let flushedAt = 0;
    await readLines(files.main, (...line) => this.main.readLine(...line), {
      signal,
      onProgress: async readBytes => {
        const now = performance.now();
        if (now - flushedAt < FLUSH_EVERY_MS) return;
        flushedAt = now;
        this.flush(this.main, false);
        this.emit({ type: "progress", readBytes, totalBytes: files.main.size, stage: "main" });
        await pause();
      },
    });
    this.emit({ type: "progress", readBytes: files.main.size, totalBytes: files.main.size, stage: "main" });
    this.finishMain();
  }

  private finishMain(): void {
    if (this.mainCounted) return;
    this.mainCounted = true;
    this.flush(this.main, true);
    this.count(this.main, true);
  }

  private async readLaneMeta(files: SessionFiles): Promise<void> {
    const named = new Map<string, { label?: string; phase?: string }>();
    for (const journal of files.journals) {
      await readLines(journal, bytes => {
        try {
          const line = journalLineSchema.safeParse(JSON.parse(new TextDecoder().decode(bytes)));
          if (line.success && line.data.type === "started" && line.data.agentId) named.set(line.data.agentId, line.data);
        } catch {
          // A broken journal line only costs a label.
        }
      });
    }
    for (const lane of files.lanes) {
      let meta: ReturnType<typeof laneMetaSchema.parse> = {};
      if (lane.meta) {
        try {
          const parsed = laneMetaSchema.safeParse(JSON.parse(await lane.meta.text()));
          if (parsed.success) meta = parsed.data;
        } catch {
          // Without its description the lane still shows, with a generic name.
        }
      }
      const journal = named.get(lane.id);
      this.laneFiles.set(lane.id, lane);
      this.lanes.set(lane.id, {
        id: lane.id,
        toolUseId: meta.toolUseId ?? null,
        runId: lane.runId,
        agentType: meta.agentType ?? "Subagent",
        label: journal?.label ?? meta.description ?? meta.agentType ?? "Subagent",
        model: meta.model ?? null,
        state: "pending",
        stepCount: 0,
        toolCount: 0,
        errorCount: 0,
        startedAt: null,
        endedAt: null,
        tokens: 0,
      });
    }
  }

  private async readLanes(files: SessionFiles, signal: AbortSignal): Promise<void> {
    if (!files.lanes.length) return;
    const totalBytes = files.lanes.reduce((sum, lane) => sum + lane.file.size, 0);
    let readBytes = 0;
    let emittedAt = 0;
    const queue = files.lanes.values();
    const work = async () => {
      for (const lane of queue) {
        signal.throwIfAborted();
        try {
          await this.countLane(lane, signal);
        } catch (error) {
          if (signal.aborted) throw error;
          const failed = this.lanes.get(lane.id);
          if (failed) failed.state = "failed";
        }
        readBytes += lane.file.size;
        if (performance.now() - emittedAt > SUMMARY_EVERY_MS / 2) {
          emittedAt = performance.now();
          this.emit({ type: "progress", readBytes, totalBytes, stage: "lanes" });
          this.emitLanes();
          this.emitSummary();
          await pause();
        }
      }
    };
    await Promise.all(Array.from({ length: PARALLEL_LANES }, work));
    this.emit({ type: "progress", readBytes: totalBytes, totalBytes, stage: "lanes" });
    this.emitLanes();
  }

  private async countLane(file: LaneFile, signal: AbortSignal): Promise<void> {
    const parser = this.kept.get(file.id) ?? (await this.parseLane(file, signal));
    const lane = this.lanes.get(file.id);
    if (!lane || lane.state === "ready") return;
    let tokens = 0;
    for (const response of parser.responses.values()) tokens += totalTokens(response.usage);
    const start = parser.times.reduce((low, time) => Math.min(low, time), Infinity);
    const end = parser.times.reduce((high, time) => Math.max(high, time), -Infinity);
    Object.assign(lane, {
      state: "ready",
      stepCount: parser.steps.length,
      toolCount: parser.steps.filter(step => step.kind === "tool").length,
      errorCount: parser.steps.filter(step => step.status === "error").length,
      startedAt: Number.isFinite(start) ? start : null,
      endedAt: Number.isFinite(end) ? end : null,
      tokens,
      model: lane.model ?? parser.responses.values().next().value?.model ?? null,
    } satisfies Partial<Lane>);
    this.count(parser, false);
    this.keep(parser);
  }

  private async parseLane(file: LaneFile, signal?: AbortSignal): Promise<LaneParser> {
    const parser = new LaneParser(file.id);
    await readLines(file.file, (...line) => parser.readLine(...line), { signal });
    return parser;
  }

  private async laneParser(file: LaneFile): Promise<LaneParser> {
    const ready = this.kept.get(file.id);
    if (ready) return ready;
    const parser = await this.parseLane(file);
    this.kept.set(file.id, parser);
    return parser;
  }

  private async parserById(laneId: string): Promise<LaneParser | null> {
    const file = this.laneFiles.get(laneId);
    return file ? this.laneParser(file) : null;
  }

  private keep(parser: LaneParser): void {
    if (this.kept.has(parser.laneId)) return;
    if (this.keptSteps + parser.steps.length > KEEP_STEPS) return;
    this.keptSteps += parser.steps.length;
    this.kept.set(parser.laneId, parser);
  }

  /** Adds one file to the totals. Responses repeated across files are counted once. */
  private count(parser: LaneParser, isMain: boolean): void {
    for (const [id, response] of parser.responses) {
      if (this.countedResponses.has(id)) continue;
      this.countedResponses.add(id);
      addUsage(this.usage, response.usage);
      if (isMain) addUsage(this.mainUsage, response.usage);
      this.models.add(response.model);
      const cost = costOf(response.model, response.usage, { fast: response.fast, usOnly: response.usOnly });
      if (cost === null) this.unpriced.add(response.model);
      else this.cost += cost;
      if (response.time !== null) this.tokenPoints.push({ time: response.time, usage: response.usage });
    }
    for (const step of parser.steps) this.countStep(step);
    this.totals.hidden += parser.hiddenLines;
    this.totals.raw += parser.rawLines;
    if (!isMain) for (const time of parser.times) this.laneTimes.push(time);
  }

  private countStep(step: Step): void {
    if (!step.quiet) this.totals.steps += 1;
    if (step.status === "error") this.totals.errors += 1;
    if (step.status === "denied") this.totals.denied += 1;
    if (step.kind !== "tool") return;
    this.totals.tools += 1;
    const stat = this.tools.get(step.name) ?? { name: step.name, count: 0, errors: 0, totalMs: 0 };
    stat.count += 1;
    if (step.status === "error") stat.errors += 1;
    stat.totalMs += step.durationMs ?? 0;
    this.tools.set(step.name, stat);
    if (step.startedAt !== null) this.toolPoints.push({ time: step.startedAt, name: step.name, failed: step.status === "error" });
  }

  private flush(parser: LaneParser, complete: boolean): void {
    const { steps, patches } = parser.take();
    if (!steps.length && !patches.length && !complete) return;
    const visible = this.mask ? steps.map(step => ({ ...step, title: maskSecrets(step.title) })) : steps;
    this.emit({ type: "steps", laneId: parser.laneId, steps: visible, patches, complete });
  }

  private emitLanes(): void {
    const lanes = [...this.lanes.values()].map(lane => (this.mask ? { ...lane, label: maskSecrets(lane.label) } : { ...lane }));
    this.emit({ type: "lanes", lanes });
  }

  private emitSummary(): void {
    const times = Float64Array.from([...this.main.times, ...this.laneTimes]).sort();
    const title = this.main.title ?? this.main.firstPrompt;
    const lanes = [...this.lanes.values()];
    const summary: SessionSummary = {
      title: title && this.mask ? maskSecrets(title) : title,
      models: [...this.models],
      startedAt: times[0] ?? null,
      endedAt: times[times.length - 1] ?? null,
      activeMs: activeTime(times),
      stepCount: this.totals.steps,
      toolCount: this.totals.tools,
      errorCount: this.totals.errors,
      deniedCount: this.totals.denied,
      tools: [...this.tools.values()].sort((a, b) => b.count - a.count),
      usage: { ...this.usage },
      mainUsage: { ...this.mainUsage },
      cost: { usd: this.cost, unpricedModels: [...this.unpriced], pricesAsOf: PRICES_AS_OF },
      hiddenLines: this.totals.hidden,
      rawLines: this.totals.raw,
      lanesTotal: lanes.length,
      lanesRead: lanes.filter(lane => lane.state === "ready" || lane.state === "failed").length,
    };
    this.emit({ type: "summary", summary, activity: buildActivity(times, this.tokenPoints, this.toolPoints) });
  }
}
