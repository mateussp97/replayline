import { openAsBlob } from "node:fs";
import { basename, join } from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "../../public/samples/manifest.json";
import { groupSessions } from "@/lib/session/collect-files";
import { SAMPLES, type SampleId } from "@/lib/session/sample-catalog";
import { SessionEngine } from "@/lib/session/session-engine";
import type { FromWorker } from "@/workers/worker-protocol";

async function read(id: SampleId) {
  const found = await Promise.all(manifest[id].map(async path => ({ path, file: new File([await openAsBlob(join("public/samples", id, path))], basename(path)) })));
  const messages: FromWorker[] = [];
  const engine = new SessionEngine(message => messages.push(message));
  const [choice] = groupSessions(found);
  if (!choice) throw new Error("no session");
  await engine.open(choice.files);
  const summary = messages.findLast(message => message.type === "summary")?.summary;
  const steps = messages.flatMap(message => (message.type === "steps" && message.laneId === "main" ? message.steps : []));
  return { engine, messages, summary, steps };
}

describe("samples", () => {
  it.each(SAMPLES)("$name opens with a title, a price and no unknown models", async ({ id }) => {
    const { summary, messages } = await read(id);
    expect(messages.at(-1)).toEqual({ type: "done" });
    expect(summary?.title).toBeTruthy();
    expect(summary?.cost).toMatchObject({ unpricedModels: [] });
    expect(summary?.cost.usd).toBeGreaterThan(0);
  });

  it("the failed deploy has what its description says, plus a broken line and an unknown type", async () => {
    const { summary, steps } = await read("failed-deploy");
    expect(summary).toMatchObject({ errorCount: 5, deniedCount: 1, rawLines: 2 });
    expect(steps.filter(step => step.kind === "raw").map(step => step.name)).toEqual(["Broken line", "weather-report"]);
  });

  it("hides the made up secrets of the failed deploy", async () => {
    const { engine, steps, messages } = await read("failed-deploy");
    const env = steps.find(step => step.title.includes(".env.staging"));
    const detail = await engine.detail("main", env?.id ?? -1);
    expect(detail?.output?.text).toContain("APP_URL=https://staging.harbor-tickets.example");
    for (const secret of ["not-a-real-password", "made-up-value-for-this-sample", "sample-token-that-opens-nothing"]) {
      expect(JSON.stringify([detail, messages])).not.toContain(secret);
    }
  });

  it("the parallel sample links all ten subagents", async () => {
    const { summary, messages } = await read("parallel-agents");
    const lanes = messages.findLast(message => message.type === "lanes")?.lanes ?? [];
    expect(summary).toMatchObject({ lanesTotal: 10, lanesRead: 10 });
    expect(lanes.every(lane => lane.toolUseId !== null || lane.runId !== null)).toBe(true);
  });
});
