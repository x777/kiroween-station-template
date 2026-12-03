import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildSchedule } from "./build-schedule";
import { arbScheduleInputs } from "./testing/arbitraries";
import { NUM_RUNS } from "./testing/helpers";

describe("buildSchedule", () => {
  // Feature: broadcast-engine, Property 10: For all playlists, any entry whose file has no manifest row, or a music row that is disallowed or non-CC0, is absent from the schedule and present in the excluded list.
  it("Property 10: unapproved entries are excluded and reported", () => {
    fc.assert(
      fc.property(arbScheduleInputs, ({ inputs, unapprovedFiles }) => {
        const result = buildSchedule(inputs);
        const scheduled = new Set(result.schedule.items.map((it) => it.assetFile));
        for (const file of unapprovedFiles) {
          expect(scheduled.has(file)).toBe(false);
          expect(result.excluded).toContain(file);
        }
        // Nothing approved is reported as excluded.
        expect(result.excluded.every((f) => unapprovedFiles.includes(f))).toBe(true);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
