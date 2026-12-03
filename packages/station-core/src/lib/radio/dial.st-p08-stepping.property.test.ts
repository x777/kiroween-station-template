// Feature: station-template, Property 8: Dial stepping is exact for AM and FM
import fc from "fast-check";
import { describe, it } from "vitest";
import { validateStationConfig } from "../config/validate";
import type { DialConfig } from "../config/schema";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { legacyStationConfig } from "../../test/legacy-station";
import {
  clampTenths,
  dialSpecOf,
  dialValueText,
  dragDial,
  formatFrequency,
  isLockedOn,
  parseFrequency,
  quantizeMhz,
  stepDial,
  tenthsToMhz,
  type DialKey,
  type DialSpec,
} from "./dial";

const KEYS: DialKey[] = ["ArrowUp", "ArrowRight", "ArrowDown", "ArrowLeft", "PageUp", "PageDown", "Home", "End"];

/**
 * Dial configs the Config_Validator accepts, on AM and on FM: any integer origin (not only a multiple of the step), a
 * band of 2 to 300 steps, the station strictly inside it on the step grid, an optional page step that is a multiple of
 * the fine step, and any lock-on range.
 */
const arbDialConfig: fc.Arbitrary<DialConfig> = fc
  .record({
    band: fc.constantFrom<DialConfig["band"]>("AM", "FM"),
    min: fc.integer({ min: 1, max: 2000 }),
    step: fc.oneof(fc.constantFrom(1, 2, 5, 9, 10), fc.integer({ min: 1, max: 20 })),
    steps: fc.integer({ min: 2, max: 300 }),
    stationAt: fc.double({ min: 0, max: 1, noNaN: true }),
    pageSteps: fc.option(fc.integer({ min: 1, max: 20 }), { nil: undefined }),
    lockOnHalfWidth: fc.integer({ min: 0, max: 60 }),
  })
  .map(({ band, min, step, steps, stationAt, pageSteps, lockOnHalfWidth }) => {
    const j = 1 + Math.min(steps - 2, Math.floor(stationAt * (steps - 1)));
    const dial: DialConfig = { band, min, max: min + steps * step, step, station: min + j * step, lockOnHalfWidth };
    if (pageSteps !== undefined) dial.page = pageSteps * step;
    return dial;
  });

const arbRaw = fc.oneof(
  fc.integer({ min: -5000, max: 10_000 }),
  fc.double({ min: -5000, max: 10_000, noNaN: true }),
  fc.constantFrom(Number.NaN, Infinity, -Infinity, -0, 1e308, -1e308),
);
const arbOp = fc.oneof(
  { weight: 3, arbitrary: fc.constantFrom(...KEYS).map((key) => ({ kind: "key" as const, key })) },
  {
    weight: 1,
    arbitrary: fc
      .record({ deltaPx: fc.double({ min: -3000, max: 3000, noNaN: true }), pxPerUnit: fc.double({ min: 0.05, max: 20, noNaN: true }) })
      .map((d) => ({ kind: "drag" as const, ...d })),
  },
);

const onGrid = (t: number, spec: DialSpec) => Number.isInteger(t) && t >= spec.min && t <= spec.max && (t - spec.min) % spec.step === 0;
const clampRef = (t: number, spec: DialSpec) => Math.min(spec.max, Math.max(spec.min, t));
/** The reference grid position nearest to an integer (ties go up, as Math.round does). */
const snapRef = (t: number, spec: DialSpec) => clampRef(spec.min + Math.round((t - spec.min) / spec.step) * spec.step, spec);

function checkPosition(t: number, spec: DialSpec) {
  ok(onGrid(t, spec), () => `${t} is not a dial position of ${JSON.stringify(spec)}`);
  const text = formatFrequency(t, spec);
  ok(spec.band === "FM" ? /^\d+\.\d MHz$/.test(text) : /^\d+ kHz$/.test(text), () => `${spec.band} text ${text}`);
  ok(parseFrequency(text, spec) === t, () => `${text} parses to ${parseFrequency(text, spec)}, not ${t}`);
  ok(parseFrequency(formatFrequency(t, spec, "kc"), spec) === t, () => `${formatFrequency(t, spec, "kc")} does not round-trip`);
  ok(tenthsToMhz(t, spec) === t / (spec.band === "FM" ? 10 : 1), () => `display value of ${t}`);
  const locked = Math.abs(t - spec.station) <= spec.lockOnHalfWidth;
  ok(isLockedOn(t, spec) === locked, () => `lock-on at ${t}: station ${spec.station} ± ${spec.lockOnHalfWidth}`);
  ok(dialValueText(t, spec, "Test Station").endsWith(locked ? ", Test Station" : ", static"), () => `value text at ${t}`);
}

describe("dial", () => {
  it("Property 8: on every valid AM or FM dial, positions stay on the step grid, steps are exact, text round-trips and lock-on follows the range", () => {
    fc.assert(
      fc.property(arbDialConfig, arbRaw, fc.boolean(), fc.array(arbOp, { maxLength: 40 }), (dial, raw, viaDisplay, ops) => {
        ok(validateStationConfig({ ...legacyStationConfig(), dial }).ok, () => `the validator rejects ${JSON.stringify(dial)}`);
        const spec = dialSpecOf(dial);
        ok(spec.page % spec.step === 0 && spec.page > 0, () => `page ${spec.page} of step ${spec.step}`);

        let t = viaDisplay ? quantizeMhz(raw / (spec.band === "FM" ? 10 : 1), spec) : clampTenths(raw, spec);
        ok(Number.isFinite(raw) ? true : t === spec.station, "non-finite input must land on the station");
        if (!viaDisplay && Number.isFinite(raw) && Math.abs(raw) < 1e15) ok(t === snapRef(raw, spec), () => `clamp of ${raw} gave ${t}`);
        checkPosition(t, spec);

        for (const op of ops) {
          const before = t;
          if (op.kind === "key") {
            t = stepDial(before, op.key, spec);
            const delta = { ArrowUp: spec.step, ArrowRight: spec.step, ArrowDown: -spec.step, ArrowLeft: -spec.step, PageUp: spec.page, PageDown: -spec.page, Home: 0, End: 0 }[op.key];
            const expected = op.key === "Home" ? spec.min : op.key === "End" ? spec.max : clampRef(before + delta, spec);
            ok(t === expected, () => `${op.key} from ${before} gave ${t}, expected ${expected}`);
          } else {
            t = dragDial(before, op.deltaPx, op.pxPerUnit, spec);
            const expected = snapRef(before + Math.round(op.deltaPx / op.pxPerUnit), spec);
            ok(t === expected, () => `drag ${op.deltaPx}px at ${op.pxPerUnit}px/unit from ${before} gave ${t}, expected ${expected}`);
          }
          checkPosition(t, spec);
        }
        // One fine step up then down returns to the start, away from the band edges.
        if (t > spec.min && t < spec.max) ok(stepDial(stepDial(t, "ArrowUp", spec), "ArrowDown", spec) === t, "step round trip");
      }),
      { numRuns: NUM_RUNS * 2 },
    );
  });
});
