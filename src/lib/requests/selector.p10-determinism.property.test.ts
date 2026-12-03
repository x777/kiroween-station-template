import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { NUM_RUNS } from "@station/core/lib/scheduler/testing/helpers";
import { selectRequests } from "./selector";
import { arbScheduleCase, selectorContext } from "./testing/arbitraries";

describe("Request_Selector", () => {
  // Feature: listener-requests, Property 10: Selector determinism
  it("Property 10: identical inputs give identical assignments and rejections", () => {
    fc.assert(
      fc.property(arbScheduleCase, (c) => {
        const input = () => ({
          ...selectorContext(c),
          active: structuredClone(c.records),
          airLog: { assignments: [] },
          baseSchedule: structuredClone(c.schedule),
          stationTime: c.stationTime,
        });
        const a = selectRequests(input());
        const b = selectRequests(input());
        // Input order of the records must not matter either (ordering is by submission time, then id).
        const reversed = selectRequests({ ...input(), active: [...c.records].reverse() });
        expect(b).toEqual(a);
        expect(reversed).toEqual(a);
      }),
      { numRuns: NUM_RUNS },
    );
  }, 60_000);
});
