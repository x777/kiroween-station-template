// Feature: station-template, Property 5: Legacy equivalence
// For all legacy two-block configs and schedule inputs, the generalised engine (normalizeBlocks and the N-block
// resolver) yields intervals equal to the frozen two-block oracle, and buildSchedule returns the same Schedule on
// either interval source. Validates: Requirements 5.5, 17.4.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { normalizeBlocks, resolveGridIntervals } from "./block-grid";
import { resolveBlockIntervals } from "./blocks";
import { buildSchedule, buildScheduleOn } from "./build-schedule";
import { arbScheduleInputs } from "./testing/arbitraries";
import { legacyResolveBlockIntervals } from "./testing/block-grid-legacy";
import { NUM_RUNS } from "./testing/helpers";

describe("block grid", () => {
  it("Property 5: legacy configs give the oracle's intervals and the same Schedule on either interval source", () => {
    fc.assert(
      fc.property(arbScheduleInputs, ({ inputs }) => {
        const date = inputs.scheduleDate;
        const cfg = inputs.blockConfig;
        const oracle = legacyResolveBlockIntervals(date, cfg);
        const grid = resolveGridIntervals(date, normalizeBlocks(cfg));
        expect(grid).toEqual(oracle);
        expect(resolveBlockIntervals(date, cfg)).toEqual(oracle);
        const fromOracle = buildScheduleOn(inputs, oracle);
        expect(buildScheduleOn(inputs, grid)).toEqual(fromOracle);
        expect(buildSchedule(inputs)).toEqual(fromOracle);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
