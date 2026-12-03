import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "@station/core/lib/scheduler/testing/helpers";
import { moderate, normalizeText } from "./moderation";
import { arbDedicationText, arbName } from "./testing/arbitraries";
import { oracleIsNormalized } from "./testing/oracles";

const NO_RULES = { terms: [], patterns: [] };

describe("Moderator", () => {
  // Feature: listener-requests, Property 7: Moderator idempotence
  it("Property 7: normalizing or moderating already-moderated text returns the same string", () => {
    fc.assert(
      fc.property(fc.oneof(arbName, fc.string({ unit: "binary", maxLength: 40 })), arbDedicationText, (name, dedication) => {
        const n = normalizeText(name);
        ok(normalizeText(n) === n, () => `normalize not idempotent: ${JSON.stringify(name)} -> ${JSON.stringify(n)} -> ${JSON.stringify(normalizeText(n))}`);
        ok(oracleIsNormalized(n), () => `not normalized: ${JSON.stringify(n)}`);
        const first = moderate(name, dedication, NO_RULES);
        if (first.ok) {
          const second = moderate(first.name, first.dedication, NO_RULES);
          ok(second.ok && second.name === first.name && second.dedication === first.dedication, () => `moderate not idempotent for ${JSON.stringify(name)}`);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
