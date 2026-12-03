import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "@station/core/lib/scheduler/testing/helpers";
import { REJECT_REASONS, REJECT_REASON_TEXT } from "./reject-reason";
import { statusOf } from "./status";
import { arbStatusCase, arbTimeFor } from "./testing/arbitraries";

describe("Status_Function", () => {
  // Feature: listener-requests, Property 2: Rejected status always carries a vocabulary reason
  it("Property 2: rejected comes with a vocabulary reason and non-empty text; other statuses carry none", () => {
    fc.assert(
      fc.property(
        arbStatusCase.chain((c) => arbTimeFor(c.record, c.airedMs).map((t) => ({ ...c, t }))),
        ({ record, airLog, t }) => {
          const v = statusOf(record, airLog, t);
          if (v.status === "rejected") {
            ok(v.reason !== undefined && REJECT_REASONS.includes(v.reason), () => `reason ${v.reason}`);
            ok(REJECT_REASON_TEXT[v.reason!].trim() !== "", "empty text");
            ok(v.airedMs === undefined, "rejected with airedMs");
          } else {
            ok(v.reason === undefined, () => `${v.status} with reason`);
            ok((v.airedMs !== undefined) === (v.status !== "queued"), () => `${v.status} airedMs ${v.airedMs}`);
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
