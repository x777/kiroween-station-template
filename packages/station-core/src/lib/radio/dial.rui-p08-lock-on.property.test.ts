// Feature: retro-radio-ui, Property 8: Lock-on and value text
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DIAL_MAX_TENTHS, DIAL_MIN_TENTHS, LEGACY_DIAL, LOCK_ON_HALF_WIDTH_TENTHS, STATION_FREQUENCY_TENTHS, STATION_NAME } from "../../test/legacy-station";
import { dialValueText, formatFrequency, isLockedOn } from "./dial";

describe("dial", () => {
  it("Property 8: lock-on matches the range and the value text names the frequency and the station", () => {
    const near = fc.integer({ min: STATION_FREQUENCY_TENTHS - 5, max: STATION_FREQUENCY_TENTHS + 5 });
    fc.assert(
      fc.property(fc.oneof(near, fc.integer({ min: DIAL_MIN_TENTHS, max: DIAL_MAX_TENTHS })), (t) => {
        const locked = Math.abs(t - STATION_FREQUENCY_TENTHS) <= LOCK_ON_HALF_WIDTH_TENTHS;
        expect(isLockedOn(t, LEGACY_DIAL)).toBe(locked);
        const f = formatFrequency(t, LEGACY_DIAL);
        expect(f).toMatch(/^\d{2,3}\.\d MHz$/);
        expect(Number(f.replace(" MHz", ""))).toBe(t / 10);
        const vt = dialValueText(t, LEGACY_DIAL, STATION_NAME);
        expect(vt).toContain(f);
        expect(vt.includes("Godwoken Air")).toBe(locked);
      }),
      { numRuns: 300 },
    );
  });
});
