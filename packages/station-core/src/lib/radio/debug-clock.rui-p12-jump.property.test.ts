// Feature: retro-radio-ui, Property 12: Debug jump lands before the late-night start
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseBlockConfig } from "../scheduler/load-inputs";
import { resolveBlockIntervals, utcDateOf, addDays } from "../scheduler/blocks";
import { arbScheduleInputs } from "../scheduler/testing/arbitraries";
import { DAY, lateWindow } from "../scheduler/testing/helpers";
import type { BlockConfig } from "../scheduler/types";
import { readJson } from "../../test/dj-content";
import { LEGACY_THEMES } from "../../test/legacy-station";
import { DEBUG_JUMP_LEAD_MS } from "./constants";
import { jumpOffset, nextLateNightStart } from "./debug-clock";
import { NUM_RUNS } from "./testing/arbitraries";

const committed = parseBlockConfig(readJson("content/schedule/block-config.json"));
const arbConfig: fc.Arbitrary<BlockConfig> = fc.oneof(fc.constant(committed), arbScheduleInputs.map((g) => g.inputs.blockConfig));
const arbT = fc.integer({ min: Date.UTC(2026, 0, 1), max: Date.UTC(2028, 0, 1) });

/** Independent oracle: window starts are day + startTod for consecutive days. */
function refNext(t: number, cfg: BlockConfig): number {
  const w = lateWindow(cfg)!;
  const day = t - (((t % DAY) + DAY) % DAY);
  for (let k = -1; k <= 2; k++) {
    const s = day + k * DAY + w.s;
    if (s > t + DEBUG_JUMP_LEAD_MS) return s;
  }
  throw new Error("no start found");
}

describe("debug clock", () => {
  it("Property 12: the jump lands DEBUG_JUMP_LEAD_MS before the next late-night interval start", () => {
    fc.assert(
      fc.property(arbConfig, arbT, fc.boolean(), (cfg, t0, nearStart) => {
        // Bias toward just before and after a window start.
        const t = nearStart ? refNext(t0, cfg) - DEBUG_JUMP_LEAD_MS + (t0 % 3) - 1 : t0;
        const s = nextLateNightStart(t, cfg, LEGACY_THEMES)!;
        expect(s).toBe(refNext(t, cfg));
        expect(s).toBeGreaterThan(t + DEBUG_JUMP_LEAD_MS);
        const starts = [utcDateOf(t), addDays(utcDateOf(t), 1)]
          .flatMap((d) => resolveBlockIntervals(d, cfg))
          .filter((iv) => iv.blockId === "late-night")
          .map((iv) => iv.startMs);
        expect(starts).toContain(s);
        expect(starts.some((x) => x > t + DEBUG_JUMP_LEAD_MS && x < s)).toBe(false);
        expect(t + jumpOffset(t, cfg, LEGACY_THEMES)).toBe(s - DEBUG_JUMP_LEAD_MS);
      }),
      { numRuns: NUM_RUNS * 3 },
    );
  });
});
