/** Builders for synthetic session lines. Nothing here comes from a real session. */
let counter = 0;
const BASE = Date.parse("2026-03-02T09:00:00.000Z");

export const at = (seconds: number) => new Date(BASE + seconds * 1000).toISOString();

const envelope = (type: string, seconds: number) => {
  counter += 1;
  return { parentUuid: counter > 1 ? `uuid-${counter - 1}` : null, isSidechain: false, type, uuid: `uuid-${counter}`, timestamp: at(seconds), sessionId: "session-1", version: "2.1.0" };
};

export const prompt = (text: string, seconds = 0, extra: object = {}) => ({ ...envelope("user", seconds), message: { role: "user", content: text }, ...extra });

export const assistant = (id: string, block: object, seconds = 0, usage: object = {}, extra: object = {}) => ({
  ...envelope("assistant", seconds),
  message: { id, role: "assistant", model: "claude-opus-5-5", content: [block], usage: { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 100, cache_creation_input_tokens: 0, ...usage } },
  ...extra,
});

export const toolUse = (id: string, name: string, input: object) => ({ type: "tool_use", id, name, input });

export const toolResult = (id: string, content: unknown, seconds = 0, options: { isError?: boolean; result?: unknown; extra?: object } = {}) => ({
  ...envelope("user", seconds),
  message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content, ...(options.isError ? { is_error: true } : {}) }] },
  ...(options.result === undefined ? {} : { toolUseResult: options.result }),
  ...options.extra,
});

export const toJsonl = (lines: (object | string)[]) => `${lines.map(line => (typeof line === "string" ? line : JSON.stringify(line))).join("\n")}\n`;
export const toBlob = (lines: (object | string)[]) => new Blob([toJsonl(lines)]);
