// Feature: station-template, multi-block run of broadcast-engine Property 12: bounded dead air
// The check of build-schedule.p12-dead-air on random Block_Grids (station-template task 8.11): no gap between
// consecutive playable items exceeds DEAD_AIR_BOUND_MS, no silence is longer than the bound, and no two silences touch,
// at every boundary of the grid.
import fc from "fast-check";
import { describe, it } from "vitest";
import { buildSchedule } from "./build-schedule";
import { DEAD_AIR_BOUND_MS } from "./constants";
import { arbGridCase } from "./testing/grid-arbitraries";
import { NUM_RUNS, isPlayableInSchedule, ok } from "./testing/helpers";

describe("buildSchedule on a Block_Grid", () => {
  it("multi-block Property 12: bounded dead air", () => {
    fc.assert(
      fc.property(arbGridCase, ({ inputs }) => {
        const items = buildSchedule(inputs).schedule.items;
        let lastPlayableEnd: number | null = inputs.carryOverItem?.endMs ?? null;
        items.forEach((it, i) => {
          if (it.type === "silence") {
            ok(it.durationMs <= DEAD_AIR_BOUND_MS, () => `item ${i}: silence of ${it.durationMs} ms`);
            ok(i === 0 || items[i - 1]!.type !== "silence", () => `item ${i}: two silences in a row`);
          }
          if (isPlayableInSchedule(it)) {
            const end = lastPlayableEnd;
            ok(end === null || it.startMs - end <= DEAD_AIR_BOUND_MS, () => `item ${i}: gap of ${it.startMs - end!} ms`);
            lastPlayableEnd = it.endMs;
          }
        });
        const last = items[items.length - 1]!;
        const end = lastPlayableEnd;
        ok(end === null || last.endMs - end <= DEAD_AIR_BOUND_MS, "trailing silence longer than the bound");
      }),
      { numRuns: NUM_RUNS },
    );
  }, 60_000);
});
