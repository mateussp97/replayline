import type { CostEstimate, TokenUsage } from "./session-types";

/** Public API list prices in US dollars per million tokens, from platform.claude.com/docs/en/about-claude/pricing. */
export const PRICES_AS_OF = "2026-12-17";

interface ModelPrice {
  input: number;
  output: number;
  cacheRead: number;
  /** Price multiplier in fast mode, for models that offer it. */
  fast?: number;
  /** Prices for prompts above a size, for models that charge more for them. */
  longPrompt?: { above: number; input: number; output: number; cacheRead: number };
  /** Whether US-only inference costs 10% more. */
  geoPremium?: boolean;
}

/** Keyed by model id without its date. A version that is not listed stays unpriced instead of borrowing a neighbour's price. */
const PRICES: Record<string, ModelPrice> = {
  "claude-fable-5-2": { input: 8, output: 40, cacheRead: 0.2, fast: 2, geoPremium: true },
  "claude-mythos-5-2": { input: 8, output: 40, cacheRead: 0.2, fast: 2, geoPremium: true },
  "claude-fable-5-1": { input: 10, output: 50, cacheRead: 0.25, geoPremium: true },
  "claude-mythos-5-1": { input: 10, output: 50, cacheRead: 0.25, geoPremium: true },
  "claude-fable-5": { input: 10, output: 50, cacheRead: 1, geoPremium: true },
  "claude-mythos-5": { input: 10, output: 50, cacheRead: 1, geoPremium: true },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, fast: 2, geoPremium: true },
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5, fast: 2, geoPremium: true },
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5, geoPremium: true },
  "claude-opus-4-7": { input: 5, output: 25, cacheRead: 0.5, geoPremium: true },
  "claude-opus-4-6": { input: 5, output: 25, cacheRead: 0.5, geoPremium: true },
  "claude-opus-4-5": { input: 5, output: 25, cacheRead: 0.5 },
  "claude-opus-4-1": { input: 15, output: 75, cacheRead: 1.5 },
  "claude-opus-4": { input: 15, output: 75, cacheRead: 1.5 },
  "claude-opus-4-0": { input: 15, output: 75, cacheRead: 1.5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, geoPremium: true },
  "claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2, geoPremium: true },
  "claude-sonnet-4-6": { input: 3, output: 15, cacheRead: 0.3, geoPremium: true },
  "claude-sonnet-4-5": { input: 3, output: 15, cacheRead: 0.3 },
  "claude-sonnet-4": { input: 3, output: 15, cacheRead: 0.3 },
  "claude-sonnet-4-0": { input: 3, output: 15, cacheRead: 0.3 },
  "claude-haiku-5-5": {
    input: 0.1, output: 0.5, cacheRead: 0.01, geoPremium: true,
    longPrompt: { above: 100_000, input: 0.5, output: 2.5, cacheRead: 0.05 },
  },
  "claude-haiku-4-5": { input: 1, output: 5, cacheRead: 0.1 },
};

/** Drops a trailing date and a context suffix: "claude-haiku-4-5-20251001" and "claude-opus-5-5[1m]" name the same prices. */
const familyOf = (model: string) => model.replace(/\[[^\]]*\]$/, "").replace(/-(\d{8}|latest)$/, "");

export function priceFor(model: string): ModelPrice | null {
  return PRICES[familyOf(model)] ?? null;
}

export interface RequestOptions {
  fast?: boolean;
  usOnly?: boolean;
}

/** Cost of one request. Null when the model has no listed price. */
export function costOf(model: string, usage: TokenUsage, options: RequestOptions = {}): number | null {
  const price = priceFor(model);
  if (!price) return null;
  const prompt = usage.input + usage.cacheRead + usage.cacheWrite5m + usage.cacheWrite1h;
  const tier = price.longPrompt && prompt > price.longPrompt.above ? price.longPrompt : price;
  const dollars =
    usage.input * tier.input +
    usage.output * tier.output +
    usage.cacheRead * tier.cacheRead +
    usage.cacheWrite5m * tier.input * 1.25 +
    usage.cacheWrite1h * tier.input * 2;
  const fast = options.fast ? (price.fast ?? 1) : 1;
  const geo = options.usOnly && price.geoPremium ? 1.1 : 1;
  return (dollars / 1_000_000) * fast * geo;
}

export function emptyCost(): CostEstimate {
  return { usd: 0, unpricedModels: [], pricesAsOf: PRICES_AS_OF };
}
