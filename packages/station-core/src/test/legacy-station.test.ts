// station-template task 9.1 (Req 2.5, 17.5): the legacy fixture config holds today's values, copied verbatim before
// station-template task 9 took them out of the core, and globals.css beside it is a frozen copy of app/globals.css.
// While a value still has its core constant, this test checks the copy against it; the values that left the core
// (tasks 9.9 to 9.12: the music identity, palettes, notices and guide) it checks against the design's Defaults table,
// written out here, and the root content the values came from.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { stationValidate } from "../lib/config";
import { DEFAULT_TRACK_COUNTS } from "../lib/music/constants";
import { generatedMusicCredit } from "../lib/music/credits";
import { GUIDE_ORDER } from "../lib/radio/guide";
import { HAUNTED_CODES } from "../lib/radio/notices";
import { CSS_VARS } from "../lib/radio/palette";
import {
  AIR_LEAD_MS,
  DEDICATION_MAX,
  DISPLAY_NAME_MAX,
  NETWORK_RATE_LIMIT_COUNT,
  QUEUE_CAPACITY,
  RATE_LIMIT_COUNT,
  RATE_LIMIT_WINDOW_MS,
  REQUEST_TTL_MS,
} from "../lib/requests/constants";
import { LATE_NIGHT_OVERRUN_MS } from "../lib/scheduler/constants";
import { readJson } from "./dj-content";
import { LEGACY_STATION_CONFIG as legacy, STATION_NAME, STATION_SEED, legacyStationConfig } from "./legacy-station";

const FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "legacy-station");

describe("the legacy fixture config", () => {
  it("is a valid StationConfig", () => {
    expect(stationValidate(legacy)).toEqual({ ok: true, problems: [] });
  });

  it("names the station, its seed and its FM dial as the design's Defaults table does", () => {
    expect([STATION_NAME, STATION_SEED, legacy.site.title]).toEqual(["Godwoken Air", "godwoken-air", "Godwoken Air"]);
    expect(legacy.dial).toEqual({ band: "FM", min: 875, max: 1080, step: 1, page: 10, station: 966, lockOnHalfWidth: 2 });
  });

  it("mirrors content/schedule/block-config.json in blocks[]", () => {
    const file = readJson("content/schedule/block-config.json") as {
      lateNightOverrunMs: number;
      blocks: { blockId: string; personaId: string; window?: { startHhMm: string; endHhMm: string }; beds: unknown; playlistRules: unknown }[];
    };
    const late = file.blocks.find((b) => b.window)!;
    expect(legacy.blocks.map((b) => [b.id, b.personaId, b.beds, b.playlistRules])).toEqual(file.blocks.map((b) => [b.blockId, b.personaId, b.beds, b.playlistRules]));
    expect(legacy.blocks.map((b) => b.start)).toEqual([late.window!.endHhMm, late.window!.startHhMm]);
    expect(legacy.blocks[1]).toMatchObject({ handOffIn: true, overrunMs: file.lateNightOverrunMs, showLabel: "After Dark with {persona}" });
    expect(file.lateNightOverrunMs).toBe(LATE_NIGHT_OVERRUN_MS);
    expect(legacy.blocks.map((b) => b.name)).toEqual(["the evening show", "the late-night show"]);
  });

  it("holds today's palettes, notices and guide words", () => {
    expect(legacy.skin.themes).toEqual({
      evening: { background: "#1b120c", surface: "#2c1d12", text: "#f4e6cf", mutedText: "#cdb79a", accent: "#ffb347", outline: "#ffb347", lampOn: "#ff5a36", lampOff: "#5a4636" },
      "late-night": { background: "#07090d", surface: "#0f1620", text: "#d7e3e8", mutedText: "#9fb3bd", accent: "#7fe0c4", outline: "#7fe0c4", lampOn: "#7fe0c4", lampOff: "#2a3a44" },
    });
    expect(Object.keys(legacy.skin.copy.notices)).toEqual([...HAUNTED_CODES]);
    expect(legacy.skin.copy.notices).toEqual({
      "audio-blocked": { opening: "The speaker is holding its breath.", plain: "Your browser kept the sound off. Press Tune in again to let it out." },
      "empty-frequency": { opening: "Only the wind lives on this frequency.", plain: "Nothing broadcasts here. Turn the dial back, or press Back to Godwoken Air." },
      "dead-air": { opening: "Something swallowed the signal.", plain: "The station went quiet on this radio. It is trying again by itself every few seconds." },
      "no-legal-audio": { opening: "The record shelf is bare for a moment.", plain: "No playable record is ready, so the station holds still. The next item will try soon." },
      "clock-degraded": { opening: "The station clock lost its tick.", plain: "Your radio is keeping its own time and may run a little early or late. It will resync on its own." },
      "request-network": { opening: "Your slip blew away in the night wind.", plain: "It did not reach the station. Check your connection and send it again." },
      "request-retry-later": { opening: "The request board is crowded with ghosts.", plain: "The line is busy for a moment. Your slip is still here, so send it again shortly." },
      "request-not-found": { opening: "That slip has vanished from the board.", plain: "The station no longer has this request. Fill in a new slip if you like." },
      unknown: { opening: "Something rattled loose inside the cabinet.", plain: "The radio hit a fault it did not expect. Press Retune to start it again." },
    });
    expect(legacy.skin.copy.guide.steps.map((s) => s.id)).toEqual([...GUIDE_ORDER]);
    expect(legacy.skin.copy.guide).toEqual({
      name: "Wisp",
      steps: [
        { id: "tune-in", text: "Psst, I'm Wisp. Press Tune in and the station will find you. I promise it only haunts a little." },
        { id: "dial", text: "Turn the dial, or use the arrow keys. Static means nobody's home. The lamp glows when you land on Godwoken Air." },
        { id: "request", text: "Got a song in mind? Fill in a request slip and send it. The host may read your name on air." },
      ],
    });
  });

  it("holds today's music identity, credit sentence and per-block briefs", () => {
    expect(legacy.music.houseBand).toBe("Godwoken Air House Band");
    const generated = { version: 1, assets: [{ file: "public/audio/music/gen-evening-01.mp3", kind: "music" as const, title: "t", artist: "a", license: "CC0-1.0", sourceUrl: "u", dateAdded: "d", allowed: true, generator: "comfyui:minimax-music3" }] };
    expect(generatedMusicCredit(generated, legacy.music.creditText)).toBe(
      "The music on Godwoken Air is machine-generated by the station with MiniMax-Music3 and dedicated to the public domain (CC0).",
    );
    expect(legacy.music.briefs.evening).toMatchObject({
      style: "warm instrumental lounge for an evening radio show: soft jazz, lo-fi and light piano",
      bpm: [70, 100],
      count: DEFAULT_TRACK_COUNTS.evening,
    });
    expect(legacy.music.briefs["late-night"]).toMatchObject({
      style: "quiet instrumental ambient for a late-night radio show: slow piano, drones and music-box textures, uncanny but calm",
      bpm: [52, 76],
      count: DEFAULT_TRACK_COUNTS["late-night"],
    });
    expect([legacy.music.briefs.evening!.fallbackSuffix, legacy.music.briefs["late-night"]!.fallbackSuffix]).toEqual(["Evening", "Night"]);
  });

  it("holds today's request limits", () => {
    expect(legacy.requests.limits).toEqual({
      displayNameMax: DISPLAY_NAME_MAX,
      dedicationMax: DEDICATION_MAX,
      ttlMs: REQUEST_TTL_MS,
      airLeadMs: AIR_LEAD_MS,
      perListener: RATE_LIMIT_COUNT,
      perNetwork: NETWORK_RATE_LIMIT_COUNT,
      windowMs: RATE_LIMIT_WINDOW_MS,
      queueCapacity: QUEUE_CAPACITY,
    });
  });

  it("is frozen, and legacyStationConfig() gives a copy a test may change", () => {
    expect(Object.isFrozen(legacy) && Object.isFrozen(legacy.blocks[0]!.beds)).toBe(true);
    const copy = legacyStationConfig();
    copy.identity.name = "Changed";
    expect(legacy.identity.name).toBe("Godwoken Air");
    expect(legacyStationConfig()).toEqual(legacy);
  });
});

describe("the frozen globals.css", () => {
  const css = readFileSync(join(FIXTURE_DIR, "globals.css"), "utf8");

  it("declares every palette token of each fixture theme", () => {
    for (const [theme, palette] of Object.entries(legacy.skin.themes)) {
      const block = new RegExp(`\\[data-theme="${theme}"\\]\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";
      for (const [token, value] of Object.entries(palette)) {
        expect(block, `${theme} ${token}`).toContain(`${CSS_VARS[token as keyof typeof CSS_VARS]}: ${value};`);
      }
    }
  });

  it("keeps the font stacks of the fixture skin", () => {
    expect(css).toContain(`--font-display: ${legacy.skin.fonts.display};`);
    expect(css).toContain(`--font-type: ${legacy.skin.fonts.type};`);
  });
});
