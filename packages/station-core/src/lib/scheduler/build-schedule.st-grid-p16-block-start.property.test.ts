// Feature: station-template, multi-block run of broadcast-engine Property 16: the first item of each block occurrence is prompt
// The check of build-schedule.p16-late-night-start generalised to every boundary of random Block_Grids
// (station-template task 8.11): when the scheduler moves from block A to block X, X's first item starts inside X's
// window and no later than that window's start plus A's overrun bound (A's overrunMs, else A's longest approved
// track). The legacy rule is A = evening, X = late-night. A carry-over is the previous day's item and is not checked.
import fc from "fast-check";
import { describe, it } from "vitest";
import { buildSchedule } from "./build-schedule";
import { arbGridCase, overrunBoundOf } from "./testing/grid-arbitraries";
import { NUM_RUNS, ok } from "./testing/helpers";

describe("buildSchedule on a Block_Grid", () => {
  it("multi-block Property 16: the first item of each block occurrence is prompt", () => {
    fc.assert(
      fc.property(arbGridCase, (c) => {
        const items = buildSchedule(c.inputs).schedule.items;
        for (let i = 1; i < items.length; i++) {
          const it = items[i]!;
          const from = items[i - 1]!.blockId;
          if (it.blockId === from) continue;
          const occ = c.oracle.occurrence(it.startMs);
          ok(it.startMs >= occ.startMs, () => `${it.id}: starts before its ${it.blockId} window`);
          ok(it.startMs <= occ.startMs + overrunBoundOf(c, from), () => `${it.id}: starts ${it.startMs - occ.startMs} ms into ${it.blockId} after ${from}`);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  }, 60_000);
});
