import fc from "fast-check";
import { expect, it } from "vitest";
import { normalizeBlocks, resolveGridIntervals } from "./block-grid";
import { buildScheduleOn } from "./build-schedule";
import { arbScheduleInputs } from "./testing/arbitraries";
import { legacyResolveBlockIntervals } from "./testing/block-grid-legacy";

const arbWindow = fc.record({
  startHhMm: fc.record({ h: fc.integer({ min: 0, max: 23 }), m: fc.integer({ min: 0, max: 59 }) }).map(({ h, m }) => `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`),
  endHhMm: fc.record({ h: fc.integer({ min: 0, max: 23 }), m: fc.integer({ min: 0, max: 59 }) }).map(({ h, m }) => `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`),
});

it("intervals", () => {
  fc.assert(
    fc.property(arbScheduleInputs, fc.option(arbWindow, { nil: undefined }), fc.constantFrom("both", "no-late", "no-evening", "none"), ({ inputs }, w, shape) => {
      let cfg = inputs.blockConfig;
      if (w) cfg = { ...cfg, blocks: cfg.blocks.map((b) => (b.blockId === "late-night" ? { ...b, window: w } : b)) };
      if (shape === "no-late") cfg = { ...cfg, blocks: cfg.blocks.filter((b) => b.blockId !== "late-night") };
      if (shape === "no-evening") cfg = { ...cfg, blocks: cfg.blocks.filter((b) => b.blockId !== "evening") };
      if (shape === "none") cfg = { blocks: [] };
      const oracle = legacyResolveBlockIntervals(inputs.scheduleDate, cfg);
      expect(resolveGridIntervals(inputs.scheduleDate, normalizeBlocks(cfg))).toEqual(oracle);
      const x = { ...inputs, blockConfig: cfg };
      expect(buildScheduleOn(x, resolveGridIntervals(inputs.scheduleDate, normalizeBlocks(cfg)))).toEqual(buildScheduleOn(x, oracle));
    }),
    { numRuns: 3000 },
  );
}, 600_000);
