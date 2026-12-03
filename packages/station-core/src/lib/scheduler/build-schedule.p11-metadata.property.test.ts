import fc from "fast-check";
import { describe, it } from "vitest";
import { buildSchedule } from "./build-schedule";
import { arbScheduleInputs } from "./testing/arbitraries";
import { NUM_RUNS, ok } from "./testing/helpers";

describe("buildSchedule", () => {
  // Feature: broadcast-engine, Property 11: For all music items in a built schedule, the title and artist equal those of the manifest row for the item's asset file.
  it("Property 11: track metadata comes from the manifest", () => {
    fc.assert(
      fc.property(arbScheduleInputs, ({ inputs }) => {
        const rows = new Map(inputs.manifest.assets.map((r) => [r.file, r]));
        for (const it of buildSchedule(inputs).schedule.items) {
          if (it.type !== "music") continue;
          const row = rows.get(it.assetFile!);
          ok(row, () => `${it.assetFile}: no manifest row`);
          ok(it.title === row.title && it.artist === row.artist, () => `${it.assetFile}: metadata not from manifest`);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
