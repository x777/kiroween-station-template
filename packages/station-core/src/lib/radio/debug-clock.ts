// Preview-only debug clock (Req 13.1 to 13.3). The offset is always 0 unless the build flag is "true".
// The jump lands just before the next block whose theme differs from the station's default theme: the late-night
// block of the legacy station (station-template task 9.11).
import { addDays, resolveBlockIntervals, utcDateOf } from "../scheduler/blocks";
import type { BlockConfig, EpochMs } from "../scheduler/types";
import { DEBUG_JUMP_LEAD_MS } from "./constants";
import { themeOfBlock, type BlockThemes, type ShowText } from "./theme";

/** Debug_Clock_Enabled: only the exact string "true". */
export function debugClockEnabled(flag: string | undefined): boolean {
  return flag === "true";
}

/**
 * First interval start strictly after t + DEBUG_JUMP_LEAD_MS of a block whose theme differs from the station's default
 * theme, or undefined when no block of the grid has another theme.
 */
export function nextLateNightStart(t: EpochMs, blockConfig: BlockConfig, themes: BlockThemes): EpochMs | undefined {
  if (!Number.isFinite(t)) return undefined;
  const after = t + DEBUG_JUMP_LEAD_MS;
  const today = utcDateOf(t);
  let best: number | undefined;
  for (const date of [today, addDays(today, 1)]) {
    for (const iv of resolveBlockIntervals(date, blockConfig)) {
      if (themeOfBlock(iv.blockId, themes) !== themes.initial && iv.startMs > after && (best === undefined || iv.startMs < best)) best = iv.startMs;
    }
    if (best !== undefined) return best;
  }
  return best;
}

/** Offset to add to Station_Time so it lands DEBUG_JUMP_LEAD_MS before the next themed block's start (0 if none). */
export function jumpOffset(stationNowMs: EpochMs, blockConfig: BlockConfig, themes: BlockThemes): number {
  const s = nextLateNightStart(stationNowMs, blockConfig, themes);
  return s === undefined ? 0 : s - DEBUG_JUMP_LEAD_MS - stationNowMs;
}

/** The preview button's words: "Jump to" the show names of the blocks the jump can land in. */
export function jumpLabel(themes: BlockThemes, shows: Readonly<Record<string, ShowText>>): string {
  const names = Object.keys(themes.byBlock)
    .filter((id) => themeOfBlock(id, themes) !== themes.initial)
    .map((id) => (Object.hasOwn(shows, id) ? shows[id]!.name : id));
  const unique = [...new Set(names)];
  return unique.length ? `Jump to ${unique.join(" or ")}` : "Jump to the next themed show";
}
