import { describe, expect, it } from "vitest";
import { groupSessions, checkChoices } from "@/lib/session/collect-files";
import { buildRows, findFailure, type TimelineInput } from "@/lib/session/timeline-rows";
import type { Lane, Step } from "@/lib/session/session-types";

const step = (id: number, change: Partial<Step> = {}): Step => ({
  id, laneId: "main", kind: "tool", name: "Bash", title: `step ${id}`, status: "ok", statusNote: null, startedAt: id * 1000, durationMs: 500, toolUseId: `call-${id}`, runId: null, quiet: false, ...change,
});
const lane = (id: string, change: Partial<Lane> = {}): Lane => ({
  id, toolUseId: null, runId: null, agentType: "Explore", label: id, model: null, state: "ready", stepCount: 1, toolCount: 1, errorCount: 0, startedAt: null, endedAt: null, tokens: 0, ...change,
});
const rows = (input: Partial<TimelineInput>) => buildRows({ steps: {}, lanes: [], expanded: new Set(), tools: new Set(), errorsOnly: false, showQuiet: false, ...input });
const keys = (input: Partial<TimelineInput>) => rows(input).map(row => row.key);

describe("buildRows", () => {
  it("shows a long pause between two steps", () => {
    const result = rows({ steps: { main: [step(0), step(1, { startedAt: 3_600_000 })] } });
    expect(result.map(row => row.type)).toEqual(["step", "pause", "step"]);
    expect(result[1]).toMatchObject({ ms: 3_599_500 });
  });

  it("hides quiet steps until they are asked for", () => {
    const steps = { main: [step(0), step(1, { quiet: true })] };
    expect(keys({ steps })).toEqual(["main:0"]);
    expect(keys({ steps, showQuiet: true })).toEqual(["main:0", "main:1"]);
  });

  it("puts a subagent under the call that started it", () => {
    const input = { steps: { main: [step(0), step(1)], a: [step(0, { laneId: "a" })] }, lanes: [lane("a", { toolUseId: "call-0" })] };
    expect(keys(input)).toEqual(["main:0", "main:1"]);
    expect(keys({ ...input, expanded: new Set(["main:0"]) })).toEqual(["main:0", "a:0", "main:1"]);
  });

  it("gives each agent of a workflow run its own row", () => {
    const input = { steps: { main: [step(0, { runId: "wf" })], b: [step(0, { laneId: "b" })] }, lanes: [lane("a", { runId: "wf" }), lane("b", { runId: "wf" })] };
    expect(keys({ ...input, expanded: new Set(["main:0", "lane:a", "lane:b"]) })).toEqual(["main:0", "lane:a", "lane:a:note", "lane:b", "b:0"]);
  });

  it("still shows a subagent that nothing points to", () => {
    expect(keys({ steps: { main: [step(0)] }, lanes: [lane("lost")] })).toEqual(["main:0", "lane:lost"]);
  });

  it("filters by tool and by errors", () => {
    const steps = { main: [step(0), step(1, { name: "Read" }), step(2, { status: "error" }), step(3, { toolUseId: "agent" })] };
    const lanes = [lane("a", { toolUseId: "agent", errorCount: 2 })];
    expect(keys({ steps, lanes, tools: new Set(["Read"]) })).toEqual(["main:1"]);
    expect(keys({ steps, lanes, errorsOnly: true })).toEqual(["main:2", "main:3"]);
  });
});

describe("findFailure", () => {
  const list = rows({ steps: { main: [step(0), step(1, { status: "error" }), step(2, { status: "denied" }), step(3, { status: "error" })] } });

  it("walks the failures in both directions and goes around", () => {
    expect(findFailure(list, -1)).toBe(1);
    expect(findFailure(list, 1)).toBe(3);
    expect(findFailure(list, 3)).toBe(1);
    expect(findFailure(list, 3, -1)).toBe(1);
  });

  it("reports when nothing failed", () => {
    expect(findFailure(rows({ steps: { main: [step(0)] } }), -1)).toBe(-1);
    expect(findFailure([], -1)).toBe(-1);
  });
});

describe("groupSessions", () => {
  const file = (path: string, text = "{}") => ({ path, file: new File([text], path.split("/").at(-1) ?? "") });

  it("joins a session with the folder that shares its name", () => {
    const found = [
      file("one.jsonl"), file("two.jsonl"), file("one/subagents/agent-a.jsonl"), file("one/subagents/agent-a.meta.json"),
      file("one/subagents/workflows/wf_1/agent-b.jsonl"), file("one/subagents/workflows/wf_1/journal.jsonl"), file("one/tool-results/x.txt"),
    ];
    const one = groupSessions(found).find(choice => choice.files.name === "one");
    expect(one?.files.lanes.map(entry => [entry.id, entry.runId, entry.meta !== null])).toEqual([["a", null, true], ["b", "wf_1", false]]);
    expect(one?.files.journals).toHaveLength(1);
    expect(groupSessions(found)).toHaveLength(2);
  });

  it("finds the same session inside a project folder", () => {
    const [choice] = groupSessions([file("project/one.jsonl"), file("project/one/subagents/agent-a.jsonl")]);
    expect(choice?.files.lanes).toHaveLength(1);
  });

  it.each([
    [[], "no files"],
    [[file("notes.txt")], "not a session"],
    [[file("one.jsonl", "")], "empty"],
    [[file("one/subagents/agent-a.jsonl")], "only has the subagents"],
  ])("explains a drop it cannot open", (found, reason) => {
    expect(() => checkChoices(found, groupSessions(found))).toThrow(reason);
  });
});
