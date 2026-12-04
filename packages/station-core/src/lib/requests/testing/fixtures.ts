// A small hand-built base Schedule with the committed personas, for example tests.
import { testRules } from "../../dj/testing/arbitraries";
import { indexManifest } from "../../licenses/index-manifest";
import type { LicenseRow } from "../../licenses/types";
import type { BlockConfig, Playlist, Schedule, ScheduleItem } from "../../scheduler/types";
import { committedPersonas } from "./arbitraries";

export const DAY = "2026-11-26";
/** 20:00 UTC: evening with the committed 23:00 to 03:00 late-night window. */
export const START = Date.UTC(2026, 10, 26, 20, 0);
export const TRACK_A = "public/audio/music/req-a.wav";
export const TRACK_B = "public/audio/music/req-b.wav";
export const IDENT = "public/audio/idents/req-ident.wav";
export const TRACK_MS = 60_000;

const row = (file: string, kind: LicenseRow["kind"], title: string, allowed = true): LicenseRow => ({
  file,
  kind,
  title,
  artist: `${title} Ensemble`,
  license: kind === "music" ? "CC0-1.0" : "generated",
  ...(kind === "music" ? {} : { generator: "test-tone" }),
  sourceUrl: "https://example.org/cc0",
  dateAdded: "2026-11-26",
  allowed,
});

export const manifest = {
  version: 1,
  assets: [row(TRACK_A, "music", "Lantern Waltz"), row(TRACK_B, "music", "Velvet Harbor"), row(IDENT, "ident", "Ident")],
};
export const licenses = indexManifest(manifest);
export const playlist: Playlist = {
  entries: [
    { file: TRACK_A, blockId: "evening", durationMs: TRACK_MS },
    { file: TRACK_B, blockId: "evening", durationMs: TRACK_MS },
  ],
};
export const blockConfig: BlockConfig = {
  blocks: [
    { blockId: "evening", personaId: "evening-host", beds: [{ file: IDENT, durationMs: 4000 }], playlistRules: { allowDjSlots: true, minTrackGapForDj: 1 } },
    {
      blockId: "late-night",
      personaId: "late-night-host",
      window: { startHhMm: "23:00", endHhMm: "03:00" },
      beds: [{ file: IDENT, durationMs: 4000 }],
      playlistRules: { allowDjSlots: true, minTrackGapForDj: 1 },
    },
  ],
};

/** The evening block on air all day, for submission tests that run past the late-night start. */
export const eveningAllDay: BlockConfig = { blocks: [blockConfig.blocks[0]!] };

/** 40 evening music items of 120 s each, alternating A and B, starting at START. */
export function baseSchedule(n = 40): Schedule {
  const items: ScheduleItem[] = [];
  for (let i = 0; i < n; i++) {
    const startMs = START + i * 120_000;
    const file = i % 2 ? TRACK_B : TRACK_A;
    items.push({
      id: `${DAY}#${i}`,
      type: "music",
      assetFile: file,
      startMs,
      durationMs: 120_000,
      endMs: startMs + 120_000,
      blockId: "evening",
      personaId: "evening-host",
      title: licenses.title(file)!,
      artist: licenses.artist(file)!,
    });
  }
  return { date: DAY, seed: "test", items };
}

export const selectorCtx = () => ({ personas: committedPersonas().personas, blockConfig, playlist, licenses, rules: testRules() });
export const overlayCtx = { licenses, blockConfig, playlist };
