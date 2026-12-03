// Feature: ai-dj-tts, Property 10: Fallback lines always validate
import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { DJ_SEGMENT_MAX_MS, DJ_SEGMENT_MIN_MS } from "./constants";
import { extractMentions, validateScript } from "./copy-validator";
import { parsePersona } from "./persona";
import { arbPersona, testRules } from "./testing/arbitraries";
import { estimateDurationMs } from "./words";

const rules = testRules();

describe("Fallback lines", () => {
  it("Property 10: every Fallback_Line of an accepted persona validates and is in bounds", () => {
    fc.assert(
      fc.property(fc.constantFrom("evening" as const, "late-night" as const).chain((b) => arbPersona(b)), (raw) => {
        const parsed = parsePersona("p.json", raw, ["mock"]);
        if (!parsed.ok) return;
        const persona = parsed.persona;
        for (const lines of Object.values(persona.fallbackLines)) {
          for (const line of lines ?? []) {
            const allowed: string[] = [];
            const r = validateScript(line, extractMentions(line, allowed), { allowedMentions: allowed, maxWords: persona.maxWords }, rules);
            ok(r.ok, () => `fallback line rejected: ${line} ${JSON.stringify(!r.ok && r.violations)}`);
            const ms = estimateDurationMs(line);
            ok(ms >= DJ_SEGMENT_MIN_MS && ms <= DJ_SEGMENT_MAX_MS, () => `fallback line out of bounds: ${ms}`);
          }
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
