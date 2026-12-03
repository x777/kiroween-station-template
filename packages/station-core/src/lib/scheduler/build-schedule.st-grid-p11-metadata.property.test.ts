// Feature: station-template, multi-block run of broadcast-engine Property 11: track metadata comes from the manifest
// The check of build-schedule.p11-metadata on random Block_Grids (station-template task 8.11): every music item's
// title and artist equal those of the manifest row of its file.
import fc from "fast-check";
import { describe, it } from "vitest";
import { buildSchedule } from "./build-schedule";
import { arbGridCase } from "./testing/grid-arbitraries";
import { NUM_RUNS, ok } from "./testing/helpers";

describe("buildSchedule on a Block_Grid", () => {
  it("multi-block Property 11: track metadata comes from the manifest", () => {
    fc.assert(
      fc.property(arbGridCase, ({ inputs }) => {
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
  }, 60_000);
});
