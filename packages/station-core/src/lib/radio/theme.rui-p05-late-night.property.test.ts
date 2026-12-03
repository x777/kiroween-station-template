// Feature: retro-radio-ui, Property 5: Late-night theme bound
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { applyAirLog } from "../requests/overlay";
import { resolvePlayback } from "../scheduler/resolve-playback";
import { scheduleForStationTime } from "../scheduler/schedule-for-time";
import { programAt } from "./program";
import { NUM_RUNS, arbProgramCase } from "./testing/arbitraries";
import { themeFlag, themeName } from "./theme";
import { LEGACY_THEMES } from "../../test/legacy-station";

describe("theme", () => {
  it("Property 5: the theme flag is true iff the first sync is done and the resolved item is late-night", () => {
    const seen = new Set<boolean>();
    fc.assert(
      fc.property(arbProgramCase, fc.boolean(), (c, firstSyncDone) => {
        const onAir = applyAirLog(scheduleForStationTime(c.t, c.ctx.base).schedule, c.airLog, c.ctx.overlay);
        const resolved = resolvePlayback(onAir, c.t, c.unavailable, c.ctx.resolve);
        const flag = themeFlag(programAt(c.t, c.airLog, c.unavailable, c.ctx).nowPlaying, firstSyncDone, LEGACY_THEMES);
        expect(flag).toBe(firstSyncDone && resolved.item.blockId === "late-night");
        expect(themeName(flag, LEGACY_THEMES)).toBe(flag ? "late-night" : "evening");
        seen.add(flag);
      }),
      { numRuns: NUM_RUNS },
    );
    expect(themeFlag(undefined, true, LEGACY_THEMES)).toBe(false);
    expect(seen.has(true) && seen.has(false)).toBe(true);
  }, 120_000);
});
