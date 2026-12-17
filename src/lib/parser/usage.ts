import type { TokenUsage } from "@/lib/session/session-types";
import type { RawUsage } from "./schemas";

export const emptyUsage = (): TokenUsage => ({ input: 0, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 });

export function normalizeUsage(raw: RawUsage): TokenUsage {
  const written = raw.cache_creation_input_tokens ?? 0;
  const oneHour = Math.min(raw.cache_creation?.ephemeral_1h_input_tokens ?? 0, written);
  return {
    input: raw.input_tokens ?? 0,
    output: raw.output_tokens ?? 0,
    cacheRead: raw.cache_read_input_tokens ?? 0,
    cacheWrite5m: written - oneHour,
    cacheWrite1h: oneHour,
  };
}

export function addUsage(into: TokenUsage, usage: TokenUsage): void {
  into.input += usage.input;
  into.output += usage.output;
  into.cacheRead += usage.cacheRead;
  into.cacheWrite5m += usage.cacheWrite5m;
  into.cacheWrite1h += usage.cacheWrite1h;
}

export const totalTokens = (usage: TokenUsage): number =>
  usage.input + usage.output + usage.cacheRead + usage.cacheWrite5m + usage.cacheWrite1h;
