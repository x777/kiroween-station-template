// Generated-music constants (generated-music design, "Constants").
import type { BlockId, LegacyBlockId } from "../scheduler/types";

/** Fictional artist credited on every generated track: the station's own house band. */
export const HOUSE_BAND = "Godwoken Air House Band";

/** Generated files live next to the other music, one file per track id. */
export const GENERATED_MUSIC_DIR = "public/audio/music";
export const GENERATED_ID_PREFIX = "gen-";

/** CC0 deed the project dedicates its generated music under (licensing steering). */
export const CC0_DEED_URL = "https://creativecommons.org/publicdomain/zero/1.0/";

/** Measured length a rendered track must have to be written (Req 2.4). */
export const MUSIC_MIN_MS = 20_000;
export const MUSIC_MAX_MS = 360_000;

/** Requested length per track and the range the script accepts (Req 2.1). */
export const DEFAULT_TRACK_SECONDS = 90;
export const TRACK_SECONDS_MIN = 30;
export const TRACK_SECONDS_MAX = 300;

/**
 * A block the legacy two-block tables below do not name reads their evening entry, as every instant outside the
 * late-night window was evening in the two-block model. Station-template task 9.9 moves these values into
 * music.briefs of each station's config.
 */
export function legacyMusicBlock(blockId: BlockId): LegacyBlockId {
  return blockId === "late-night" ? "late-night" : "evening";
}

/** Tracks planned per block when the script gets no counts. */
export const DEFAULT_TRACK_COUNTS: Readonly<Record<LegacyBlockId, number>> = { evening: 8, "late-night": 6 };
export const MAX_TRACKS_PER_BLOCK = 40;

/** DEFAULT_TRACK_COUNTS for any block id. */
export function trackCountFor(blockId: BlockId): number {
  return DEFAULT_TRACK_COUNTS[legacyMusicBlock(blockId)];
}

/** Tempo bounds for any brief, and the narrower range each block asks for. */
export const BPM_MIN = 50;
export const BPM_MAX = 140;
export const BLOCK_BPM: Readonly<Record<LegacyBlockId, readonly [number, number]>> = { evening: [70, 100], "late-night": [52, 76] };

/** BLOCK_BPM for any block id. */
export function bpmRangeFor(blockId: BlockId): readonly [number, number] {
  return BLOCK_BPM[legacyMusicBlock(blockId)];
}

/** LLM attempts per brief before the template brief is used (Req 1.3). */
export const BRIEF_ATTEMPTS = 2;
export const BRIEF_MAX_TOKENS = 220;

export const TITLE_MAX_WORDS = 6;
export const TITLE_MAX_CHARS = 48;
export const MOOD_MAX_WORDS = 10;
export const MOOD_MAX_CHARS = 80;
export const INSTRUMENTS_MAX = 5;
export const INSTRUMENT_MAX_WORDS = 4;
export const INSTRUMENT_MAX_CHARS = 32;
