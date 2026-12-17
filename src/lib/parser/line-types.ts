/**
 * Line types Claude Code writes for its own bookkeeping. They are counted and left out of the timeline.
 * Anything that is neither here nor handled by the parser shows up as a raw step.
 */
export const BOOKKEEPING_TYPES: ReadonlySet<string> = new Set([
  "agent-name",
  "ai-title",
  "api-request",
  "api-request-blob",
  "api-request-route",
  "api-request-shape",
  "artifact-autoreact-ledger",
  "artifact-comment-monitor",
  "atis-latch",
  "bridge-session",
  "continued-in",
  "cost-state",
  "custom-title",
  "data-flow-incomplete",
  "data-flow-records",
  "denial-counts",
  "derived-from",
  "file-history-delta",
  "file-history-snapshot",
  "frame-link",
  "history-suppression",
  "last-prompt",
  "mode",
  "permission-mode",
  "pr-link",
  "queue-operation",
  "session-owner",
  "summary",
  "tools-used",
]);

/** Bookkeeping lines that still carry something the viewer reads. */
const READ_ANYWAY: ReadonlySet<string> = new Set(["ai-title", "custom-title"]);

const TYPE_PREFIX = /^\{"type":"([a-z-]+)"/;
const latin1 = new TextDecoder("latin1");

/** Reads the type from the first bytes, so heavy bookkeeping lines are never parsed. Null means "parse it". */
export function skippableType(bytes: Uint8Array): string | null {
  if (bytes[0] !== 123) return null;
  const type = TYPE_PREFIX.exec(latin1.decode(bytes.subarray(0, 64)))?.[1];
  return type && BOOKKEEPING_TYPES.has(type) && !READ_ANYWAY.has(type) ? type : null;
}
