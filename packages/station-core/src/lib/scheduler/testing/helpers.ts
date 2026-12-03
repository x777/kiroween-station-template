// Small independent oracles for property tests. Deliberately not shared with the implementation.
import type { BlockConfig, ScheduleItem } from "../types";

export const NUM_RUNS = 100;
export const DAY = 86_400_000;

const tod = (ms: number) => ((ms % DAY) + DAY) % DAY;
const hhmm = (s: string) => (Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5))) * 60_000;

export function lateWindow(config: BlockConfig): { s: number; e: number } | null {
  const w = config.blocks.find((b) => b.blockId === "late-night")?.window;
  if (!w) return null;
  const s = hhmm(w.startHhMm);
  const e = hhmm(w.endHhMm);
  return s === e ? null : { s, e };
}

export function insideLate(ms: number, config: BlockConfig): boolean {
  const w = lateWindow(config);
  if (!w) return false;
  const t = tod(ms);
  return w.s < w.e ? t >= w.s && t < w.e : t >= w.s || t < w.e;
}

/** [start, end) of the late-night window occurrence containing ms (ms must be inside). */
export function lateOccurrence(ms: number, config: BlockConfig): { startMs: number; endMs: number } {
  const w = lateWindow(config)!;
  const day = ms - tod(ms);
  if (w.s < w.e) return { startMs: day + w.s, endMs: day + w.e };
  return tod(ms) >= w.s ? { startMs: day + w.s, endMs: day + DAY + w.e } : { startMs: day - DAY + w.s, endMs: day + w.e };
}

export function isPlayableInSchedule(it: ScheduleItem): boolean {
  return it.type !== "silence";
}

/** Cheap assertion for per-item checks inside properties (vitest `expect` is slow at 10^5 calls). */
export function ok(condition: unknown, message: string | (() => string)): asserts condition {
  if (!condition) throw new Error(typeof message === "string" ? message : message());
}
