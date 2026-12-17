const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "0.4s", "12s", "3m 20s", "2h 5m", "4d 3h". Two units at most, so durations compare at a glance. */
export function formatDuration(ms: number): string {
  if (ms < 10 * SECOND) return `${(ms / SECOND).toFixed(1)}s`;
  if (ms < MINUTE) return `${Math.round(ms / SECOND)}s`;
  const pair = (big: number, bigUnit: string, small: number, smallUnit: string) => (small ? `${big}${bigUnit} ${small}${smallUnit}` : `${big}${bigUnit}`);
  if (ms < HOUR) return pair(Math.floor(ms / MINUTE), "m", Math.floor((ms % MINUTE) / SECOND), "s");
  if (ms < DAY) return pair(Math.floor(ms / HOUR), "h", Math.floor((ms % HOUR) / MINUTE), "m");
  return pair(Math.floor(ms / DAY), "d", Math.floor((ms % DAY) / HOUR), "h");
}

export interface ScaledNumber {
  value: number;
  suffix: string;
}

/** Splits a large number into a short value and its unit: 1_940_000 becomes 1.9 and "M". */
export function scaleNumber(value: number): ScaledNumber {
  const steps: [number, string][] = [[1e9, "B"], [1e6, "M"], [1e3, "K"]];
  for (const [size, suffix] of steps) {
    if (value < size * 0.9995) continue;
    const scaled = value / size;
    return { value: Number(scaled.toFixed(scaled < 100 ? 1 : 0)), suffix };
  }
  return { value: Math.round(value), suffix: "" };
}

export function formatCount(value: number): string {
  const { value: scaled, suffix } = scaleNumber(value);
  return `${scaled.toLocaleString("en-US")}${suffix}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1e3) return `${bytes} B`;
  if (bytes < 1e6) return `${Math.round(bytes / 1e3)} KB`;
  if (bytes < 1e9) return `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`;
  return `${(bytes / 1e9).toFixed(2)} GB`;
}

export function formatUsd(usd: number): string {
  if (usd > 0 && usd < 0.01) return "under $0.01";
  return usd.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: usd >= 1000 ? 0 : 2 });
}

const clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const shortClock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const dayAndYear = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });

export const formatClock = (time: number): string => clock.format(time);
export const formatShortClock = (time: number): string => shortClock.format(time);
export const formatDay = (time: number): string => day.format(time);
export const formatDate = (time: number): string => dayAndYear.format(time);
export const formatMoment = (time: number): string => `${day.format(time)}, ${shortClock.format(time)}`;

export const plural = (count: number, one: string, many = `${one}s`): string => `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
