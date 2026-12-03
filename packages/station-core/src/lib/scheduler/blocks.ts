import { normalizeBlocks, resolveGridIntervals } from "./block-grid";
import type { BlockConfig, BlockDefinition, BlockId, EpochMs, TimeWindow } from "./types";
import { DAY_MS, parseHhMm, timeOfDay } from "./utc-day";

export { DAY_MS, addDays, midnightUtc, parseHhMm, timeOfDay, utcDateOf } from "./utc-day";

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

/**
 * The late-night window of a legacy block config, or null when it is missing or empty. The engine no longer reads it
 * (normalizeBlocks does); it stays for the frozen two-block oracle in testing/block-grid-legacy.ts.
 */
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
 * Absolute block intervals around a date: from midnight of the previous day to midnight two days later, so a window
 * that crosses midnight is one whole interval. Any block shape works (station-template Req 5.1): normalizeBlocks
 * gives every block its window, a grid's [start, next start) or the legacy late-night window with evening as its
 * complement, and every instant in range maps to exactly one block.
 */
export function resolveBlockIntervals(date: string, config: BlockConfig): BlockInterval[] {
  return resolveGridIntervals(date, normalizeBlocks(config));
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
