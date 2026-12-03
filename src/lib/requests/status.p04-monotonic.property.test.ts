import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "@station/core/lib/scheduler/testing/helpers";
import { statusOf } from "./status";
import { arbStatusCase, arbTimeFor } from "./testing/arbitraries";
import type { RequestStatus } from "./types";

const ALLOWED = new Set(["queued>scheduled", "scheduled>aired", "queued>rejected"]);

describe("Status_Function", () => {
  // Feature: listener-requests, Property 4: Status is monotonic
  it("Property 4: between t1 < t2 the status only moves queued -> scheduled -> aired or queued -> rejected", () => {
    fc.assert(
      fc.property(
        arbStatusCase.chain((c) => fc.tuple(arbTimeFor(c.record, c.airedMs), arbTimeFor(c.record, c.airedMs)).map(([a, b]) => ({ ...c, a, b }))),
        ({ record, airLog, a, b }) => {
          if (a === b) return;
          const [t1, t2] = a < b ? [a, b] : [b, a];
          const s1: RequestStatus = statusOf(record, airLog, t1).status;
          const s2: RequestStatus = statusOf(record, airLog, t2).status;
          if (s1 === s2) {
            const r1 = statusOf(record, airLog, t1).reason;
            const r2 = statusOf(record, airLog, t2).reason;
            ok(r1 === r2, () => `reason changed ${r1} -> ${r2}`);
            return;
          }
          ok(ALLOWED.has(`${s1}>${s2}`), () => `illegal transition ${s1} -> ${s2} (t1=${t1}, t2=${t2})`);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
