// Feature: station-template, multi-block run of broadcast-engine Property 17: block occurrences partition the timeline
// The check of build-schedule.p17-occurrences on random Block_Grids (station-template task 8.11): the block
// occurrences cover the schedule without overlap, carry their block's persona, never repeat a block back to back, and
// each item's block is the block of the occurrence covering its start.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildSchedule } from "./build-schedule";
import { arbGridCase } from "./testing/grid-arbitraries";
import { NUM_RUNS, ok } from "./testing/helpers";

describe("buildSchedule on a Block_Grid", () => {
  it("multi-block Property 17: block occurrences partition the timeline", () => {
    fc.assert(
      fc.property(arbGridCase, ({ inputs, persona }) => {
        const { schedule, blockOccurrences: occ } = buildSchedule(inputs);
        const items = schedule.items;
        expect(occ[0]!.startMs).toBe(items[0]!.startMs);
        expect(occ[occ.length - 1]!.endMs).toBe(items[items.length - 1]!.endMs);
        occ.forEach((o, i) => {
          ok(o.endMs > o.startMs, `occurrence ${i} is empty`);
          ok(o.personaId === persona.get(o.blockId), `occurrence ${i} has the wrong persona`);
          if (i > 0) {
            ok(o.startMs === occ[i - 1]!.endMs, `occurrence ${i} overlaps or leaves a hole`);
            ok(o.blockId !== occ[i - 1]!.blockId, `occurrence ${i} repeats the previous block`);
          }
        });
        let k = 0;
        for (const it of items) {
          while (k < occ.length && occ[k]!.endMs <= it.startMs) k++;
          const o = occ[k];
          ok(o && o.startMs <= it.startMs && it.startMs < o.endMs, () => `${it.id}: no covering occurrence`);
          ok(o.blockId === it.blockId, () => `${it.id}: occurrence block ${o.blockId} != ${it.blockId}`);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  }, 60_000);
});
