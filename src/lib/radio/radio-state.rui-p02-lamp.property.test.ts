// Feature: retro-radio-ui, Property 2: Lamp matches state
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DEAD_AIR_BOUND_MS } from "@station/core/lib/scheduler/constants";
import { JOINING_BOUND_MS } from "./constants";
import { deriveRadioState, lampOf } from "./radio-state";
import { NUM_RUNS, arbSnapshot } from "./testing/arbitraries";

describe("radio state", () => {
  it("Property 2: the lamp is lit iff on air, labels follow the state, and the bounds hold", () => {
    fc.assert(
      fc.property(arbSnapshot, (s) => {
        const r = deriveRadioState(s);
        const lamp = lampOf(r);
        expect(lamp.lit).toBe(r === "on-air");
        expect(lamp.label).toBe(lamp.lit ? "ON AIR" : r === "joining" ? "TUNING…" : "OFF AIR");
        if (!s.audible && s.lastAudibleMs !== undefined && s.nowMs - s.lastAudibleMs > DEAD_AIR_BOUND_MS) expect(r).not.toBe("on-air");
        if (r === "joining") {
          expect(s.lockedSinceMs).toBeDefined();
          expect(s.nowMs - s.lockedSinceMs!).toBeLessThanOrEqual(JOINING_BOUND_MS);
        }
      }),
      { numRuns: NUM_RUNS * 5 },
    );
  });
});
