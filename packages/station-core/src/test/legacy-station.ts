// The legacy station for tests (test-only helper; station-template Req 17.5): the frozen fixture config of Godwoken Air
// as it ran before the template migration (fixtures/legacy-station/station.config.ts). The core holds no station
// literal, so the baseline tests and the testing/ helpers take the values they assert from here, under the names the
// core constants had, and each such test changes only its import or context line.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { StationConfig } from "../lib/config/schema";
import { radioLookOf, type RadioLook } from "../lib/radio/content";
import { dialSpecOf, type DialSpec } from "../lib/radio/dial";
import type { GuideStep } from "../lib/radio/guide";
import type { TextContext } from "../lib/radio/now-playing-text";
import { textContextOf } from "../lib/radio/now-playing-text";
import type { Palette } from "../lib/radio/palette";
import type { BlockThemes } from "../lib/radio/theme";
import type { LegacyBlockId } from "../lib/scheduler/types";
import { storageKeysFor, type StorageKeys } from "../components/radio/request-slip-controller";
import legacyConfig from "./fixtures/legacy-station/station.config";

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/** The legacy fixture config, deeply frozen so no test can change it for another. */
export const LEGACY_STATION_CONFIG: Readonly<StationConfig> = deepFreeze(legacyConfig);

/** A fresh, mutable copy of the legacy fixture config. */
export function legacyStationConfig(): StationConfig {
  return structuredClone(legacyConfig);
}

/** The legacy station name (was dj/constants.ts STATION_NAME): the one quoted phrase copy may hold besides mentions. */
export const STATION_NAME = LEGACY_STATION_CONFIG.identity.name;

/** The legacy scheduler seed (was scheduler/constants.ts STATION_SEED). */
export const STATION_SEED = LEGACY_STATION_CONFIG.seed;

/** The legacy FM dial as the dial functions take it: tenths of a MHz, 87.5 to 108.0 MHz, the station at 96.6 MHz. */
export const LEGACY_DIAL: DialSpec = Object.freeze(dialSpecOf(LEGACY_STATION_CONFIG.dial));

// The legacy dial under the names the radio constants had before station-template task 9.7.
export const DIAL_MIN_TENTHS = LEGACY_DIAL.min;
export const DIAL_MAX_TENTHS = LEGACY_DIAL.max;
export const DIAL_STEP_TENTHS = LEGACY_DIAL.step;
export const STATION_FREQUENCY_TENTHS = LEGACY_DIAL.station;
export const LOCK_ON_HALF_WIDTH_TENTHS = LEGACY_DIAL.lockOnHalfWidth;

// The legacy music identity under the names the music constants had before station-template task 9.9.
/** music.houseBand: the artist of every generated track (was music/constants.ts HOUSE_BAND). */
export const HOUSE_BAND = LEGACY_STATION_CONFIG.music.houseBand;
/** music.creditText: the on-air credit sentence with its {model} placeholder (was in music/credits.ts). */
export const CREDIT_TEXT = LEGACY_STATION_CONFIG.music.creditText;
/** music.briefs: the evening and late-night briefs (were BLOCK_STYLE, BLOCK_BPM and the BANK word bank of brief.ts). */
export const LEGACY_BRIEFS = LEGACY_STATION_CONFIG.music.briefs;

function legacyBrief(blockId: LegacyBlockId) {
  const brief = LEGACY_BRIEFS[blockId];
  if (!brief) throw new Error(`the legacy fixture config has no music brief for ${blockId}`);
  return brief;
}

/** Each legacy block's tempo range (was music/constants.ts BLOCK_BPM). */
export const BLOCK_BPM: Readonly<Record<LegacyBlockId, readonly [number, number]>> = Object.freeze({
  evening: legacyBrief("evening").bpm,
  "late-night": legacyBrief("late-night").bpm,
});

/** Each legacy block's brief style (was music/brief.ts BLOCK_STYLE). */
export const BLOCK_STYLE: Readonly<Record<LegacyBlockId, string>> = Object.freeze({
  evening: legacyBrief("evening").style,
  "late-night": legacyBrief("late-night").style,
});

// The legacy radio look under the names the radio constants had before station-template tasks 9.10 to 9.12.
/** The fixture folder: the config, and globals.css, the frozen copy of app/globals.css. */
export const LEGACY_FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "legacy-station");

/** Everything the radio shows of the legacy station: name, tagline, themes, show names and labels, copy, effects. */
export const LEGACY_LOOK: RadioLook = deepFreeze(radioLookOf(LEGACY_STATION_CONFIG));

/** The legacy theme names (was radio/theme.ts ThemeName). */
export type ThemeName = "evening" | "late-night";

/** The legacy palettes, skin.themes of the fixture config (was radio/palette.ts PALETTES). */
export const PALETTES = LEGACY_STATION_CONFIG.skin.themes as Readonly<Record<ThemeName, Palette>>;

/** Each legacy block's theme and the default theme: evening, and late-night for the late-night block. */
export const LEGACY_THEMES: BlockThemes = LEGACY_LOOK.themes;

/** The legacy failure-notice words, skin.copy.notices of the fixture config (was radio/haunted-messages.ts HAUNTED_MESSAGES). */
export const LEGACY_NOTICES = LEGACY_STATION_CONFIG.skin.copy.notices;

/** The legacy guide's step texts, skin.copy.guide of the fixture config (was radio/guide.ts GUIDE_TEXT). */
export const GUIDE_TEXT: Readonly<Record<GuideStep, string>> = Object.freeze(
  Object.fromEntries(LEGACY_STATION_CONFIG.skin.copy.guide.steps.map((s) => [s.id, s.text])) as Record<GuideStep, string>,
);

/**
 * The now-playing text context of the legacy station without its persona names, which the tests take from the
 * persona files or generate: the station name (was STATION_DISPLAY_NAME), the show names (was BLOCK_NAME) and the
 * notice words.
 */
export const LEGACY_TEXT_CONTEXT: Omit<TextContext, "personaNames"> = (() => {
  const { personaNames: _none, ...rest } = textContextOf({ ...LEGACY_LOOK, personaNames: {} });
  void _none;
  return Object.freeze(rest);
})();

/** The legacy storage keys, prefixed with the slug of identity.name (was request-slip-controller.ts STORAGE_KEYS). */
export const STORAGE_KEYS: StorageKeys = storageKeysFor(STATION_NAME);
