// Preview-only debug clock (Req 13.1 to 13.3). The offset is always 0 unless the build flag is "true".
import { addDays, resolveBlockIntervals, utcDateOf } from "@station/core/lib/scheduler/blocks";
import type { BlockConfig, EpochMs } from "@station/core/lib/scheduler/types";
import { DEBUG_JUMP_LEAD_MS } from "./constants";

/** Debug_Clock_Enabled: only the exact string "true". */
export function debugClockEnabled(flag: string | undefined): boolean {
  return flag === "true";
}

/** First late-night interval start strictly after t + DEBUG_JUMP_LEAD_MS, or undefined without a late-night window. */
export function nextLateNightStart(t: EpochMs, blockConfig: BlockConfig): EpochMs | undefined {
  if (!Number.isFinite(t)) return undefined;
  const after = t + DEBUG_JUMP_LEAD_MS;
  const today = utcDateOf(t);
  let best: number | undefined;
  for (const date of [today, addDays(today, 1)]) {
    for (const iv of resolveBlockIntervals(date, blockConfig)) {
      if (iv.blockId === "late-night" && iv.startMs > after && (best === undefined || iv.startMs < best)) best = iv.startMs;
    }
    if (best !== undefined) return best;
  }
  return best;
}

/** Offset to add to Station_Time so it lands DEBUG_JUMP_LEAD_MS before the next late-night start (0 if none). */
export function jumpOffset(stationNowMs: EpochMs, blockConfig: BlockConfig): number {
  const s = nextLateNightStart(stationNowMs, blockConfig);
  return s === undefined ? 0 : s - DEBUG_JUMP_LEAD_MS - stationNowMs;
}
