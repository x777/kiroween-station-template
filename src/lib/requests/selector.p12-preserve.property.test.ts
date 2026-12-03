import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { NUM_RUNS, ok } from "@station/core/lib/scheduler/testing/helpers";
import { advance } from "./advance";
import { emptyState } from "./store";
import { selectRequests } from "./selector";
import { arbAssignmentFor, arbScheduleCase, selectorContext } from "./testing/arbitraries";

describe("Request_Selector", () => {
  // Feature: listener-requests, Property 12: Selector preserves existing assignments
  it("Property 12: every pre-existing Air_Assignment stays unchanged and no record is assigned twice", () => {
    fc.assert(
      fc.property(
        arbScheduleCase.chain((c) =>
          fc
            .array(arbAssignmentFor(fc.constantFrom("r0", "r1", "zz"), fc.integer({ min: c.stationTime - 3_600_000, max: c.stationTime + 3_600_000 })), { maxLength: 3 })
            .map((random) => ({ c, random })),
        ),
        fc.integer({ min: 1, max: 1_200_000 }),
        ({ c, random }, step) => {
          const ctx = selectorContext(c);
          // Real assignments from a first run, plus random (possibly odd) ones.
          const first = selectRequests({ ...ctx, active: c.records, airLog: { assignments: random }, baseSchedule: c.schedule, stationTime: c.stationTime });
          const existing = [...random, ...first.assignments];
          const snapshot = structuredClone(existing);
          const state = { ...emptyState(), records: Object.fromEntries(c.records.map((r) => [r.requestId, r])), airLog: { assignments: existing } };
          const out = advance(state, c.schedule, c.stationTime + step, ctx);
          expect(existing).toEqual(snapshot); // inputs not mutated
          for (const a of snapshot) ok(out.state.airLog.assignments.some((b) => JSON.stringify(b) === JSON.stringify(a)), () => `${a.requestId} changed or dropped`);
          for (const n of out.newAssignments) ok(!snapshot.some((a) => a.requestId === n.requestId), () => `${n.requestId} assigned again`);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  }, 60_000);
});
