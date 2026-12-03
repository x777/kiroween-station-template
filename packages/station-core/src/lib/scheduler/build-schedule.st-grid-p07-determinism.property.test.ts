// Feature: station-template, multi-block run of broadcast-engine Property 7: determinism
// The check of build-schedule.p07-determinism on random Block_Grids (station-template task 8.11): the same inputs,
// cloned, give identical BuildResults.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildSchedule } from "./build-schedule";
import { arbGridCase } from "./testing/grid-arbitraries";
import { NUM_RUNS } from "./testing/helpers";

describe("buildSchedule on a Block_Grid", () => {
  it("multi-block Property 7: determinism", () => {
    fc.assert(
      fc.property(arbGridCase, ({ inputs }) => {
        const a = buildSchedule(inputs);
        const b = buildSchedule(structuredClone(inputs));
        expect(b).toStrictEqual(a);
      }),
      { numRuns: NUM_RUNS },
    );
  }, 60_000);
});
