// Feature: station-template, multi-block run of broadcast-engine Property 15: block window mapping with overrun bound
// The check of build-schedule.p15-late-night generalised to every block of random Block_Grids (station-template task
// 8.11): an item whose start lies in block B's window [start, next start) has blockId B and B's persona, and it ends
// no later than that window occurrence's end plus B's overrun bound (its overrunMs, else its longest approved track),
// and never after the next midnight. The legacy late-night rule is the case B = late-night with lateNightOverrunMs.
import fc from "fast-check";
import { describe, it } from "vitest";
import { midnightUtc } from "./blocks";
import { buildSchedule } from "./build-schedule";
import { arbGridCase, overrunBoundOf } from "./testing/grid-arbitraries";
import { DAY, NUM_RUNS, ok } from "./testing/helpers";

describe("buildSchedule on a Block_Grid", () => {
  it("multi-block Property 15: block window mapping with overrun bound", () => {
    fc.assert(
      fc.property(arbGridCase, (c) => {
        const nextMidnight = midnightUtc(c.inputs.scheduleDate) + DAY;
        const bound = new Map(c.config.blocks.map((b) => [b.id, overrunBoundOf(c, b.id)] as const));
        for (const it of buildSchedule(c.inputs).schedule.items) {
          const occ = c.oracle.occurrence(it.startMs);
          ok(it.blockId === occ.blockId, () => `${it.id}: block ${it.blockId}, its start lies in ${occ.blockId}`);
          ok(it.personaId === c.persona.get(it.blockId), () => `${it.id}: persona ${it.personaId}`);
          const limit = Math.min(nextMidnight, occ.endMs + bound.get(it.blockId)!);
          ok(it.endMs <= limit, () => `${it.id}: ends ${it.endMs - occ.endMs} ms after its ${it.blockId} window (bound ${bound.get(it.blockId)})`);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  }, 60_000);
});
