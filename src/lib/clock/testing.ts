// Test helpers for the station clock (not imported by app code).
import type { EpochMs } from "./types";

/** A device clock that returns queued readings, then repeats the last one. */
export function queuedClock(readings: EpochMs[]): () => EpochMs {
  const queue = [...readings];
  let last = readings[readings.length - 1] ?? 0;
  return () => {
    const next = queue.shift();
    if (next !== undefined) last = next;
    return last;
  };
}

/** A sleep that never resolves, so timeouts never fire in tests with instant fakes. */
export const neverSleep = () => new Promise<void>(() => {});
