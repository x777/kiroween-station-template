// Feature: ai-dj-tts, Property 26: Request reads use the persona on air at the slot start
import fc from "fast-check";
import { describe, it } from "vitest";
import { indexManifest } from "../licenses/index-manifest";
import { DAY, NUM_RUNS, insideLate, lateWindow, ok } from "../scheduler/testing/helpers";
import { composeRequestRead } from "./request-read";
import { testRules } from "./testing/arbitraries";
import { arbRequestCase, withRequest } from "./testing/request-cases";

const rules = testRules();

/** Slot starts biased to the late-night window edges. */
const arbCase = arbRequestCase.chain((c) => {
  const w = lateWindow(c.blockConfig)!;
  const day = c.slotStartMs - (((c.slotStartMs % DAY) + DAY) % DAY);
  return fc
    .oneof(fc.constant(c.slotStartMs), fc.constantFrom(day + w.s, day + w.s - 1, day + w.e, day + w.e - 1, day + w.s + 1))
    .chain((t) => {
      const onAir = insideLate(t, c.blockConfig) ? "late-night" : "evening";
      return fc.record({ c: fc.constant({ ...c, slotStartMs: t }), request: withRequest(c, onAir), onAir: fc.constant(onAir) });
    });
});

describe("composeRequestRead", () => {
  it("Property 26: the persona is late-night-host inside the late-night window and evening-host otherwise", () => {
    fc.assert(
      fc.property(arbCase, ({ c, request, onAir }) => {
        const r = composeRequestRead({ request, slotStartMs: c.slotStartMs, personas: c.personas, blockConfig: c.blockConfig, playlist: c.playlist, licenses: indexManifest({ version: 1, assets: c.assets }), rules });
        ok(r.ok, () => `rejected: ${!r.ok && r.error}`);
        ok(r.read.personaId === (onAir === "late-night" ? "late-night-host" : "evening-host"), () => `got ${r.read.personaId} at ${new Date(c.slotStartMs).toISOString()}`);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
