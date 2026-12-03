import type { BlockConfig, BlockDefinition, BlockId, EpochMs, TimeWindow } from "./types";

export const DAY_MS = 86_400_000;

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 00:00:00.000 UTC of a YYYY-MM-DD date. Throws on an invalid date. */
export function midnightUtc(date: string): EpochMs {
  const m = DATE_RE.exec(date);
  if (!m) throw new Error(`invalid schedule date "${date}"`);
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (utcDateOf(ms) !== date) throw new Error(`invalid schedule date "${date}"`);
  return ms;
}

/** YYYY-MM-DD of an instant in UTC. */
export function utcDateOf(ms: EpochMs): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  return utcDateOf(midnightUtc(date) + days * DAY_MS);
}

/** "HH:MM" (00:00 to 23:59) to milliseconds after midnight. */
export function parseHhMm(text: string): number {
  const m = /^(\d{2}):(\d{2})$/.exec(text);
  const h = m ? Number(m[1]) : NaN;
  const min = m ? Number(m[2]) : NaN;
  if (!(h >= 0 && h <= 23 && min >= 0 && min <= 59)) throw new Error(`invalid HH:MM "${text}"`);
  return (h * 60 + min) * 60_000;
}

/** Milliseconds since UTC midnight of the instant's day. */
export function timeOfDay(ms: EpochMs): number {
  return ((ms % DAY_MS) + DAY_MS) % DAY_MS;
}

export interface WindowMs {
  startTod: number;
  endTod: number;
}

export function windowMs(w: TimeWindow): WindowMs {
  return { startTod: parseHhMm(w.startHhMm), endTod: parseHhMm(w.endHhMm) };
}

/** Start inclusive, end exclusive; end < start crosses midnight; start === end is empty. */
export function isInWindow(ms: EpochMs, w: WindowMs): boolean {
  const tod = timeOfDay(ms);
  if (w.startTod === w.endTod) return false;
  if (w.startTod < w.endTod) return tod >= w.startTod && tod < w.endTod;
  return tod >= w.startTod || tod < w.endTod;
}

/** The window occurrence containing `ms`, or null when `ms` is outside the window. */
export function windowOccurrenceAt(ms: EpochMs, w: WindowMs): { startMs: EpochMs; endMs: EpochMs } | null {
  if (!isInWindow(ms, w)) return null;
  const dayStart = ms - timeOfDay(ms);
  if (w.startTod < w.endTod) return { startMs: dayStart + w.startTod, endMs: dayStart + w.endTod };
  if (timeOfDay(ms) >= w.startTod) return { startMs: dayStart + w.startTod, endMs: dayStart + DAY_MS + w.endTod };
  return { startMs: dayStart - DAY_MS + w.startTod, endMs: dayStart + w.endTod };
}

export function findBlock(config: BlockConfig, blockId: BlockId): BlockDefinition | undefined {
  return config.blocks.find((b) => b.blockId === blockId);
}

/** The late-night window from the block config, or null when it is missing or empty. */
export function lateNightWindow(config: BlockConfig): WindowMs | null {
  const def = findBlock(config, "late-night");
  if (!def?.window) return null;
  const w = windowMs(def.window);
  return w.startTod === w.endTod ? null : w;
}

export interface BlockInterval {
  blockId: BlockId;
  startMs: EpochMs;
  endMs: EpochMs;
}

/**
 * Absolute block intervals around a date: from midnight of the previous day to midnight
 * two days later, so a late-night window that crosses midnight is one whole interval.
 * `evening` is the complement of `late-night`. Every instant in range maps to one block.
 */
export function resolveBlockIntervals(date: string, config: BlockConfig): BlockInterval[] {
  const dayStart = midnightUtc(date);
  const from = dayStart - DAY_MS;
  const to = dayStart + 2 * DAY_MS;
  const w = lateNightWindow(config);
  if (!w) return [{ blockId: "evening", startMs: from, endMs: to }];

  const late: BlockInterval[] = [];
  for (let d = -2; d <= 2; d++) {
    const base = dayStart + d * DAY_MS;
    const start = base + w.startTod;
    const end = w.startTod < w.endTod ? base + w.endTod : base + DAY_MS + w.endTod;
    const s = Math.max(start, from);
    const e = Math.min(end, to);
    if (s < e) late.push({ blockId: "late-night", startMs: s, endMs: e });
  }
  late.sort((a, b) => a.startMs - b.startMs);

  const out: BlockInterval[] = [];
  let cursor = from;
  for (const iv of late) {
    if (iv.startMs > cursor) out.push({ blockId: "evening", startMs: cursor, endMs: iv.startMs });
    out.push(iv);
    cursor = iv.endMs;
  }
  if (cursor < to) out.push({ blockId: "evening", startMs: cursor, endMs: to });
  return out;
}

/** The interval containing `ms`, or undefined when out of range. */
export function intervalAt(ms: EpochMs, intervals: readonly BlockInterval[]): BlockInterval | undefined {
  let lo = 0;
  let hi = intervals.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const iv = intervals[mid]!;
    if (ms < iv.startMs) hi = mid - 1;
    else if (ms >= iv.endMs) lo = mid + 1;
    else return iv;
  }
  return undefined;
}

/** Exactly one block per instant; out of range falls back to `evening`. */
export function blockAt(ms: EpochMs, intervals: readonly BlockInterval[]): BlockId {
  return intervalAt(ms, intervals)?.blockId ?? "evening";
}
