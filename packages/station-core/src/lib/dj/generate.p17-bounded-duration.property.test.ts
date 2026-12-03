// Feature: ai-dj-tts, Property 17: Every written row has a bounded duration from the right source
import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { measureAudioDurationMs } from "./audio-duration";
import { DJ_SEGMENT_MAX_MS, DJ_SEGMENT_MIN_MS, LENGTH_RETRY_LIMIT, LENGTH_RETRY_WORD_FACTOR } from "./constants";
import { arbGenCase, callsBySegment, runCase } from "./testing/fake-providers";
import { estimateDurationMs } from "./words";

describe("runGeneration", () => {
  it("Property 17: written rows are in bounds, measured or estimated as appropriate, with bounded retries", async () => {
    await fc.assert(
      fc.asyncProperty(arbGenCase, async (c) => {
        const { out, llm } = await runCase(c);
        const staged = new Map(out.stagedAudio.map((a) => [a.file, a.bytes]));
        const rows = new Map(out.manifest.segments.map((r) => [r.segmentId, r]));
        const persona = (id: string) => c.personas.find((p) => p.personaId === id)!;
        for (const { entry, calls } of callsBySegment(out, llm)) {
          ok(calls.length >= 1 && calls.length <= 1 + LENGTH_RETRY_LIMIT, () => `${entry.segmentId}: ${calls.length} LLM calls`);
          const item = c.input.plan.find((p) => p.segmentId === entry.segmentId)!;
          let expected = persona(item.personaId).maxWords;
          for (const call of calls) {
            ok(call.prompt.maxWords === expected, () => `${entry.segmentId}: maxWords ${call.prompt.maxWords}, want ${expected}`);
            expected = Math.floor(expected * LENGTH_RETRY_WORD_FACTOR);
          }
          const row = rows.get(entry.segmentId);
          if (entry.outcome === "omitted") {
            ok(!row, "omitted segment has a row");
            ok(entry.codes.some((x) => x.code === "out-of-bounds" && x.detail === String(entry.durationMs)), () => `${entry.segmentId}: no out-of-bounds code`);
            continue;
          }
          ok(row !== undefined, "written row missing");
          ok(Number.isInteger(row!.durationMs) && row!.durationMs >= DJ_SEGMENT_MIN_MS && row!.durationMs <= DJ_SEGMENT_MAX_MS, () => `${row!.segmentId}: ${row!.durationMs} ms`);
          if (row!.assetFile) ok(row!.durationMs === measureAudioDurationMs(staged.get(row!.assetFile)!), "audio row duration is not the measured one");
          else ok(row!.durationMs === estimateDurationMs(row!.text), "text-only row duration is not the estimate");
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
