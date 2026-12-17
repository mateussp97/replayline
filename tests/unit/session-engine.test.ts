import { describe, expect, it } from "vitest";
import { SessionEngine } from "@/lib/session/session-engine";
import { costOf, priceFor } from "@/lib/session/pricing";
import { activeTime } from "@/lib/session/activity";
import type { SearchHit } from "@/lib/session/session-types";
import type { FromWorker, SessionFiles } from "@/workers/worker-protocol";
import { assistant, prompt, toBlob, toolResult, toolUse } from "./session-lines";

const key = "gh" + "p_aB3dE5fG7hJ9kL1mN0pQ2rS4tU6vW8xY";

const files = (): SessionFiles => ({
  name: "demo",
  main: toBlob([
    prompt(`Fix the bug, the token is ${key}`),
    assistant("m1", toolUse("agent-call", "Agent", { description: "Look around", prompt: "Find it" }), 1),
    toolResult("agent-call", "Found it", 60),
    assistant("m2", toolUse("edit", "Edit", { file_path: "/app/src/sum.ts", old_string: "a - b", new_string: "a + b" }), 61),
    toolResult("edit", "Updated", 62, { result: { filePath: "/app/src/sum.ts", structuredPatch: [{ oldStart: 4, newStart: 4, lines: ["-a - b", "+a + b"] }] } }),
    assistant("m3", toolUse("flow", "Workflow", { name: "review" }), 63),
    toolResult("flow", "Started", 64, { result: { runId: "wf_1" } }),
    assistant("m4", { type: "text", text: "The sum now adds." }, 65),
  ]),
  lanes: [
    { id: "a1", runId: null, meta: new Blob([JSON.stringify({ agentType: "Explore", description: "Look around", toolUseId: "agent-call" })]), file: toBlob([
      prompt("Find it", 2),
      assistant("s1", toolUse("grep", "Grep", { pattern: "needle in lane" }), 3),
      toolResult("grep", "Exit code 1", 4, { isError: true }),
    ]) },
    { id: "a2", runId: "wf_1", meta: new Blob(["{broken"]), file: toBlob([prompt("Review", 63), assistant("s2", { type: "text", text: "Fine" }, 64)]) },
  ],
  journals: [toBlob([{ type: "started", agentId: "a2", label: "review:bugs" }, "{bad"])],
});

async function run(mask = true) {
  const messages: FromWorker[] = [];
  const engine = new SessionEngine(message => messages.push(message), mask);
  await engine.open(files());
  const last = <T extends FromWorker["type"]>(type: T) => messages.findLast((message): message is Extract<FromWorker, { type: T }> => message.type === type);
  return { engine, messages, last };
}

describe("SessionEngine", () => {
  it("adds subagents to the totals and links them to the calls that started them", async () => {
    const { last } = await run();
    expect(last("done")).toBeDefined();
    expect(last("summary")?.summary).toMatchObject({ toolCount: 4, errorCount: 1, lanesTotal: 2, lanesRead: 2, usage: { output: 120 }, mainUsage: { output: 80 } });
    expect(last("lanes")?.lanes).toMatchObject([
      { id: "a1", toolUseId: "agent-call", agentType: "Explore", errorCount: 1, state: "ready", tokens: 130 },
      { id: "a2", runId: "wf_1", label: "review:bugs", state: "ready" },
    ]);
  });

  it("never sends a secret to the page while masking is on", async () => {
    const { engine, messages } = await run();
    const detail = await engine.detail("main", 0);
    const found: SearchHit[][] = [];
    await engine.search(key.slice(0, 12), hits => found.push(hits));
    expect(JSON.stringify([messages, detail])).not.toContain(key);
    expect(found.at(-1)).toEqual([]);
  });

  it("shows the text again when masking is turned off", async () => {
    const { engine, last } = await run();
    engine.setMask(false);
    expect(JSON.stringify(last("steps"))).toContain(key);
    expect((await engine.detail("main", 0))?.text?.text).toContain(key);
  });

  it("reads the diff and the conversation of an edit", async () => {
    const { engine } = await run();
    const detail = await engine.detail("main", 2);
    expect(detail?.diffs).toMatchObject([{ path: "/app/src/sum.ts", added: 1, removed: 1, hasFileLines: true }]);
    expect(detail?.conversation).toMatchObject({ reply: "The sum now adds.", hiddenTools: 0 });
    expect(detail?.conversation?.tools.filter(tool => tool.current).map(tool => tool.name)).toEqual(["Edit"]);
  });

  it("finds text inside subagents and opens their steps", async () => {
    const { engine, last } = await run();
    const found: SearchHit[][] = [];
    await engine.search("NEEDLE in", hits => found.push(hits));
    expect(found.at(-1)).toMatchObject([{ laneId: "a1", id: 1 }]);
    await engine.openLane("a1");
    expect(last("steps")).toMatchObject({ laneId: "a1", complete: true, steps: [{ kind: "prompt" }, { kind: "tool", status: "error" }] });
  });

  it("reads a file with no session in it without failing", async () => {
    const messages: FromWorker[] = [];
    await new SessionEngine(message => messages.push(message)).open({ name: "x", main: new Blob(["hello\nworld"]), lanes: [], journals: [] });
    expect(messages.at(-1)).toEqual({ type: "done" });
  });
});

describe("pricing", () => {
  const usage = { input: 1_000_000, output: 1_000_000, cacheRead: 1_000_000, cacheWrite5m: 1_000_000, cacheWrite1h: 1_000_000 };

  it("prices each kind of token", () => {
    expect(costOf("claude-opus-5-5", usage)).toBeCloseTo(4 + 20 + 0.2 + 5 + 8);
    expect(costOf("claude-opus-5-5", usage, { fast: true, usOnly: true })).toBeCloseTo(37.2 * 2 * 1.1);
  });

  it("uses the long prompt price only above its threshold", () => {
    expect(costOf("claude-haiku-5-5", { ...usage, input: 90_000, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 })).toBeCloseTo(0.509);
    expect(costOf("claude-haiku-5-5", { ...usage, input: 200_000, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 })).toBeCloseTo(2.6);
  });

  it("does not guess the price of a model it does not know", () => {
    expect(priceFor("claude-haiku-4-5-20251001")).toBe(priceFor("claude-haiku-4-5"));
    expect(priceFor("claude-opus-5-9")).toBeNull();
    expect(costOf("another-model", usage)).toBeNull();
  });
});

describe("activeTime", () => {
  it("counts a long pause as five minutes", () => {
    expect(activeTime([0, 60_000, 60_000 + 36_000_000])).toBe(60_000 + 300_000);
  });
});
