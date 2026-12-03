import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "@station/core/lib/scheduler/testing/helpers";
import { isRequestable } from "./catalog";
import { selectRequests } from "./selector";
import { statusOf } from "./status";
import { arbScheduleCase, selectorContext } from "./testing/arbitraries";

describe("Status_Function", () => {
  // Feature: listener-requests, Property 3: Aired requests name only catalog tracks
  it("Property 3: with Air_Logs built by the Request_Selector, aired requests are always Catalog_Tracks", () => {
    fc.assert(
      fc.property(arbScheduleCase, fc.integer({ min: 0, max: 3_600_000 }), (c, later) => {
        const ctx = selectorContext(c);
        const sel = selectRequests({ ...ctx, active: c.records, airLog: { assignments: [] }, baseSchedule: c.schedule, stationTime: c.stationTime });
        const airLog = { assignments: sel.assignments };
        for (const r of c.records) {
          for (const t of [c.stationTime, c.stationTime + later, ...sel.assignments.map((a) => a.airedMs)]) {
            if (statusOf(r, airLog, t).status !== "aired") continue;
            ok(isRequestable(r.trackFile, ctx.playlist, ctx.licenses), () => `${r.requestId} aired with non-catalog ${r.trackFile}`);
          }
        }
      }),
      { numRuns: NUM_RUNS },
    );
  }, 60_000);
});
