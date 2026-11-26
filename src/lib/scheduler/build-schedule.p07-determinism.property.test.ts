import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildSchedule } from "./build-schedule";
import { arbScheduleInputs } from "./testing/arbitraries";
import { NUM_RUNS } from "./testing/helpers";

describe("buildSchedule", () => {
  // Feature: broadcast-engine, Property 7: For all Schedule_Inputs, calling buildSchedule twice with the same inputs produces identical BuildResults.
  it("Property 7: determinism", () => {
    fc.assert(
      fc.property(arbScheduleInputs, ({ inputs }) => {
        const a = buildSchedule(inputs);
        const b = buildSchedule(structuredClone(inputs));
        expect(b).toStrictEqual(a);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
