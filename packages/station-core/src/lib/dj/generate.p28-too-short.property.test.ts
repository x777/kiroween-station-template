// Feature: ai-dj-tts, Property 28: Copy too short for a segment falls back to the persona line
import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { DJ_SEGMENT_MIN_MS } from "./constants";
import { validateCopy } from "./copy-validator";
import { arbGenCase, callsBySegment, runCase } from "./testing/fake-providers";
import { oracleWordCount } from "./testing/oracles";

/** Estimated_Duration from the independent word count: 400 ms per word at 150 wpm. */
const oracleEstimateMs = (text: string) => oracleWordCount(text) * 400;

describe("runGeneration", () => {
  it("Property 28: LLM copy below the minimum is replaced by the Fallback_Line and never dropped only for being short", async () => {
    let tooShortSeen = 0;
    await fc.assert(
      fc.asyncProperty(arbGenCase, async (c) => {
        const { out, llm } = await runCase(c);
        const rows = new Map(out.manifest.segments.map((r) => [r.segmentId, r]));
        const planById = new Map(c.input.plan.map((p) => [p.segmentId, p]));
        for (const { entry, calls } of callsBySegment(out, llm)) {
          const item = planById.get(entry.segmentId)!;
          const persona = c.personas.find((p) => p.personaId === item.personaId)!;
          const lines = persona.fallbackLines[item.kind] ?? [];
          const row = rows.get(entry.segmentId);
          const tooShort = entry.codes.filter((x) => x.code === "too-short");

          // Every too-short code carries a duration below the minimum, and the segment ends on its Fallback_Line.
          ok(tooShort.length <= 1, () => `${entry.segmentId}: ${tooShort.length} too-short codes`);
          if (tooShort.length === 1) {
            tooShortSeen++;
            ok(Number(tooShort[0]!.detail) < DJ_SEGMENT_MIN_MS, () => `${entry.segmentId}: too-short detail ${tooShort[0]!.detail}`);
            ok(entry.llm === "fallback" && entry.validation === "fallback", () => `${entry.segmentId}: not marked as fallback`);
            if (row) {
              ok(lines.includes(row.text), () => `${entry.segmentId}: written text is not a Fallback_Line`);
              ok(row.generator?.llm === "fallback", () => `${entry.segmentId}: generator.llm is ${row.generator?.llm}`);
            }
          }

          // A segment omitted for a duration below the minimum never ended on LLM copy.
          const oob = entry.codes.find((x) => x.code === "out-of-bounds");
          if (entry.outcome === "omitted" && oob && Number(oob.detail) < DJ_SEGMENT_MIN_MS) {
            ok(entry.llm === "fallback" || lines.length === 0, () => `${entry.segmentId}: LLM copy dropped for being short`);
          }

          // With text-only speech, accepted LLM copy estimated below the minimum is written as the Fallback_Line.
          const last = calls[calls.length - 1]!;
          if (c.ttsName === "mock" && last.result.ok && lines.length > 0) {
            const v = validateCopy(last.result.text, last.prompt, c.input.rules);
            if (v.ok && oracleEstimateMs(v.script.text) < DJ_SEGMENT_MIN_MS) {
              ok(tooShort.length === 1, () => `${entry.segmentId}: short copy has no too-short code`);
              ok(entry.outcome === "written" && row !== undefined && lines.includes(row.text), () => `${entry.segmentId}: short copy was not replaced by its Fallback_Line`);
            }
          }
        }
      }),
      { numRuns: NUM_RUNS },
    );
    ok(tooShortSeen > 0, "no run produced too-short copy");
  });
});
