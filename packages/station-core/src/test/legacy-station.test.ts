// station-template task 9.1 (Req 2.5, 17.5): the legacy fixture config holds today's values, copied verbatim before
// station-template task 9 takes them out of the core, and globals.css beside it is a frozen copy of app/globals.css.
// While a value still has its core constant, this test checks the copy against it; the rest it checks against the
// design's Defaults table and the root content the values came from.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { stationValidate } from "../lib/config";
import { BLOCK_STYLE } from "../lib/music/brief";
import { BLOCK_BPM, DEFAULT_TRACK_COUNTS, HOUSE_BAND } from "../lib/music/constants";
import { generatedMusicCredit } from "../lib/music/credits";
import { GUIDE_ORDER, GUIDE_TEXT } from "../lib/radio/guide";
import { HAUNTED_CODES, HAUNTED_MESSAGES } from "../lib/radio/haunted-messages";
import { CSS_VARS, PALETTES } from "../lib/radio/palette";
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
    expect(legacy.skin.themes).toEqual({ evening: { ...PALETTES.evening }, "late-night": { ...PALETTES["late-night"] } });
    expect(Object.keys(legacy.skin.copy.notices)).toEqual([...HAUNTED_CODES]);
    for (const code of HAUNTED_CODES) expect(legacy.skin.copy.notices[code]).toEqual({ opening: HAUNTED_MESSAGES[code].opening, plain: HAUNTED_MESSAGES[code].plain });
    expect(legacy.skin.copy.guide).toEqual({ name: "Wisp", steps: GUIDE_ORDER.map((id) => ({ id, text: GUIDE_TEXT[id] })) });
  });

  it("holds today's music identity, credit sentence and per-block briefs", () => {
    expect(legacy.music.houseBand).toBe(HOUSE_BAND);
    const generated = { version: 1, assets: [{ file: "public/audio/music/gen-evening-01.mp3", kind: "music" as const, title: "t", artist: "a", license: "CC0-1.0", sourceUrl: "u", dateAdded: "d", allowed: true, generator: "comfyui:minimax-music3" }] };
    expect(legacy.music.creditText.replace("{model}", " with MiniMax-Music3")).toBe(generatedMusicCredit(generated));
    for (const id of ["evening", "late-night"] as const) {
      expect(legacy.music.briefs[id]).toMatchObject({ style: BLOCK_STYLE[id], bpm: [...BLOCK_BPM[id]], count: DEFAULT_TRACK_COUNTS[id] });
    }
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
