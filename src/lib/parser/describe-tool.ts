const MAX_TITLE = 160;

export function oneLine(text: string, max = MAX_TITLE): string {
  // Cut before collapsing, so a message of several megabytes costs the same as a short one.
  const flat = text.slice(0, max * 4).replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The last two parts of a path say which file it is without spelling out the machine's folders. */
export function shortPath(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts.length > 2 ? parts.slice(-2).join("/") : path;
}

/** Input fields that say what a call was about, in order of preference. */
const FIELDS = ["description", "command", "file_path", "path", "notebook_path", "pattern", "query", "url", "subject", "skill", "name", "title", "prompt", "message"];
const PATH_FIELDS = new Set(["file_path", "path", "notebook_path"]);

/** One line that says what a tool call did: the command, the file, the query. */
export function describeToolInput(tool: string, input: unknown): string {
  if (!isRecord(input)) return typeof input === "string" ? oneLine(input) : "";
  const fields = tool === "Bash" ? ["command", "description"] : tool === "Grep" || tool === "Glob" ? ["pattern", "path"] : FIELDS;
  for (const field of fields) {
    const value = input[field];
    if (typeof value === "string" && value.trim()) return PATH_FIELDS.has(field) ? shortPath(value) : oneLine(value);
  }
  for (const value of Object.values(input)) if (typeof value === "string" && value.trim()) return oneLine(value);
  return "";
}

const GENERATED_ID = /^[0-9a-f]{8}[-_][0-9a-f_-]{20,}$/i;

/** "mcp__linear__create_issue" reads better as "linear: create_issue". A connector known only by an id shows just the tool. */
export function toolLabel(name: string): string {
  const [, server = "", tool = ""] = /^mcp__(.+?)__(.+)$/.exec(name) ?? [];
  if (!tool) return name;
  return GENERATED_ID.test(server) ? tool : `${server}: ${tool}`;
}

const TAG = /<\/?[a-z][\w-]*(?:\s[^<>]*)?\/?>/gi;

/** The words of a message that arrives wrapped in tags. Text that only mentions a tag stays as it is. */
export function readableText(text: string): string {
  if (!text.trimStart().startsWith("<")) return text;
  const words = text.replace(TAG, " ");
  return words.trim() ? words : text;
}

/** Text of a tool result or message content, whatever shape it has. */
export function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return content === undefined || content === null ? "" : JSON.stringify(content, null, 2);
  const parts: string[] = [];
  for (const block of content) {
    if (!isRecord(block)) continue;
    if (typeof block.text === "string") parts.push(block.text);
    else if (block.type === "image") parts.push("[image]");
    else if (block.type === "tool_reference" && typeof block.tool_name === "string") parts.push(`[tool: ${block.tool_name}]`);
    else if (typeof block.type === "string") parts.push(`[${block.type}]`);
  }
  return parts.join("\n");
}

/** Every text inside a tool input, one per line, the way a person reads it: without JSON quotes and escapes. */
export function inputText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(inputText).filter(Boolean).join("\n");
  if (isRecord(value)) return Object.values(value).map(inputText).filter(Boolean).join("\n");
  return value === null || value === undefined ? "" : String(value);
}

/** A short piece of text around a match, cut at whole words. */
export function snippetAround(text: string, at: number, length: number): string {
  let start = Math.max(0, at - 24);
  while (start > 0 && start < at && /\S/.test(text[start - 1] ?? "")) start += 1;
  let end = Math.min(text.length, at + length + 60);
  while (end < text.length && end > at + length && /\S/.test(text[end] ?? "")) end -= 1;
  return `${start > 0 ? "… " : ""}${text.slice(start, end).replace(/\s+/g, " ").trim()}${end < text.length ? " …" : ""}`;
}
