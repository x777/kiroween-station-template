// The theme and show label of the block on air (retro-radio-ui Req 10.1, 10.4, 10.6; station-template Req 9.1, 9.6).
// Theme names, show names and show labels are station look values with no core default: they come from the station
// config's blocks[].themeName, identity.theme, blocks[].name and blocks[].showLabel (station-template task 9.11).
import type { NowPlaying } from "../scheduler/types";

/** A theme of the station's skin: a key of skin.themes. */
export type ThemeName = string;

/** A station's themes per block: blocks[].themeName of its grid, and identity.theme for everything else. */
export interface BlockThemes {
  byBlock: Readonly<Record<string, ThemeName>>;
  /** Shown before the first clock sync settles, and for a block the map does not name. */
  initial: ThemeName;
}

/** The theme of a block: its themeName, else the station's default theme. */
export function themeOfBlock(blockId: string, themes: BlockThemes): ThemeName {
  return Object.hasOwn(themes.byBlock, blockId) ? themes.byBlock[blockId]! : themes.initial;
}

/**
 * The theme on air (station-template Req 9.1): once the first clock sync has settled, the themeName of the block of
 * the item on air, which is the block containing the item's start (Property 6); before that, the station's default.
 */
export function activeTheme(np: NowPlaying | undefined, firstSyncDone: boolean, themes: BlockThemes): ThemeName {
  if (firstSyncDone !== true || !np) return themes.initial;
  return themeOfBlock(np.item.blockId, themes);
}

/**
 * Theme_Flag (Req 10.1): true iff the first clock sync has settled and the item on air belongs to a block whose theme
 * differs from the station's default theme (the late-night block of the legacy station).
 */
export function themeFlag(np: NowPlaying | undefined, firstSyncDone: boolean, themes: BlockThemes): boolean {
  return firstSyncDone === true && np !== undefined && activeTheme(np, true, themes) !== themes.initial;
}

/**
 * The two-theme form of the flag: the station's default theme when it is off, else the first other theme a block
 * names, in block order. A station with more than two themes reads the theme on air from activeTheme.
 */
export function themeName(flag: boolean, themes: BlockThemes): ThemeName {
  if (!flag) return themes.initial;
  return Object.values(themes.byBlock).find((t) => t !== themes.initial) ?? themes.initial;
}

/** A block's show text: its name, and its visible label with the persona that hosts it. */
export interface ShowText {
  /** blocks[].name, for the now-playing text, for example "the evening show". */
  name: string;
  /** blocks[].showLabel: "{persona}" stands for the display name of the block's persona. */
  label?: string;
  /** blocks[].personaId. */
  personaId: string;
}

/** Stands for the host's display name in blocks[].showLabel. */
export const SHOW_LABEL_PERSONA = "{persona}";

/** The visible show label of a block, or undefined when the block has none (Req 10.4). */
export function showLabelFor(blockId: string, shows: Readonly<Record<string, ShowText>>, personaNames: Readonly<Record<string, string>>): string | undefined {
  const show = Object.hasOwn(shows, blockId) ? shows[blockId] : undefined;
  if (!show?.label) return undefined;
  const raw = Object.hasOwn(personaNames, show.personaId) ? personaNames[show.personaId] : undefined;
  const name = typeof raw === "string" && raw.trim() !== "" ? raw.trim() : "your host";
  return show.label.split(SHOW_LABEL_PERSONA).join(name);
}

/** Every block's visible show label, by block id; a block without one goes by its show name. */
export function showLabelsOf(shows: Readonly<Record<string, ShowText>>, personaNames: Readonly<Record<string, string>>): Readonly<Record<string, string>> {
  return Object.freeze(Object.fromEntries(Object.entries(shows).map(([id, show]) => [id, showLabelFor(id, shows, personaNames) ?? show.name])));
}

/** The theme and the visible show label of the block on air. */
export interface OnAirLook {
  theme: ThemeName;
  showLabel?: string;
}

/** What the radio wears for the item on air: the block's theme, and its show label once the first sync settled. */
export function onAirLook(
  np: NowPlaying | undefined,
  firstSyncDone: boolean,
  look: { themes: BlockThemes; shows: Readonly<Record<string, ShowText>> },
  personaNames: Readonly<Record<string, string>>,
): OnAirLook {
  const theme = activeTheme(np, firstSyncDone, look.themes);
  const showLabel = firstSyncDone === true && np ? showLabelFor(np.item.blockId, look.shows, personaNames) : undefined;
  return showLabel !== undefined ? { theme, showLabel } : { theme };
}
