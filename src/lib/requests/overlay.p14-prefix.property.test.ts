import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "@station/core/lib/scheduler/testing/helpers";
import { applyAirLog } from "./overlay";
import { arbOverlayCase } from "./testing/arbitraries";

describe("Air_Log_Overlay", () => {
  // Feature: listener-requests, Property 14: Overlay prefix stability
  it("Property 14: every item ending at or before the earliest Aired_Time is unchanged", () => {
    fc.assert(
      fc.property(arbOverlayCase, (c) => {
        const out = applyAirLog(c.schedule, c.airLog, { licenses: c.licenses, blockConfig: c.inputs.blockConfig, playlist: c.inputs.playlist });
        const earliest = Math.min(...c.airLog.assignments.map((a) => a.airedMs));
        c.schedule.items.forEach((it, i) => {
          if (it.endMs > earliest) return;
          ok(JSON.stringify(out.items[i]) === JSON.stringify(it), () => `item ${it.id} changed`);
        });
      }),
      { numRuns: NUM_RUNS },
    );
  }, 60_000);
});
