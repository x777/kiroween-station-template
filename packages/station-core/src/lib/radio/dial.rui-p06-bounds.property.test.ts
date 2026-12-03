// Feature: retro-radio-ui, Property 6: Dial bounds
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DIAL_MAX_TENTHS, DIAL_MIN_TENTHS, LEGACY_DIAL } from "../../test/legacy-station";
import { clampTenths, dragDial, quantizeMhz, stepDial, type DialKey } from "./dial";

const KEYS: DialKey[] = ["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft", "PageUp", "PageDown", "Home", "End"];
const clamp = (t: number) => Math.min(DIAL_MAX_TENTHS, Math.max(DIAL_MIN_TENTHS, t));
const DELTA: Record<DialKey, number> = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10, Home: 0, End: 0 };

const inRange = (t: number) => Number.isInteger(t) && t >= DIAL_MIN_TENTHS && t <= DIAL_MAX_TENTHS;

const arbRaw = fc.oneof(
  fc.double(),
  fc.integer({ min: 700, max: 1200 }),
  fc.double({ min: 80, max: 115, noNaN: true }),
  fc.constantFrom(Number.NaN, Infinity, -Infinity, -0, 1e308, -1e308),
);
const arbOp = fc.oneof(
  fc.constantFrom(...KEYS).map((key) => ({ kind: "key" as const, key })),
  fc
    .record({ deltaPx: fc.double({ min: -2000, max: 2000, noNaN: true }), pxPerTenth: fc.double({ min: 0.5, max: 20, noNaN: true }) })
    .map((d) => ({ kind: "drag" as const, ...d })),
);

describe("dial", () => {
  it("Property 6: every value stays an integer in range and matches the reference step and drag", () => {
    fc.assert(
      fc.property(arbRaw, fc.boolean(), fc.array(arbOp, { maxLength: 40 }), (raw, viaMhz, ops) => {
        let t = viaMhz ? quantizeMhz(raw, LEGACY_DIAL) : clampTenths(raw, LEGACY_DIAL);
        expect(inRange(t)).toBe(true);
        for (const op of ops) {
          const before = t;
          if (op.kind === "key") {
            t = stepDial(t, op.key, LEGACY_DIAL);
            const expected = op.key === "Home" ? DIAL_MIN_TENTHS : op.key === "End" ? DIAL_MAX_TENTHS : clamp(before + DELTA[op.key]);
            expect(t).toBe(expected);
          } else {
            t = dragDial(before, op.deltaPx, op.pxPerTenth, LEGACY_DIAL);
            expect(t).toBe(clamp(before + Math.round(op.deltaPx / op.pxPerTenth)));
          }
          expect(inRange(t)).toBe(true);
        }
      }),
      { numRuns: 200 },
    );
  });
});
