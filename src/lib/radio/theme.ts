// Late-night Theme_Flag (Req 10.1, 10.4, 10.6).
import type { NowPlaying } from "@station/core/lib/scheduler/types";

export type ThemeName = "evening" | "late-night";

/** True iff the first clock sync has settled and the item on air belongs to the late-night block. */
export function themeFlag(np: NowPlaying | undefined, firstSyncDone: boolean): boolean {
  return firstSyncDone === true && np?.item.blockId === "late-night";
}

export function themeName(flag: boolean): ThemeName {
  return flag ? "late-night" : "evening";
}

/** Visible show label, built from the late-night persona display name (Req 10.4). */
export function lateNightLabel(displayName: string | undefined): string {
  const name = typeof displayName === "string" && displayName.trim() !== "" ? displayName.trim() : "the night desk";
  return `After Dark with ${name}`;
}
