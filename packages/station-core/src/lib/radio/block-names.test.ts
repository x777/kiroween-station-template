// station-template tasks 8.10 and 9.11 (Req 2.1, 7.5, 9.1, 9.6): show names, show labels and themes come from the
// station config's blocks[] and identity, the theme on air follows the block's themeName once the first clock sync has
// settled, and the preview jump lands before the next block whose theme differs from the default. The legacy mapping
// still gives today's late-night flag, theme names and labels.
import { describe, expect, it } from "vitest";
import { legacyStationConfig } from "../../test/legacy-station";
import { normalizeBlocks } from "../scheduler/block-grid";
import { resolveBlockIntervals } from "../scheduler/blocks";
import type { BlockConfig, NowPlaying, ScheduleItem } from "../scheduler/types";
import { radioLookOf } from "./content";
import { DEBUG_JUMP_LEAD_MS } from "./constants";
import { jumpLabel, jumpOffset, nextLateNightStart } from "./debug-clock";
import { itemText, nowPlayingText, offAirLine, showNameFor, stationBreakText, textContextOf, waitingText } from "./now-playing-text";
import { activeTheme, onAirLook, showLabelFor, themeFlag, themeName, type BlockThemes, type ShowText } from "./theme";

const item = (blockId: string, personaId = `${blockId}-host`): ScheduleItem => ({ id: "x", type: "music", startMs: 0, durationMs: 1, endMs: 1, blockId, personaId });
const np = (blockId: string): NowPlaying => ({ item: item(blockId), offsetMs: 0, blockId, personaId: `${blockId}-host`, status: "ok" });

const themes: BlockThemes = { byBlock: { "morning-hymnal": "walnut", "all-hallows-eve": "walnut", "the-vigil": "candlelight" }, initial: "walnut" };
const shows: Record<string, ShowText> = {
  "morning-hymnal": { name: "Morning Hymnal", personaId: "staff-announcer" },
  "all-hallows-eve": { name: "All Hallows' Eve", label: "All Hallows' Eve with {persona}", personaId: "hostess" },
  "the-vigil": { name: "The Vigil", label: "The Vigil, kept by {persona}", personaId: "vigil-keeper" },
};
const personaNames = { "staff-announcer": "Clement Hale", hostess: "Ruth Ellery", "vigil-keeper": "Amos Whitlock" };
const notices = { "empty-frequency": { opening: "Only a soft hiss on this channel.", plain: "No station broadcasts here." }, unknown: { opening: "A fault.", plain: "Press Retune." } };
const ctx = { personaNames, stationName: "Test Station", showNames: { "morning-hymnal": "Morning Hymnal", "the-vigil": "The Vigil" }, notices };

describe("show names and station words from the config", () => {
  it("name the block on air from blocks[].name, and the station from identity.name", () => {
    expect(showNameFor("morning-hymnal", ctx)).toBe("Morning Hymnal");
    expect(showNameFor("toString", ctx)).toBe("the broadcast");
    expect(offAirLine({ ...np("the-vigil"), personaId: "vigil-keeper" }, ctx)).toBe("Now on Test Station: The Vigil with Amos Whitlock.");
    expect(offAirLine(undefined, ctx)).toBe(waitingText("Test Station"));
    expect(waitingText("Test Station")).toBe("Test Station is waiting on the dial.");
    expect(itemText({ ...item("the-vigil"), type: "ident" }, ctx).primary).toBe(stationBreakText("Test Station"));
    expect(stationBreakText("Test Station")).toBe("Test Station, station break");
    expect(itemText({ ...item("the-vigil"), type: "silence" }, ctx).primary).toBe("Test Station fading out");
    expect(nowPlayingText("static", undefined, undefined, ctx).primary).toBe("Only a soft hiss on this channel. No station broadcasts here.");
    expect(nowPlayingText("on-air", undefined, undefined, ctx).primary).toBe("Test Station");
  });

  it("build the text context from a station's look", () => {
    const look = radioLookOf(legacyStationConfig());
    const legacy = textContextOf({ ...look, personaNames: { "late-night-host": "The Night Clerk" } });
    expect(legacy).toMatchObject({ stationName: "Godwoken Air", showNames: { evening: "the evening show", "late-night": "the late-night show" } });
    expect(legacy.notices).toBe(look.skin.copy.notices);
    expect(offAirLine(np("late-night"), legacy)).toBe("Now on Godwoken Air: the late-night show with The Night Clerk.");
  });

  it("render a block's show label with its host's name, and no label for a block without one", () => {
    expect(showLabelFor("the-vigil", shows, personaNames)).toBe("The Vigil, kept by Amos Whitlock");
    expect(showLabelFor("morning-hymnal", shows, personaNames)).toBeUndefined();
    expect(showLabelFor("all-hallows-eve", shows, {})).toBe("All Hallows' Eve with your host");
    expect(showLabelFor("toString", shows, personaNames)).toBeUndefined();
    const legacy = radioLookOf(legacyStationConfig());
    expect(showLabelFor("late-night", legacy.shows, { "late-night-host": "The Night Clerk" })).toBe("After Dark with The Night Clerk");
    expect(showLabelFor("evening", legacy.shows, { "evening-host": "Mara Vell" })).toBeUndefined();
  });
});

describe("the theme on air", () => {
  it("is the themeName of the block on air once the first sync has settled", () => {
    expect(activeTheme(np("the-vigil"), true, themes)).toBe("candlelight");
    expect(activeTheme(np("morning-hymnal"), true, themes)).toBe("walnut");
  });

  it("is the station's default theme before the first sync, with nothing on air, or for a block the map does not name", () => {
    expect(activeTheme(np("the-vigil"), false, themes)).toBe("walnut");
    expect(activeTheme(undefined, true, themes)).toBe("walnut");
    expect(activeTheme(np("toString"), true, themes)).toBe("walnut");
  });

  it("raises the flag for a block whose theme is not the default, and names the other theme", () => {
    expect(themeFlag(np("the-vigil"), true, themes)).toBe(true);
    expect([themeFlag(np("all-hallows-eve"), true, themes), themeFlag(np("the-vigil"), false, themes), themeFlag(undefined, true, themes)]).toEqual([false, false, false]);
    expect([themeName(true, themes), themeName(false, themes)]).toEqual(["candlelight", "walnut"]);
    expect(themeName(true, { byBlock: { a: "plain" }, initial: "plain" })).toBe("plain");
  });

  it("matches the legacy late-night flag when the map is the legacy one", () => {
    const legacy = radioLookOf(legacyStationConfig()).themes;
    expect(legacy).toEqual({ byBlock: { evening: "evening", "late-night": "late-night" }, initial: "evening" });
    for (const blockId of ["evening", "late-night"]) {
      for (const synced of [true, false]) expect(activeTheme(np(blockId), synced, legacy)).toBe(themeName(themeFlag(np(blockId), synced, legacy), legacy));
    }
  });

  it("shows the block's label with its theme once the first sync has settled", () => {
    const look = { themes, shows };
    expect(onAirLook({ ...np("the-vigil") }, true, look, personaNames)).toEqual({ theme: "candlelight", showLabel: "The Vigil, kept by Amos Whitlock" });
    expect(onAirLook(np("morning-hymnal"), true, look, personaNames)).toEqual({ theme: "walnut" });
    expect(onAirLook(np("the-vigil"), false, look, personaNames)).toEqual({ theme: "walnut" });
  });
});

describe("the preview jump", () => {
  // The Godwoken grid of the design: the-vigil (04:00 to 11:00) is the one block with another theme.
  const grid: BlockConfig = normalizeBlocks({
    blocks: [
      { blockId: "morning-hymnal", personaId: "staff-announcer", start: "11:00", beds: [], playlistRules: { allowDjSlots: true } },
      { blockId: "all-hallows-eve", personaId: "hostess", start: "01:00", beds: [], playlistRules: { allowDjSlots: true } },
      { blockId: "the-vigil", personaId: "vigil-keeper", start: "04:00", beds: [], playlistRules: { allowDjSlots: true } },
    ],
  });

  it("lands DEBUG_JUMP_LEAD_MS before the next start of the block whose theme differs from the default", () => {
    const t = Date.UTC(2026, 10, 26, 12, 0);
    const vigil = Date.UTC(2026, 10, 27, 4, 0);
    expect(nextLateNightStart(t, grid, themes)).toBe(vigil);
    expect(t + jumpOffset(t, grid, themes)).toBe(vigil - DEBUG_JUMP_LEAD_MS);
    // From inside the vigil, the jump goes to the next day's vigil.
    expect(nextLateNightStart(vigil + 60_000, grid, themes)).toBe(vigil + 86_400_000);
    const starts = resolveBlockIntervals("2026-11-27", grid).filter((iv) => iv.blockId === "the-vigil").map((iv) => iv.startMs);
    expect(starts).toContain(vigil);
  });

  it("does nothing on a station whose blocks all wear the default theme", () => {
    const plain: BlockThemes = { byBlock: { "morning-hymnal": "walnut", "all-hallows-eve": "walnut", "the-vigil": "walnut" }, initial: "walnut" };
    expect(nextLateNightStart(Date.UTC(2026, 10, 26, 12, 0), grid, plain)).toBeUndefined();
    expect(jumpOffset(Date.UTC(2026, 10, 26, 12, 0), grid, plain)).toBe(0);
  });

  it("names the shows it can land in", () => {
    expect(jumpLabel(themes, shows)).toBe("Jump to The Vigil");
    const legacy = radioLookOf(legacyStationConfig());
    expect(jumpLabel(legacy.themes, legacy.shows)).toBe("Jump to the late-night show");
    expect(jumpLabel({ byBlock: { a: "x" }, initial: "x" }, {})).toBe("Jump to the next themed show");
  });
});
