import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "@station/core/lib/scheduler/testing/helpers";
import { REQUEST_TTL_MS } from "./constants";
import { statusOf } from "./status";
import { arbStatusCase } from "./testing/arbitraries";

describe("Status_Function", () => {
  // Feature: listener-requests, Property 1: Terminal state after TTL
  it("Property 1: at or after submission + TTL the status is aired or rejected", () => {
    fc.assert(
      fc.property(
        arbStatusCase,
        fc.oneof(fc.constant(0), fc.integer({ min: 0, max: 7 * 86_400_000 })),
        ({ record, airLog }, extra) => {
          const t = record.submittedMs + REQUEST_TTL_MS + extra;
          const s = statusOf(record, airLog, t).status;
          ok(s === "aired" || s === "rejected", () => `status ${s} at TTL+${extra}`);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
