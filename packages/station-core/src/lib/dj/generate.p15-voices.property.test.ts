// Feature: ai-dj-tts, Property 15: Speech is synthesized only with publicly usable voices
import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { arbGenCase, runCase } from "./testing/fake-providers";

describe("runGeneration", () => {
  it("Property 15: synthesize uses only public-use voices; other personas stay text-only with voice-not-allowed", async () => {
    await fc.assert(
      fc.asyncProperty(arbGenCase.filter((c) => c.ttsName !== "mock"), async (c) => {
        const { out, tts } = await runCase(c);
        const usable = (voiceId: string) =>
          c.input.voices.voices.some(
            (v) => v.provider === c.ttsName && v.voiceId === voiceId && v.publicUseAllowed && v.licenseName.trim() !== "" && v.licenseUrl.trim() !== "",
          );
        for (const call of tts.calls) ok(usable(call.voiceId), () => `synthesized with ${call.voiceId}`);
        const planById = new Map(c.input.plan.map((p) => [p.segmentId, p]));
        for (const entry of out.report.segments) {
          const persona = c.personas.find((p) => p.personaId === planById.get(entry.segmentId)!.personaId)!;
          if (usable(persona.voices[c.ttsName as "piper" | "cloudflare"]!)) continue;
          ok(entry.codes.some((x) => x.code === "voice-not-allowed"), () => `${entry.segmentId}: no voice-not-allowed`);
          const row = out.manifest.segments.find((r) => r.segmentId === entry.segmentId);
          if (entry.outcome === "written") ok(row && row.assetFile === "", () => `${entry.segmentId}: has audio`);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
