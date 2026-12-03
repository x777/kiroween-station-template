// Feature: station-template, multi-block run of broadcast-engine Property 10: unapproved entries are excluded and reported
// The check of build-schedule.p10-excluded on random Block_Grids (station-template task 8.11): a playlist entry with
// no manifest row, or a music row that is disallowed or non-CC0, never airs and is listed as excluded, and nothing
// approved is reported, in whichever block of the grid the entry sits.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildSchedule } from "./build-schedule";
import { arbGridCase } from "./testing/grid-arbitraries";
import { NUM_RUNS } from "./testing/helpers";

describe("buildSchedule on a Block_Grid", () => {
  it("multi-block Property 10: unapproved entries are excluded and reported", () => {
    fc.assert(
      fc.property(arbGridCase, ({ inputs, unapprovedFiles }) => {
        const result = buildSchedule(inputs);
        const scheduled = new Set(result.schedule.items.map((it) => it.assetFile));
        for (const file of unapprovedFiles) {
          expect(scheduled.has(file)).toBe(false);
          expect(result.excluded).toContain(file);
        }
        expect(result.excluded.every((f) => unapprovedFiles.includes(f))).toBe(true);
      }),
      { numRuns: NUM_RUNS },
    );
  }, 60_000);
});
