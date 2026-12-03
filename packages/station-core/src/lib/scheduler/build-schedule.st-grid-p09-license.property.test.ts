// Feature: station-template, multi-block run of broadcast-engine Property 9: license closed world
// The check of build-schedule.p09-license on random Block_Grids (station-template task 8.11): every non-silence item
// references an Approved_Asset (CC0 music; dj, ident and bed rows allowed under CC0-1.0 or generated).
import fc from "fast-check";
import { describe, it } from "vitest";
import { buildSchedule } from "./build-schedule";
import { arbGridCase } from "./testing/grid-arbitraries";
import { NUM_RUNS, ok } from "./testing/helpers";

describe("buildSchedule on a Block_Grid", () => {
  it("multi-block Property 9: license closed world", () => {
    fc.assert(
      fc.property(arbGridCase, ({ inputs }) => {
        const rows = new Map(inputs.manifest.assets.map((r) => [r.file, r]));
        for (const it of buildSchedule(inputs).schedule.items) {
          if (it.type === "silence") {
            ok(it.assetFile === undefined, "silence with an asset");
            continue;
          }
          if (it.type === "dj" && it.assetFile === undefined) {
            ok(it.speechText?.trim(), "text-only dj slot without text");
            continue;
          }
          const row = rows.get(it.assetFile!);
          ok(row, () => `${it.type} ${it.assetFile}: no manifest row`);
          ok(row.allowed === true, () => `${it.assetFile}: not allowed`);
          if (it.type === "music") ok(row.kind === "music" && row.license === "CC0-1.0", () => `${it.assetFile}: music must be CC0 music`);
          else ok(["CC0-1.0", "generated"].includes(row.license) && row.kind !== "music", () => `${it.assetFile}: bad ${row.kind}/${row.license}`);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  }, 60_000);
});
