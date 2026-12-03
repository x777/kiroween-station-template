// Feature: retro-radio-ui, Property 1: Dial–audio coupling
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { LOCK_ON_HALF_WIDTH_TENTHS, STATION_FREQUENCY_TENTHS } from "../../test/legacy-station";
import { audioDecision, deriveRadioState } from "./radio-state";
import { NUM_RUNS, arbSnapshot } from "./testing/arbitraries";

describe("radio state", () => {
  it("Property 1: station audio iff tuned in and locked on; static iff tuned in and (no station audio, joining or dead air)", () => {
    fc.assert(
      fc.property(arbSnapshot, (s) => {
        const locked = Math.abs(s.dial - STATION_FREQUENCY_TENTHS) <= LOCK_ON_HALF_WIDTH_TENTHS;
        const d = audioDecision(s);
        expect(d.stationAudio).toBe(s.sessionActive && locked);
        const r = deriveRadioState(s);
        expect(d.staticNoise).toBe(s.sessionActive && (!d.stationAudio || r === "joining" || r === "dead-air"));
        if (!s.sessionActive) {
          expect(d).toEqual({ stationAudio: false, staticNoise: false });
          expect(r).toBe("off");
        }
        if (s.sessionActive && !locked) expect(r).toBe("static");
      }),
      { numRuns: NUM_RUNS * 5 },
    );
  });
});
