/**
 * Writes the sample sessions in public/samples. Everything here is invented: the app, the files, the output and the keys.
 *
 *   pnpm samples                          writes the three samples
 *   pnpm samples --huge /tmp/huge.jsonl   writes a 1 GB session for load tests, outside the repo
 */
import { createWriteStream, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { once } from "node:events";

type Json = Record<string, unknown>;

/** Small seeded generator, so every run writes the same bytes. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

interface ToolOptions {
  seconds?: number;
  error?: boolean;
  result?: unknown;
  extra?: Json;
}

interface WriterOptions {
  sessionId: string;
  start: string;
  seed: number;
  model?: string;
  agentId?: string;
}

class SessionWriter {
  readonly lines: string[] = [];
  private clock: number;
  private parent: string | null = null;
  private count = 0;
  private context = 14_000;
  private readonly random: () => number;
  private readonly options: WriterOptions;

  constructor(options: WriterOptions) {
    this.options = options;
    this.clock = Date.parse(options.start);
    this.random = seeded(options.seed);
  }

  get time(): number {
    return this.clock;
  }

  id(prefix: string): string {
    this.count += 1;
    return `${prefix}_${this.options.seed.toString(36)}${this.count.toString(36).padStart(5, "0")}`;
  }

  wait(seconds: number): this {
    this.clock += Math.round(seconds * 1000);
    return this;
  }

  raw(line: Json | string): this {
    this.lines.push(typeof line === "string" ? line : JSON.stringify(line));
    return this;
  }

  private push(type: string, body: Json): void {
    const uuid = this.id("line");
    this.raw({
      parentUuid: this.parent, isSidechain: Boolean(this.options.agentId), ...(this.options.agentId ? { agentId: this.options.agentId } : {}),
      type, ...body, uuid, timestamp: new Date(this.clock).toISOString(), userType: "external", cwd: "/home/ana/harbor-tickets", sessionId: this.options.sessionId, version: "2.1.0", gitBranch: "main",
    });
    this.parent = uuid;
  }

  prompt(text: string): this {
    this.push("user", { message: { role: "user", content: text }, origin: { kind: "human" } });
    return this.wait(2 + this.random() * 3);
  }

  notification(text: string): this {
    this.push("user", { message: { role: "user", content: `<task-notification>${text}</task-notification>` }, origin: { kind: "task-notification" } });
    return this.wait(1);
  }

  attach(type: string): this {
    this.push("attachment", { attachment: { type } });
    return this;
  }

  compact(from: number, to: number): this {
    this.push("system", { subtype: "compact_boundary", content: "Conversation compacted", compactMetadata: { trigger: "auto", preTokens: from, postTokens: to } });
    this.context = to;
    return this.wait(8);
  }

  apiError(status: number, error: string, text: string): this {
    this.push("assistant", { isApiErrorMessage: true, apiErrorStatus: status, error, message: { id: this.id("msg"), model: "<synthetic>", role: "assistant", content: [{ type: "text", text }], usage: { input_tokens: 0, output_tokens: 0 } } });
    return this.wait(20);
  }

  /** One response. Like the real format, it writes a line per block and repeats the usage on each. */
  private respond(blocks: Json[], output: number): void {
    const id = this.id("msg");
    const written = 300 + Math.round(this.random() * 1400);
    blocks.forEach((block, index) => {
      this.push("assistant", {
        message: {
          id, role: "assistant", model: this.options.model ?? "claude-opus-5-5", content: [block],
          usage: {
            input_tokens: 4, output_tokens: index === blocks.length - 1 ? output : Math.min(8, output),
            cache_read_input_tokens: this.context, cache_creation_input_tokens: written,
            cache_creation: { ephemeral_5m_input_tokens: written, ephemeral_1h_input_tokens: 0 },
          },
        },
      });
      this.wait(0.4 + this.random());
    });
    this.context += written + output;
  }

  say(text: string, thinking?: string): this {
    this.respond([...(thinking === undefined ? [] : [{ type: "thinking", thinking, signature: "synthetic" }]), { type: "text", text }], 40 + Math.round(text.length / 3.5));
    return this.wait(1);
  }

  tool(name: string, input: Json, output: unknown, options: ToolOptions = {}): string {
    const [id] = this.tools([{ name, input, output, options }]);
    return id ?? "";
  }

  think(thinking: string, name: string, input: Json, output: unknown, options: ToolOptions = {}): string {
    const [id] = this.tools([{ name, input, output, options }], thinking);
    return id ?? "";
  }

  /** Calls in the same response run side by side, and each result lands when its call ends. */
  tools(calls: { name: string; input: Json; output: unknown; options?: ToolOptions }[], thinking?: string): string[] {
    const ids = calls.map(() => this.id("toolu"));
    this.respond([
      ...(thinking === undefined ? [] : [{ type: "thinking", thinking, signature: "synthetic" }]),
      ...calls.map((call, index) => ({ type: "tool_use", id: ids[index], name: call.name, input: call.input })),
    ], 60 + Math.round(JSON.stringify(calls.map(call => call.input)).length / 3.2));
    const began = this.clock;
    const ends = calls.map((call, index) => ({ call, id: ids[index], end: began + (call.options?.seconds ?? 0.1 + this.random() * 0.6) * 1000 })).sort((a, b) => a.end - b.end);
    for (const { call, id, end } of ends) {
      this.clock = Math.round(end);
      this.context += Math.round(JSON.stringify(call.output).length / 3.6);
      this.push("user", {
        message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: call.output, ...(call.options?.error ? { is_error: true } : {}) }] },
        ...(call.options?.result === undefined ? {} : { toolUseResult: call.options.result }), ...call.options?.extra,
      });
    }
    this.wait(0.8 + this.random() * 2);
    return ids;
  }

  read(path: string, content: string): this {
    const numbered = content.split("\n").map((line, index) => `${String(index + 1).padStart(6)}\t${line}`).join("\n");
    this.tool("Read", { file_path: `/home/ana/harbor-tickets/${path}` }, numbered);
    return this;
  }

  edit(path: string, line: number, before: string, after: string, thinking?: string): this {
    const filePath = `/home/ana/harbor-tickets/${path}`;
    const removed = before.split("\n");
    const added = after.split("\n");
    let head = 0;
    while (head < Math.min(removed.length, added.length) && removed[head] === added[head]) head += 1;
    let tail = 0;
    while (tail < Math.min(removed.length, added.length) - head && removed[removed.length - 1 - tail] === added[added.length - 1 - tail]) tail += 1;
    const hunk = [
      ...removed.slice(0, head).map(text => ` ${text}`),
      ...removed.slice(head, removed.length - tail).map(text => `-${text}`),
      ...added.slice(head, added.length - tail).map(text => `+${text}`),
      ...removed.slice(removed.length - tail).map(text => ` ${text}`),
    ];
    const options: ToolOptions = { result: { filePath, structuredPatch: [{ oldStart: line, oldLines: removed.length, newStart: line, newLines: added.length, lines: hunk }] } };
    const input = { file_path: filePath, old_string: before, new_string: after };
    if (thinking) this.think(thinking, "Edit", input, `The file ${filePath} has been updated.`, options);
    else this.tool("Edit", input, `The file ${filePath} has been updated.`, options);
    return this;
  }

  bash(command: string, output: string, seconds: number, error = false): this {
    this.tool("Bash", { command }, error ? `Exit code 1\n${output}` : output, { seconds, error, result: error ? undefined : { stdout: output, stderr: "", interrupted: false } });
    return this;
  }

  title(text: string): this {
    return this.raw({ type: "ai-title", aiTitle: text, sessionId: this.options.sessionId });
  }

  text(): string {
    return `${this.lines.join("\n")}\n`;
  }
}

const FARE = `import type { Passenger, Sailing } from "./types";

const CHILD_DISCOUNT = 0.5;

export function fareFor(sailing: Sailing, passengers: Passenger[]): number {
  let total = 0;
  for (const passenger of passengers) {
    const base = sailing.priceInCents;
    total += passenger.age < 12 ? base * CHILD_DISCOUNT : base;
  }
  return total / 100;
}`;

const FARE_FIXED = `  let total = 0;
  for (const passenger of passengers) {
    const base = sailing.priceInCents;
    total += passenger.age < 12 ? Math.round(base * CHILD_DISCOUNT) : base;
  }
  return total;
}`;

function bugFix(): Record<string, string> {
  const sessionId = "5a1e0000-0000-4000-8000-000000000001";
  const s = new SessionWriter({ sessionId, start: "2026-03-10T13:04:00Z", seed: 101 });
  s.title("Fix rounding in ferry fares");
  s.attach("environment").attach("skill_listing");
  s.prompt("The fare test for children fails on odd prices. Find out why and fix it. Keep amounts in cents.");
  s.say("I will run the test first to see the failure, then look at the fare code.", "The report says odd prices fail for children. Half of an odd number of cents is not a whole number, so rounding is the first suspect. Run the test before touching anything.");
  s.bash("pnpm vitest run src/fares", "FAIL  src/fares/fare.test.ts > fareFor > charges children half\n\nAssertionError: expected 12.125 to be 1213\n\n  Expected: 1213\n  Received: 12.125\n\n Tests  1 failed | 6 passed (7)", 6.4, true);
  s.tools([
    { name: "Read", input: { file_path: "/home/ana/harbor-tickets/src/fares/fare.ts" }, output: FARE.split("\n").map((line, i) => `${String(i + 1).padStart(6)}\t${line}`).join("\n") },
    { name: "Grep", input: { pattern: "fareFor\\(", path: "/home/ana/harbor-tickets/src" }, output: "src/checkout/summary.tsx:18\nsrc/checkout/receipt.ts:9\nsrc/fares/fare.test.ts:12" },
  ]);
  s.read("src/checkout/summary.tsx", `import { fareFor } from "../fares/fare";\nimport { formatMoney } from "../money";\n\nexport function Summary({ sailing, passengers }: Props) {\n  const total = fareFor(sailing, passengers);\n  return <p>Total: {formatMoney(total * 100)}</p>;\n}`);
  s.say("There are two problems. Half of an odd price leaves a fraction of a cent, and `fareFor` divides by 100 while its callers multiply it back.\n\nI will make `fareFor` return whole cents and fix both callers.");
  s.edit("src/fares/fare.ts", 6, FARE.split("\n").slice(5).join("\n"), FARE_FIXED, "Round each child fare, not the sum, so the receipt lines add up to the total.");
  s.edit("src/checkout/summary.tsx", 5, "  const total = fareFor(sailing, passengers);\n  return <p>Total: {formatMoney(total * 100)}</p>;", "  const total = fareFor(sailing, passengers);\n  return <p>Total: {formatMoney(total)}</p>;");
  s.tool("Edit", { file_path: "/home/ana/harbor-tickets/src/checkout/receipt.ts", old_string: "fareFor(sailing, passengers) * 100", new_string: "fareFor(sailing, passengers)" }, "<tool_use_error>File has not been read yet. Read it first before writing to it.</tool_use_error>", { error: true });
  s.read("src/checkout/receipt.ts", `import { fareFor } from "../fares/fare";\n\nexport function receiptLines(sailing: Sailing, passengers: Passenger[]) {\n  return [\n    { label: sailing.route, cents: 0 },\n    { label: "Total", cents: fareFor(sailing, passengers) * 100 },\n  ];\n}`);
  s.edit("src/checkout/receipt.ts", 6, `    { label: "Total", cents: fareFor(sailing, passengers) * 100 },`, `    { label: "Total", cents: fareFor(sailing, passengers) },`);
  s.bash("pnpm vitest run src/fares src/checkout", "✓ src/fares/fare.test.ts (7 tests) 12ms\n✓ src/checkout/receipt.test.ts (4 tests) 9ms\n✓ src/checkout/summary.test.tsx (3 tests) 41ms\n\n Tests  14 passed (14)", 7.9);
  s.bash("pnpm tsc --noEmit", "", 11.2);
  s.say("Child fares are now correct on odd prices.\n\n- `fareFor` returns whole cents and rounds each child fare.\n- The summary and the receipt no longer multiply by 100.\n- All 14 fare and checkout tests pass, and the types check.");
  s.wait(140);
  s.prompt("Great. Add a test with a 24.25 fare and two children.");
  s.edit("src/fares/fare.test.ts", 31, `  it("charges adults the full price", () => {`, `  it("rounds each child fare on odd prices", () => {\n    const sailing = { route: "North pier", priceInCents: 2425 };\n    expect(fareFor(sailing, [{ age: 8 }, { age: 10 }])).toBe(2426);\n  });\n\n  it("charges adults the full price", () => {`);
  s.bash("pnpm vitest run src/fares", "✓ src/fares/fare.test.ts (8 tests) 13ms\n\n Tests  8 passed (8)", 5.1);
  s.say("Added. Two children on a 24.25 sailing now pay 24.26 in total, because each fare rounds up to 12.13.");
  return { [`${sessionId}.jsonl`]: s.text() };
}

function failedDeploy(): Record<string, string> {
  const sessionId = "5a1e0000-0000-4000-8000-000000000002";
  const s = new SessionWriter({ sessionId, start: "2026-03-12T18:20:00Z", seed: 202, model: "claude-sonnet-5-5" });
  s.title("Deploy fails on a missing column");
  s.attach("environment");
  s.prompt("The staging deploy has been failing since this afternoon. Find the cause and get it green.");
  s.think("Start from the pipeline output, not from the code.", "Bash", { command: "harborctl deploys logs --env staging --last" }, "build    ok     41s\nmigrate  ok      6s\nrelease  ok     12s\nhealth   FAILED  30s\n\nhealth check: GET /api/sailings returned 500\nerror: column sailings.gate does not exist", { seconds: 3.2 });
  s.bash("cat .env.staging", "APP_URL=https://staging.harbor-tickets.example\nDATABASE_URL=postgres://harbor:not-a-real-password@db.staging.example:5432/harbor\nSESSION_SECRET=made-up-value-for-this-sample\nFEATURE_GATES=true", 0.2);
  s.tools([
    { name: "Bash", input: { command: "ls db/migrations | tail -4" }, output: "0031_sailings_index.sql\n0032_refunds.sql\n0033_gate_column.sql\n0034_notices.sql" },
    { name: "Read", input: { file_path: "/home/ana/harbor-tickets/db/migrations/0033_gate_column.sql" }, output: "     1\t-- adds the boarding gate\n     2\talter table sailing add column gate text;" },
  ]);
  s.say("The health check fails because `sailings.gate` does not exist. Migration 0033 alters `sailing`, without the final s. Staging still has an old table with that name, so the migration ran without an error and changed the wrong one.");
  s.bash("harborctl db query --env staging \"select version from schema_migrations order by 1 desc limit 2\"", "connection refused: db.staging.example:5432", 10.1, true);
  s.bash("harborctl db tunnel --env staging --background", "tunnel ready on localhost:6543", 4.4);
  s.bash("harborctl db query --env staging --port 6543 \"select version from schema_migrations order by 1 desc limit 2\"", "0034\n0033", 1.3);
  s.tool("Write", { file_path: "/home/ana/harbor-tickets/db/migrations/0035_gate_column_again.sql", content: "-- 0033 changed the old \"sailing\" table by mistake\nalter table sailing drop column if exists gate;\nalter table sailings add column if not exists gate text;\n" }, "File created successfully.", { result: { type: "create", filePath: "/home/ana/harbor-tickets/db/migrations/0035_gate_column_again.sql", originalFile: null, structuredPatch: [] } });
  s.bash("pnpm db:migrate --dry-run", "ERROR: syntax check failed\n0035_gate_column_again.sql:2 relation \"sailing\" does not exist\nhint: the local database never had this table", 3.8, true);
  s.edit("db/migrations/0035_gate_column_again.sql", 1, "-- 0033 changed the old \"sailing\" table by mistake\nalter table sailing drop column if exists gate;\nalter table sailings add column if not exists gate text;", "-- 0033 changed the old \"sailing\" table by mistake\nalter table if exists sailing drop column if exists gate;\nalter table sailings add column if not exists gate text;", "The old table only exists on staging, so the statement has to tolerate both.");
  s.bash("pnpm db:migrate --dry-run", "0035_gate_column_again.sql  ok\n1 migration would run", 3.5);
  s.apiError(429, "rate_limit", "API Error: 429 rate limited, retrying");
  s.bash("pnpm test:db", "FAIL  db/migrations.test.ts > every migration can run twice\n  0033_gate_column.sql: column \"gate\" of relation \"sailing\" already exists\n\n Tests  1 failed | 33 passed (34)", 22.7, true);
  s.say("One test asks every migration to run twice, and 0033 cannot. It already ran on staging, so I will leave its effect alone and only make it safe to repeat.");
  s.read("db/migrations/0033_gate_column.sql", "-- adds the boarding gate\nalter table sailing add column gate text;");
  s.edit("db/migrations/0033_gate_column.sql", 2, "alter table sailing add column gate text;", "alter table if exists sailing add column if not exists gate text;");
  s.bash("pnpm test:db", " Tests  34 passed (34)", 21.9);
  s.tool("Bash", { command: "harborctl db reset --env staging --force" }, "The user doesn't want to proceed with this tool use. The tool use was rejected.", { seconds: 48, error: true, extra: { toolDenialKind: "user-rejected" } });
  s.prompt("Do not reset staging, people are testing on it. Just deploy the new migration.");
  s.say("Understood. I will only deploy, and leave the data as it is.");
  s.raw('{"type":"assistant","uuid":"line_cut","message":{"content":[{"type":"text","text":"This line was cut in the mid');
  s.raw({ type: "weather-report", timestamp: new Date(s.time).toISOString(), note: "A line type this viewer does not know. It shows up as raw." });
  s.bash("harborctl deploys create --env staging --wait", "build    ok     43s\nmigrate  ok      7s\nrelease  FAILED 60s\n\nrelease: image registry timed out", 112, true);
  s.compact(168_000, 22_000);
  s.think("The registry timeout has nothing to do with the change. Retry once before digging.", "Bash", { command: "harborctl deploys create --env staging --wait" }, "build    ok     40s\nmigrate  ok      6s\nrelease  ok     13s\nhealth   ok      4s\n\nstaging is live", { seconds: 66 });
  s.bash("curl -s -H 'Authorization: Bearer sample-token-that-opens-nothing' https://staging.harbor-tickets.example/api/sailings | head -c 120", "[{\"id\":\"s_01\",\"route\":\"North pier\",\"gate\":\"B2\"},{\"id\":\"s_02\",\"route\":\"Old town\",\"gate\":null}]", 0.6);
  s.say("Staging is live again.\n\n1. Migration 0033 added the gate column to an old table named `sailing`.\n2. Migration 0035 adds it to `sailings`, and removes it from the old table where that table exists.\n3. The first deploy after the fix hit a registry timeout. The second one passed its health check.");
  return { [`${sessionId}.jsonl`]: s.text() };
}

interface AgentPlan {
  id: string;
  type: string;
  description: string;
  prompt: string;
  seconds: number;
  failures: number;
  /** Folders this agent works in. */
  areas: string[];
  report: string;
}

function agentRun(sessionId: string, plan: AgentPlan, start: number, seed: number): { text: string; end: number } {
  const random = seeded(seed);
  const a = new SessionWriter({ sessionId, agentId: plan.id, start: new Date(start).toISOString(), seed, model: plan.type === "Explore" ? "claude-haiku-5-5" : "claude-sonnet-5-5" });
  a.prompt(plan.prompt);
  const end = start + plan.seconds * 1000;
  let failures = plan.failures;
  let turn = 0;
  while (a.time < end - 9_000) {
    const area = plan.areas[Math.floor(turn / 3) % plan.areas.length] ?? "fares";
    turn += 1;
    if (turn % 3 === 1) {
      a.tools([
        { name: "Grep", input: { pattern: `${area}Schema`, path: "/home/ana/harbor-tickets/src" }, output: `src/${area}/schema.ts:4\nsrc/${area}/form.tsx:21\nsrc/api/${area}.ts:12` },
        { name: "Read", input: { file_path: `/home/ana/harbor-tickets/src/${area}/form.tsx` }, output: `     1\timport { ${area}Schema } from "./schema";\n     2\t\n     3\texport function ${area}Form() {\n     4\t  return <form action="/api/${area}" />;\n     5\t}` },
      ], `Check how ${area} validates its input.`);
    } else if (turn % 3 === 2 && plan.type !== "Explore") {
      a.edit(`src/${area}/schema.ts`, 4, `export const ${area}Schema = z.object({\n  email: z.string(),\n});`, `export const ${area}Schema = z.object({\n  email: z.email(),\n  phone: z.string().min(8).optional(),\n});`);
    } else if (failures > 0) {
      failures -= 1;
      a.bash(`pnpm vitest run src/${area}`, `FAIL  src/${area}/form.test.tsx > rejects a bad email\n  expected "invalid" to be "Enter a valid email"\n\n Tests  1 failed | 5 passed (6)`, 4 + random() * 5, true);
    } else {
      a.bash(`pnpm vitest run src/${area}`, ` Tests  ${4 + Math.floor(random() * 9)} passed`, 3 + random() * 6);
    }
    a.wait(random() * 4);
  }
  a.say(plan.report);
  return { text: a.text(), end: a.time };
}

function parallelAgents(): Record<string, string> {
  const sessionId = "5a1e0000-0000-4000-8000-000000000003";
  const files: Record<string, string> = {};
  const s = new SessionWriter({ sessionId, start: "2026-03-17T09:30:00Z", seed: 303 });
  s.title("Validate every form with one schema");
  s.attach("environment").attach("agent_listing");
  s.prompt("Every form in the app validates input in its own way. Move them all to shared schemas. Use subagents so it goes faster.");
  s.say("I will map the forms first with three explorers, then split the changes between parallel agents and review the result.", "Six areas have forms. Exploring is read only, so it can run in parallel. The edits touch separate folders, so they can too.");

  const launch = (plans: AgentPlan[], seed: number) => {
    const start = s.time + 2_000;
    const runs = plans.map((plan, index) => ({ plan, ...agentRun(sessionId, plan, start + index * 700, seed + index) }));
    const ids = s.tools(runs.map(({ plan, end }) => ({
      name: "Agent", input: { description: plan.description, prompt: plan.prompt, subagent_type: plan.type }, output: [{ type: "text", text: plan.report }],
      options: { seconds: (end - start) / 1000 + 2, result: { status: "completed", agentId: plan.id, agentType: plan.type } },
    })));
    runs.forEach(({ plan, text }, index) => {
      files[`${sessionId}/subagents/agent-${plan.id}.jsonl`] = text;
      files[`${sessionId}/subagents/agent-${plan.id}.meta.json`] = `${JSON.stringify({ agentType: plan.type, description: plan.description, toolUseId: ids[index], spawnDepth: 1 })}\n`;
    });
  };

  launch([
    { id: "a01checkout", areas: ["checkout", "fares"], type: "Explore", description: "Map checkout and fare forms", prompt: "List every form in src/checkout and src/fares, and how each one validates input.", seconds: 58, failures: 0, report: "Checkout has three forms and fares has one. All four check fields by hand inside the submit handler." },
    { id: "a02accounts", areas: ["accounts", "notices"], type: "Explore", description: "Map account and notice forms", prompt: "List every form in src/accounts and src/notices, and how each one validates input.", seconds: 41, failures: 0, report: "Accounts has two forms with regular expressions. Notices has one form with no validation at all." },
    { id: "a03api", areas: ["sailings", "accounts", "checkout"], type: "Explore", description: "Find the API checks to match", prompt: "Find which fields the API rejects, so the schemas agree with it.", seconds: 72, failures: 0, report: "The API rejects bad emails, phones shorter than 8 digits and sailings in the past." },
  ], 400);

  s.say("Seven forms in four areas. Email, phone and date are the shared fields, so they go in one file first.");
  s.tool("Write", { file_path: "/home/ana/harbor-tickets/src/validation/fields.ts", content: "import { z } from \"zod\";\n\nexport const email = z.email(\"Enter a valid email\");\nexport const phone = z.string().min(8, \"Enter at least 8 digits\");\nexport const futureDate = z.coerce.date().min(new Date(), \"Choose a date from today on\");\n" }, "File created successfully.", { result: { type: "create", filePath: "/home/ana/harbor-tickets/src/validation/fields.ts", originalFile: null, structuredPatch: [] } });
  s.bash("pnpm tsc --noEmit", "", 9.3);

  launch([
    { id: "b01checkout", areas: ["checkout"], type: "general-purpose", description: "Move checkout forms", prompt: "Move the three checkout forms to shared schemas. Run their tests.", seconds: 168, failures: 2, report: "The three checkout forms use shared schemas. Two tests expected the old message and were updated." },
    { id: "b02fares", areas: ["fares"], type: "general-purpose", description: "Move the fares form", prompt: "Move the fares form to shared schemas. Run its tests.", seconds: 74, failures: 0, report: "The fares form uses the shared schema. Its tests pass." },
    { id: "b03accounts", areas: ["accounts"], type: "general-purpose", description: "Move account forms", prompt: "Move the two account forms to shared schemas. Run their tests.", seconds: 121, failures: 1, report: "Both account forms use shared schemas. One test covered a looser email rule and was fixed." },
    { id: "b04notices", areas: ["notices"], type: "general-purpose", description: "Add checks to the notices form", prompt: "Add validation to the notices form with shared schemas. Add tests.", seconds: 96, failures: 1, report: "The notices form now checks its fields, with four new tests." },
  ], 500);

  s.wait(420);
  s.prompt("Looks good so far. Review the changes before I open the pull request.");
  const runId = "wf_sample-review";
  const reviewStart = s.time + 4_000;
  const reviewers: AgentPlan[] = [
    { id: "c01bugs", areas: ["fares", "checkout"], type: "workflow-subagent", description: "review:bugs", prompt: "Look for behavior changes in the diff.", seconds: 88, failures: 1, report: "One finding: the fares form now rejects an empty phone, which used to be optional." },
    { id: "c02a11y", areas: ["notices", "accounts"], type: "workflow-subagent", description: "review:accessibility", prompt: "Check that each error message is announced.", seconds: 64, failures: 0, report: "No findings. Every message is linked to its field." },
    { id: "c03tests", areas: ["sailings", "fares"], type: "workflow-subagent", description: "review:tests", prompt: "Check that new rules have tests.", seconds: 79, failures: 0, report: "One finding: the date rule has no test." },
  ];
  s.tool("Workflow", { name: "review-changes", description: "Review the diff for bugs, accessibility and tests" }, "Workflow started in the background.", { result: { status: "async_launched", runId, workflowName: "review-changes" } });
  const reviewRuns = reviewers.map((plan, index) => ({ plan, ...agentRun(sessionId, plan, reviewStart + index * 400, 600 + index) }));
  for (const { plan, text } of reviewRuns) {
    files[`${sessionId}/subagents/workflows/${runId}/agent-${plan.id}.jsonl`] = text;
    files[`${sessionId}/subagents/workflows/${runId}/agent-${plan.id}.meta.json`] = `${JSON.stringify({ agentType: plan.type, inWorkflowRun: true })}\n`;
  }
  files[`${sessionId}/subagents/workflows/${runId}/journal.jsonl`] = `${reviewers.flatMap(plan => [{ type: "started", key: plan.id, agentId: plan.id, label: plan.description, phase: "Review" }, { type: "result", key: plan.id, agentId: plan.id, result: plan.report }]).map(line => JSON.stringify(line)).join("\n")}\n`;
  s.wait((Math.max(...reviewRuns.map(run => run.end)) - s.time) / 1000 + 3);
  s.notification("Workflow review-changes finished with 2 findings");
  s.say("The review found two things worth fixing: the fares phone became required, and the date rule has no test.");
  s.read("src/fares/schema.ts", "import { z } from \"zod\";\nimport { email, phone } from \"../validation/fields\";\n\nexport const faresSchema = z.object({\n  email,\n  phone,\n});");
  s.edit("src/fares/schema.ts", 4, "export const faresSchema = z.object({\n  email,\n  phone,\n});", "export const faresSchema = z.object({\n  email,\n  phone: phone.optional(),\n});");
  s.edit("src/validation/fields.test.ts", 22, "describe(\"phone\", () => {", "describe(\"futureDate\", () => {\n  it(\"rejects yesterday\", () => {\n    const yesterday = new Date(Date.now() - 86_400_000);\n    expect(futureDate.safeParse(yesterday).success).toBe(false);\n  });\n});\n\ndescribe(\"phone\", () => {");
  s.bash("pnpm vitest run", " Test Files  19 passed (19)\n      Tests  143 passed (143)", 18.6);
  s.bash("pnpm lint && pnpm tsc --noEmit", "", 14.8);
  s.say("All seven forms now share one set of schemas.\n\n- Four agents moved the forms, each in its own folder.\n- The review caught a phone field that had become required. It is optional again.\n- The date rule has a test, and all 143 tests pass.");
  files[`${sessionId}.jsonl`] = s.text();
  return files;
}

async function writeHuge(path: string, targetBytes: number): Promise<void> {
  const out = createWriteStream(path);
  const random = seeded(909);
  let written = 0;
  let part = 0;
  let start = Date.parse("2026-01-05T08:00:00Z");
  while (written < targetBytes) {
    part += 1;
    const s = new SessionWriter({ sessionId: "5a1e0000-0000-4000-8000-00000000ffff", start: new Date(start).toISOString(), seed: 10_000 + part });
    s.prompt(`Part ${part}: check the import of the sailing schedule.`);
    for (let i = 0; i < 60; i += 1) {
      const rows = Array.from({ length: 40 + Math.floor(random() * 260) }, (_, row) => `{"id":"s_${part}_${i}_${row}","route":"Pier ${row % 9}","seats":${Math.floor(random() * 400)},"note":"line\\twith \\"quotes\\" and acentuação"}`).join("\n");
      const failed = random() < 0.02;
      s.tool("Bash", { command: `harborctl schedule export --page ${part * 60 + i}` }, failed ? `Exit code 1\n${rows}` : rows, { seconds: 1 + random() * 20, error: failed, result: failed ? undefined : { stdout: rows, stderr: "", interrupted: false } });
      s.attach("total_tokens_reminder");
      s.raw({ type: "mode", mode: "default" });
    }
    s.say("This page of the schedule matches.");
    start = s.time + random() * 3_600_000;
    const text = s.text();
    written += Buffer.byteLength(text);
    if (!out.write(text)) await once(out, "drain");
  }
  out.end();
  await once(out, "finish");
  console.log(`${path}: ${(written / 1e9).toFixed(2)} GB`);
}

const hugeAt = process.argv.indexOf("--huge");
if (hugeAt !== -1) {
  await writeHuge(resolve(process.argv[hugeAt + 1] ?? "huge.jsonl"), Number(process.argv[hugeAt + 2] ?? 1e9));
} else {
  const root = resolve("public/samples");
  rmSync(root, { recursive: true, force: true });
  const samples = { "bug-fix": bugFix(), "failed-deploy": failedDeploy(), "parallel-agents": parallelAgents() };
  const manifest: Record<string, string[]> = {};
  for (const [name, files] of Object.entries(samples)) {
    for (const [path, text] of Object.entries(files)) {
      const target = join(root, name, path);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, text);
    }
    manifest[name] = Object.keys(files).sort();
    console.log(`${name}: ${manifest[name].length} files, ${Object.values(files).reduce((sum, text) => sum + text.length, 0)} bytes`);
  }
  writeFileSync(join(root, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
}
