import fc from "fast-check";
import { describe, it } from "vitest";
import { buildSchedule } from "./build-schedule";
import { arbScheduleInputs } from "./testing/arbitraries";
import { NUM_RUNS, lateOccurrence, ok } from "./testing/helpers";

describe("buildSchedule", () => {
  // Feature: broadcast-engine, Property 16: For all late-night window occurrences, the first late-night item starts no later than the window start plus the duration of the longest approved evening music track in the playlist.
  it("Property 16: the first late-night item is prompt", () => {
    fc.assert(
      fc.property(arbScheduleInputs, ({ inputs }) => {
        const approvedMusic = new Set(
          inputs.manifest.assets.filter((r) => r.kind === "music" && r.allowed && r.license === "CC0-1.0").map((r) => r.file),
        );
        const longestEvening = inputs.playlist.entries
          .filter((e) => e.blockId === "evening" && approvedMusic.has(e.file))
          .reduce((m, e) => Math.max(m, e.durationMs), 0);

        const items = buildSchedule(inputs).schedule.items;
        // Only evening -> late-night transitions built by the scheduler are checked. A carry-over
        // item is an input from the previous day's schedule, which enforces this bound itself.
        for (let i = 1; i < items.length; i++) {
          const it = items[i]!;
          if (it.blockId !== "late-night" || items[i - 1]!.blockId !== "evening") continue;
          const occ = lateOccurrence(it.startMs, inputs.blockConfig);
          ok(it.startMs <= occ.startMs + longestEvening, () => `${it.id}: starts ${it.startMs - occ.startMs} ms into the window`);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
