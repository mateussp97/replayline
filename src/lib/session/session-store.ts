import type { FromWorker, SessionFiles, ToWorker } from "@/workers/worker-protocol";
import type { SessionChoice } from "./collect-files";
import { MAIN_LANE, type ActivityData, type Lane, type SearchHit, type SessionSummary, type Step, type StepDetail } from "./session-types";
import { laneKey, stepKey } from "./timeline-rows";

export type SessionStatus = "empty" | "choosing" | "opening" | "reading" | "lanes" | "ready" | "failed";

export interface Selection {
  laneId: string;
  id: number;
}

export interface SessionState {
  status: SessionStatus;
  name: string;
  problem: string | null;
  progress: { readBytes: number; totalBytes: number } | null;
  stopped: boolean;
  steps: Readonly<Record<string, Step[]>>;
  lanes: Lane[];
  summary: SessionSummary | null;
  activity: ActivityData | null;
  expanded: ReadonlySet<string>;
  selected: Selection | null;
  mask: boolean;
  choices: SessionChoice[];
}

const initial: SessionState = {
  status: "empty",
  name: "",
  problem: null,
  progress: null,
  stopped: false,
  steps: {},
  lanes: [],
  summary: null,
  activity: null,
  expanded: new Set(),
  selected: null,
  mask: true,
  choices: [],
};

type SearchListener = (hits: SearchHit[], complete: boolean) => void;

/**
 * Holds the open session on the page. It lives outside React, so the file survives the move from the home page to the
 * session page. Nothing is written to disk or sent anywhere: a reload forgets it.
 */
class SessionStore {
  private state = initial;
  private readonly listeners = new Set<() => void>();
  private worker: Worker | null = null;
  private nextRequest = 1;
  private readonly details = new Map<number, (detail: StepDetail | null) => void>();
  private readonly searches = new Map<number, SearchListener>();

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getState = (): SessionState => this.state;
  readonly getServerState = (): SessionState => initial;

  choose(choices: SessionChoice[]): void {
    this.stopWorker();
    this.set({ ...initial, mask: this.state.mask, status: "choosing", choices });
  }

  markOpening(name: string): void {
    this.stopWorker();
    this.set({ ...initial, mask: this.state.mask, status: "opening", name });
  }

  open(files: SessionFiles, name = files.name): void {
    this.stopWorker();
    this.set({ ...initial, mask: this.state.mask, status: "reading", name, progress: { readBytes: 0, totalBytes: files.main.size } });
    const worker = new Worker(new URL("../../workers/session-worker.ts", import.meta.url), { type: "module" });
    worker.addEventListener("message", (event: MessageEvent<FromWorker>) => this.receive(event.data));
    worker.addEventListener("error", event => this.fail(event.message || "The reader stopped unexpectedly."));
    this.worker = worker;
    this.send({ type: "open", files, mask: this.state.mask });
  }

  fail(problem: string): void {
    this.stopWorker();
    this.set({ status: "failed", problem, progress: null });
  }

  close(): void {
    this.stopWorker();
    this.set({ ...initial, mask: this.state.mask });
  }

  cancel(): void {
    this.set({ stopped: true });
    this.send({ type: "cancel" });
  }

  setMask(mask: boolean): void {
    this.set({ mask });
    this.send({ type: "mask", mask });
  }

  select(selected: Selection | null): void {
    this.set({ selected });
  }

  /** Opens or closes a call that started subagents, or a single subagent. */
  toggle(key: string, lanes: Lane[], open = !this.state.expanded.has(key)): void {
    const expanded = new Set(this.state.expanded);
    if (open) expanded.add(key);
    else expanded.delete(key);
    this.set({ expanded });
    // A call with several subagents shows one row for each, so only a single one is read right away.
    const only = lanes.length === 1 ? lanes[0] : undefined;
    if (open && only && !this.state.steps[only.id]) this.send({ type: "open-lane", laneId: only.id });
  }

  /** Opens every level above a step, so it can be shown. */
  reveal(laneId: string): void {
    const expanded = new Set(this.state.expanded);
    const wanted: string[] = [];
    let current = this.state.lanes.find(lane => lane.id === laneId);
    for (let level = 0; current && level < 8; level += 1) {
      const lane = current;
      expanded.add(laneKey(lane.id));
      wanted.push(lane.id);
      const parent = Object.values(this.state.steps).flat().find(step => (lane.toolUseId ? step.toolUseId === lane.toolUseId : lane.runId !== null && step.runId === lane.runId));
      if (parent) expanded.add(stepKey(parent.laneId, parent.id));
      current = parent && parent.laneId !== MAIN_LANE ? this.state.lanes.find(candidate => candidate.id === parent.laneId) : undefined;
    }
    this.set({ expanded });
    for (const id of wanted) if (!this.state.steps[id]) this.send({ type: "open-lane", laneId: id });
  }

  readDetail(selection: Selection): Promise<StepDetail | null> {
    return new Promise(resolve => {
      const requestId = this.nextRequest++;
      this.details.set(requestId, resolve);
      this.send({ type: "detail", requestId, ...selection });
    });
  }

  /** Starts a search. The worker drops the previous one. */
  search(query: string, listener: SearchListener): () => void {
    const requestId = this.nextRequest++;
    this.searches.clear();
    this.searches.set(requestId, listener);
    this.send({ type: "search", requestId, query });
    return () => this.searches.delete(requestId);
  }

  private receive(message: FromWorker): void {
    switch (message.type) {
      case "progress":
        this.set({ progress: { readBytes: message.readBytes, totalBytes: message.totalBytes } });
        break;
      case "steps":
        this.set({ steps: { ...this.state.steps, [message.laneId]: this.mergeSteps(message) } });
        break;
      case "lanes":
        this.set({ lanes: message.lanes });
        break;
      case "summary":
        this.set({ summary: message.summary, activity: message.activity });
        break;
      case "main-done":
        this.set({ status: "lanes" });
        break;
      case "done":
        this.set({ status: "ready", progress: null });
        break;
      case "failed":
        this.set({ status: "failed", problem: message.message, progress: null });
        break;
      case "detail":
        this.details.get(message.requestId)?.(message.detail);
        this.details.delete(message.requestId);
        break;
      case "search":
        this.searches.get(message.requestId)?.(message.hits, message.complete);
        if (message.complete) this.searches.delete(message.requestId);
        break;
    }
  }

  private mergeSteps({ laneId, steps, patches }: Extract<FromWorker, { type: "steps" }>): Step[] {
    const current = this.state.steps[laneId] ?? [];
    // A lane that is opened again arrives whole, starting from its first step.
    const merged = steps[0]?.id === 0 ? [...steps] : [...current, ...steps];
    for (const patch of patches) {
      const step = merged[patch.id];
      if (step) merged[patch.id] = { ...step, ...patch };
    }
    return merged;
  }

  private set(change: Partial<SessionState>): void {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }

  private send(message: ToWorker): void {
    this.worker?.postMessage(message);
  }

  private stopWorker(): void {
    this.worker?.terminate();
    this.worker = null;
    for (const resolve of this.details.values()) resolve(null);
    this.details.clear();
    this.searches.clear();
  }
}

export const sessionStore = new SessionStore();
