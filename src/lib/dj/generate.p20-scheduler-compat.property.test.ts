// Feature: ai-dj-tts, Property 20: The scheduler ignores the optional segment fields
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildSchedule } from "../scheduler/build-schedule";
import { parseSegmentManifest } from "../scheduler/load-inputs";
import { arbDate, arbSeed } from "../scheduler/testing/arbitraries";
import { NUM_RUNS } from "../scheduler/testing/helpers";
import type { SegmentRow } from "../scheduler/types";
import { serializeDjSegmentManifest } from "./manifest-codec";
import { arbCatalogCase } from "./testing/arbitraries";
import { arbGenCase, runCase } from "./testing/fake-providers";

describe("runGeneration + scheduler", () => {
  it("Property 20: parseSegmentManifest accepts generated manifests and mentions/generator do not change the schedule", async () => {
    await fc.assert(
      fc.asyncProperty(arbGenCase, arbCatalogCase, arbDate, arbSeed, async (c, catalog, date, seed) => {
        const { out } = await runCase(c);
        const parsed = parseSegmentManifest(JSON.parse(serializeDjSegmentManifest(out.manifest)));
        const stripped = {
          segments: out.manifest.segments.map((r): SegmentRow => {
            const { mentions: _m, generator: _g, ...base } = r;
            void _m;
            void _g;
            return base;
          }),
        };
        expect(parsed).toEqual({ segments: [...stripped.segments].sort((a, b) => (a.segmentId < b.segmentId ? -1 : a.segmentId > b.segmentId ? 1 : 0)) });
        const inputs = {
          scheduleDate: date,
          seed,
          playlist: catalog.playlist,
          manifest: { version: 1, assets: [...out.licenses.assets, ...catalog.assets] },
          blockConfig: c.blockConfig,
        };
        const withFields = buildSchedule({ ...inputs, segments: out.manifest });
        const without = buildSchedule({ ...inputs, segments: stripped });
        expect(withFields).toEqual(without);
      }),
      { numRuns: NUM_RUNS },
    );
  }, 120_000);
});
