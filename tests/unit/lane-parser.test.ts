import { describe, expect, it } from "vitest";
import { LaneParser } from "@/lib/parser/lane-parser";
import { readLines } from "@/lib/parser/line-reader";
import { assistant, at, prompt, toBlob, toolResult, toolUse } from "./session-lines";

async function parse(lines: (object | string)[]) {
  const parser = new LaneParser("main");
  await readLines(toBlob(lines), (...line) => parser.readLine(...line));
  return parser;
}

describe("LaneParser", () => {
  it("joins a call with its result and measures how long it took", async () => {
    const { steps } = await parse([
      prompt("Fix the login test"),
      assistant("m1", toolUse("t1", "Bash", { command: "pnpm test", description: "Run tests" }), 2),
      toolResult("t1", "3 passed", 14.5),
    ]);
    expect(steps).toHaveLength(2);
    expect(steps[1]).toMatchObject({ kind: "tool", name: "Bash", title: "pnpm test", status: "ok", durationMs: 12_500 });
  });

  it("tells failures from refusals", async () => {
    const { steps } = await parse([
      assistant("m1", toolUse("t1", "Bash", { command: "pnpm build" })),
      toolResult("t1", "Exit code 2\nType error", 1, { isError: true }),
      assistant("m2", toolUse("t2", "Edit", { file_path: "/app/src/a.ts" }), 2),
      toolResult("t2", "<tool_use_error>File has not been read yet</tool_use_error>", 3, { isError: true }),
      assistant("m3", toolUse("t3", "Bash", { command: "rm -rf dist" }), 4),
      toolResult("t3", "The user doesn't want to proceed with this tool use.", 5, { isError: true }),
      assistant("m4", toolUse("t4", "Bash", { command: "chmod 1 x" }), 6),
      toolResult("t4", "Exit code 1\nchmod: Permission denied", 7, { isError: true }),
    ]);
    expect(steps.map(step => [step.status, step.statusNote])).toEqual([["error", "Exit code 2"], ["error", "Tool error"], ["denied", "Not allowed"], ["error", "Exit code 1"]]);
  });

  it("counts a response once, with the usage of its last line", async () => {
    const { responses } = await parse([
      assistant("m1", { type: "thinking", thinking: "Plan" }, 0, { output_tokens: 5 }),
      assistant("m1", { type: "text", text: "Done" }, 1, { output_tokens: 80 }),
      assistant("m2", { type: "text", text: "Bye" }, 2, { output_tokens: 7, cache_creation_input_tokens: 50, cache_creation: { ephemeral_1h_input_tokens: 40, ephemeral_5m_input_tokens: 10 } }),
    ]);
    expect([...responses.values()].map(response => response.usage.output)).toEqual([80, 7]);
    expect(responses.get("m2")?.usage).toMatchObject({ cacheWrite5m: 10, cacheWrite1h: 40 });
  });

  it("shows broken lines as raw and keeps reading", async () => {
    const parser = await parse([
      prompt("Start"),
      '{"type":"assistant","message":{"content":[{"type":"te',
      "not json at all",
      "[1,2,3]",
      '{"no":"type"}',
      "\u0000\u0000\u0000",
      assistant("m1", { type: "text", text: "Still here" }, 3),
    ]);
    expect(parser.steps.map(step => step.kind)).toEqual(["prompt", "raw", "raw", "raw", "raw", "raw", "reply"]);
    expect(parser.rawLines).toBe(5);
    expect(parser.sources[1]?.line).toBe(2);
  });

  it("shows unknown line types and unknown blocks as raw", async () => {
    const { steps } = await parse([
      { type: "hologram", timestamp: at(0), beam: true },
      assistant("m1", { type: "telepathy", signal: 4 }, 1),
      { type: 42 },
    ]);
    expect(steps.map(step => [step.kind, step.name])).toEqual([["raw", "hologram"], ["raw", "telepathy block"], ["raw", "Line without a type"]]);
  });

  it("survives fields of the wrong type", async () => {
    const { steps } = await parse([
      { type: "assistant", timestamp: 12, message: { id: 9, model: null, content: [{ type: "tool_use", id: 3, name: 7, input: "x" }, null, "text"], usage: "lots" } },
      { type: "user", timestamp: "yesterday", message: { content: 5 }, origin: "me" },
      { type: "user", message: null },
      { type: "system", subtype: 3, content: { a: 1 } },
      { type: "attachment", attachment: "file" },
    ]);
    expect(steps[0]).toMatchObject({ kind: "tool", name: "Unknown tool", startedAt: null });
    expect(steps.filter(step => step.kind === "raw")).toHaveLength(2);
  });

  it("counts bookkeeping lines without showing them, and reads the title from them", async () => {
    const parser = await parse([
      { type: "mode", mode: "default" },
      { type: "api-request-blob", message: { content: [toolUse("t9", "Bash", { command: "ls" })] } },
      { type: "ai-title", aiTitle: "Fix login", sessionId: "s" },
    ]);
    expect(parser.steps).toHaveLength(0);
    expect(parser.hiddenLines).toBe(3);
    expect(parser.title).toBe("Fix login");
  });

  it("keeps a result whose call is missing, and a call whose result is missing", async () => {
    const { steps } = await parse([
      toolResult("gone", "late output", 1),
      assistant("m1", toolUse("t1", "Read", { file_path: "/a/b/c.ts" }), 2),
    ]);
    expect(steps[0]).toMatchObject({ name: "Result without a call", status: "ok" });
    expect(steps[1]).toMatchObject({ title: "b/c.ts", status: "unfinished", durationMs: null });
  });

  it("separates what the person typed from injected text", async () => {
    const { steps } = await parse([
      prompt("Ship it", 0, { origin: { kind: "human" } }),
      prompt("<task-notification>Build finished</task-notification>", 1, { origin: { kind: "task-notification" } }),
      prompt("<command-name>/compact</command-name>", 2),
      prompt("Caveat", 3, { isMeta: true }),
      prompt("[Request interrupted by user]", 4),
      { type: "system", subtype: "compact_boundary", timestamp: at(5), compactMetadata: { preTokens: 180_000, postTokens: 21_000 } },
      assistant("m1", { type: "thinking", thinking: "", signature: "x" }, 6),
    ]);
    expect(steps.map(step => [step.kind, step.quiet])).toEqual([["prompt", false], ["event", false], ["event", false], ["context", true], ["marker", false], ["marker", false], ["thinking", true]]);
    expect(steps[1]?.title).toBe("Build finished");
    expect(steps[5]?.title).toBe("180K to 21K tokens");
  });

  it("names a session after the words of a prompt, not after the tags around it", async () => {
    const parser = await parse([prompt('<wake reason="mention"><message from="human">Fix the fares</message></wake>')]);
    expect(parser.firstPrompt).toBe("Fix the fares");
    expect(parser.steps[0]).toMatchObject({ kind: "prompt", title: "Fix the fares" });
  });

  it("reports API errors as failed markers", async () => {
    const { steps, responses } = await parse([
      { ...assistant("m1", { type: "text", text: "API Error: rate limited" }), isApiErrorMessage: true, error: "rate_limit", apiErrorStatus: 429 },
    ]);
    expect(steps[0]).toMatchObject({ kind: "marker", name: "API error", status: "error", statusNote: "rate limit 429" });
    expect(responses.size).toBe(0);
  });

  it("hands out new steps once and reports later results as changes", async () => {
    const parser = new LaneParser("main");
    const encoder = new TextEncoder();
    const feed = (line: object) => parser.readLine(encoder.encode(JSON.stringify(line)), 0, 1, 1);
    feed(assistant("m1", toolUse("t1", "Bash", { command: "ls" }), 0));
    expect(parser.take().steps).toHaveLength(1);
    feed(toolResult("t1", "a b", 1));
    expect(parser.take()).toMatchObject({ steps: [], patches: [{ id: 0, status: "ok", durationMs: 1000 }] });
    expect(parser.take()).toEqual({ steps: [], patches: [] });
  });
});
