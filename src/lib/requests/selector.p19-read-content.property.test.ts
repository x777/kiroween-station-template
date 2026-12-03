import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "@station/core/lib/scheduler/testing/helpers";
import { selectRequests } from "./selector";
import { arbScheduleCase, selectorContext } from "./testing/arbitraries";

describe("Request_Selector", () => {
  // Feature: listener-requests, Property 19: Aired read names requester and track
  it("Property 19: the stored request-read text contains the moderated display name and the track title", () => {
    fc.assert(
      fc.property(arbScheduleCase, (c) => {
        const ctx = selectorContext(c);
        const sel = selectRequests({ ...ctx, active: c.records, airLog: { assignments: [] }, baseSchedule: c.schedule, stationTime: c.stationTime });
        for (const a of sel.assignments) {
          const rec = c.records.find((r) => r.requestId === a.requestId)!;
          const title = c.licenses.title(a.trackFile)!;
          ok(a.readText.includes(rec.displayName), () => `read lacks the name ${rec.displayName}: ${a.readText}`);
          ok(a.readText.includes(title), () => `read lacks the title ${title}: ${a.readText}`);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  }, 60_000);
});
