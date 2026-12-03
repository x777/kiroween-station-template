// Feature: retro-radio-ui, Property 7: Step round-trip
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DIAL_MAX_TENTHS, DIAL_MIN_TENTHS } from "./constants";
import { stepDial } from "./dial";

describe("dial", () => {
  it("Property 7: one step up then one step down returns the start value", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: DIAL_MIN_TENTHS + 1, max: DIAL_MAX_TENTHS - 1 }),
        fc.constantFrom("ArrowUp" as const, "ArrowRight" as const),
        fc.constantFrom("ArrowDown" as const, "ArrowLeft" as const),
        (t, up, down) => {
          expect(stepDial(stepDial(t, up), down)).toBe(t);
        },
      ),
      { numRuns: 200 },
    );
  });
});
