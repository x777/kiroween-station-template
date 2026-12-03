import fc from "fast-check";
import { describe, it } from "vitest";
import { buildSchedule } from "./build-schedule";
import { arbScheduleInputs } from "./testing/arbitraries";
import { NUM_RUNS, ok } from "./testing/helpers";

describe("buildSchedule", () => {
  // Feature: broadcast-engine, Property 9: For all built schedules, every non-silence item references an Approved_Asset — music items reference a row with allowed: true and license: "CC0-1.0"; dj, ident, and bed items reference a row with allowed: true and license in {CC0-1.0, generated}.
  it("Property 9: license closed world", () => {
    fc.assert(
      fc.property(arbScheduleInputs, ({ inputs }) => {
        const rows = new Map(inputs.manifest.assets.map((r) => [r.file, r]));
        for (const it of buildSchedule(inputs).schedule.items) {
          if (it.type === "silence") {
            ok(it.assetFile === undefined, "silence with an asset");
            continue;
          }
          if (it.type === "dj" && it.assetFile === undefined) {
            // Text-only slot: no audio is played, the client speaks the stored text.
            ok(it.speechText?.trim(), "text-only dj slot without text");
            continue;
          }
          const row = rows.get(it.assetFile!);
          ok(row, () => `${it.type} ${it.assetFile}: no manifest row`);
          ok(row.allowed === true, () => `${it.assetFile}: not allowed`);
          if (it.type === "music") {
            ok(row.kind === "music" && row.license === "CC0-1.0", () => `${it.assetFile}: music must be CC0 music`);
          } else {
            ok(
              ["CC0-1.0", "generated"].includes(row.license) && row.kind !== "music",
              () => `${it.assetFile}: bad ${row.kind}/${row.license}`,
            );
          }
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
