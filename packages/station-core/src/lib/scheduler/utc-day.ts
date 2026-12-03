// UTC day arithmetic for the scheduler: midnights, dates and "HH:MM" times of the day. blocks.ts re-exports all of
// it, and block-grid.ts reads it from here so the two modules do not import each other.
import type { EpochMs } from "./types";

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
