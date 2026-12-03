// station-template tasks 8.5 and 8.10 (Req 2.5, 9.1): the show-name table keeps its legacy keys behind a string-keyed
// lookup (any other block reads the evening show until task 9.11 takes names from blocks[].name), and the theme on air
// follows the block's themeName once the first clock sync has settled.
import { describe, expect, it } from "vitest";
import type { NowPlaying, ScheduleItem } from "../scheduler/types";
import { offAirLine, showNameFor } from "./now-playing-text";
import { activeTheme, themeFlag, themeName } from "./theme";

const item = (blockId: string, personaId = `${blockId}-host`): ScheduleItem => ({ id: "x", type: "music", startMs: 0, durationMs: 1, endMs: 1, blockId, personaId });
const np = (blockId: string): NowPlaying => ({ item: item(blockId), offsetMs: 0, blockId, personaId: `${blockId}-host`, status: "ok" });

describe("show names by block id", () => {
  it("read today's names for the two legacy blocks and the evening show for any other block", () => {
    expect(showNameFor("evening")).toBe("the evening show");
    expect(showNameFor("late-night")).toBe("the late-night show");
    expect(showNameFor("deep-focus")).toBe("the evening show");
    expect(showNameFor("constructor")).toBe("the evening show");
    expect(offAirLine(np("late-night"), { personaNames: { "late-night-host": "The Night Clerk" } })).toBe("Now on Godwoken Air: the late-night show with The Night Clerk.");
  });
});

describe("activeTheme", () => {
  const themes = { byBlock: { "morning-hymnal": "walnut", "the-vigil": "candlelight" }, initial: "walnut" };

  it("is the themeName of the block on air once the first sync has settled", () => {
    expect(activeTheme(np("the-vigil"), true, themes)).toBe("candlelight");
    expect(activeTheme(np("morning-hymnal"), true, themes)).toBe("walnut");
  });

  it("is the station's default theme before the first sync, with nothing on air, or for a block the map does not name", () => {
    expect(activeTheme(np("the-vigil"), false, themes)).toBe("walnut");
    expect(activeTheme(undefined, true, themes)).toBe("walnut");
    expect(activeTheme(np("toString"), true, themes)).toBe("walnut");
  });

  it("matches the legacy late-night flag when the map is the legacy one", () => {
    const legacy = { byBlock: { evening: "evening", "late-night": "late-night" }, initial: "evening" };
    for (const blockId of ["evening", "late-night"]) {
      for (const synced of [true, false]) expect(activeTheme(np(blockId), synced, legacy)).toBe(themeName(themeFlag(np(blockId), synced)));
    }
  });
});
