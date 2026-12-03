// Feature: ai-dj-tts, Property 19: TTS failures never cause dead air
import fc from "fast-check";
import { describe, it } from "vitest";
import { buildSchedule } from "../scheduler/build-schedule";
import { DEAD_AIR_BOUND_MS } from "../scheduler/constants";
import { arbDate, arbSeed } from "../scheduler/testing/arbitraries";
import { NUM_RUNS, isPlayableInSchedule, ok } from "../scheduler/testing/helpers";
import { arbCatalogCase } from "./testing/arbitraries";
import { arbGenCase, runCase } from "./testing/fake-providers";

describe("runGeneration + buildSchedule", () => {
  it("Property 19: any pattern of TTS failures still schedules with bounded dead air", async () => {
    await fc.assert(
      fc.asyncProperty(arbGenCase, arbCatalogCase, arbDate, arbSeed, async (c, catalog, date, seed) => {
        const { out } = await runCase(c);
        const assets = [...out.licenses.assets, ...catalog.assets.filter((a) => !out.licenses.assets.some((r) => r.file === a.file))];
        const { schedule } = buildSchedule({
          scheduleDate: date,
          seed,
          playlist: catalog.playlist,
          manifest: { version: 1, assets },
          segments: out.manifest,
          blockConfig: c.blockConfig,
        });
        let lastEnd: number | null = null;
        schedule.items.forEach((it, i) => {
          if (it.type === "silence") ok(it.durationMs <= DEAD_AIR_BOUND_MS, () => `item ${i}: silence of ${it.durationMs} ms`);
          if (isPlayableInSchedule(it)) {
            const end = lastEnd;
            ok(end === null || it.startMs - end <= DEAD_AIR_BOUND_MS, () => `item ${i}: gap of ${it.startMs - end!} ms`);
            lastEnd = it.endMs;
          }
        });
      }),
      { numRuns: NUM_RUNS },
    );
  }, 120_000);
});
