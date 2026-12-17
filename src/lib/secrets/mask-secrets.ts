import { MAY_HOLD_SECRET, SECRET_KEY, SECRET_PATTERNS } from "./secret-patterns";

const hidden = (label: string) => `[hidden ${label}]`;

/** Words that follow "token:" or "password:" in code and prose without being a secret. */
const HARMLESS = /^(?:string|number|boolean|null|undefined|true|false|none|process\.env\b.*|import\.meta\b.*|os\.environ\b.*|z\.\w+.*|\*+|\.{3,}|\[hidden.*)$/i;

/** Replaces anything that looks like a key, a token or a password. It is a safety net for sharing a screen, not a guarantee. */
export function maskSecrets(text: string): string {
  if (!MAY_HOLD_SECRET.test(text)) return text;
  let masked = text;
  for (const { label, pattern, group } of SECRET_PATTERNS) {
    masked = masked.replace(pattern, (match: string, ...rest: unknown[]) => {
      if (group === undefined) return hidden(label);
      const value = rest[group - 1];
      if (typeof value !== "string" || HARMLESS.test(value)) return match;
      const at = match.lastIndexOf(value);
      return `${match.slice(0, at)}${hidden(label)}${match.slice(at + value.length)}`;
    });
  }
  return masked;
}

/** Masks every string inside a JSON value, and the whole value of keys that name a secret. */
export function maskValue(value: unknown, key = ""): unknown {
  if (typeof value === "string") return value && SECRET_KEY.test(key) && !HARMLESS.test(value) ? hidden("secret value") : maskSecrets(value);
  if (Array.isArray(value)) return value.map(item => maskValue(item));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([name, inner]) => [maskSecrets(name), maskValue(inner, name)]));
  }
  return value;
}
