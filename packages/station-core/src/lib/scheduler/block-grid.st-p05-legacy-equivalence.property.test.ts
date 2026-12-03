// Feature: station-template, Property 5: Legacy equivalence
// For all legacy two-block configs and schedule inputs, the generalised engine (normalizeBlocks and the N-block
// resolver) yields intervals equal to the frozen two-block oracle, and buildSchedule returns the Schedule the frozen
// two-block buildSchedule returns, on either interval source and with the legacy config written as a Block_Grid.
// Validates: Requirements 5.5, 17.4.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { normalizeBlocks, resolveGridIntervals } from "./block-grid";
import { resolveBlockIntervals } from "./blocks";
import { buildSchedule, buildScheduleOn } from "./build-schedule";
import { arbScheduleInputs } from "./testing/arbitraries";
import { legacyAsGrid, legacyBuildSchedule, legacyResolveBlockIntervals } from "./testing/block-grid-legacy";
import { NUM_RUNS } from "./testing/helpers";

describe("block grid", () => {
  it("Property 5: legacy configs give the oracle's intervals and the two-block engine's Schedule", () => {
    fc.assert(
      fc.property(arbScheduleInputs, ({ inputs }) => {
        const date = inputs.scheduleDate;
        const cfg = inputs.blockConfig;
        const oracle = legacyResolveBlockIntervals(date, cfg);
        const grid = resolveGridIntervals(date, normalizeBlocks(cfg));
        expect(grid).toEqual(oracle);
        expect(resolveBlockIntervals(date, cfg)).toEqual(oracle);

        const expected = legacyBuildSchedule(inputs);
        expect(buildSchedule(inputs)).toEqual(expected);
        expect(buildScheduleOn(inputs, oracle)).toEqual(expected);

        // Req 5.5: the evening and late-night blocks expressed as a Block_Grid run the same day.
        const asGrid = { ...inputs, blockConfig: legacyAsGrid(cfg) };
        expect(resolveBlockIntervals(date, asGrid.blockConfig)).toEqual(oracle);
        expect(buildSchedule(asGrid)).toEqual(expected);
      }),
      { numRuns: NUM_RUNS },
    );
  }, 60_000);
});
