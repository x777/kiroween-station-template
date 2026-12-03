// Late-night Theme_Flag (Req 10.1, 10.4, 10.6), and the theme of the block on air (station-template Req 9.1).
import type { NowPlaying } from "../scheduler/types";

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

/** A station's themes per block: blocks[].themeName of its grid, and identity.theme for everything else. */
export interface BlockThemes {
  byBlock: Readonly<Record<string, string>>;
  /** Shown before the first clock sync settles, and for a block the map does not name. */
  initial: string;
}

/**
 * The theme on air (station-template Req 9.1): once the first clock sync has settled, the themeName of the block of
 * the item on air, which is the block containing the item's start (Property 6); before that, the station's default.
 */
export function activeTheme(np: NowPlaying | undefined, firstSyncDone: boolean, themes: BlockThemes): string {
  if (firstSyncDone !== true || !np) return themes.initial;
  const blockId = np.item.blockId;
  return Object.hasOwn(themes.byBlock, blockId) ? themes.byBlock[blockId]! : themes.initial;
}
