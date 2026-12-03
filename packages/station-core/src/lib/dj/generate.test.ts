import { describe, expect, it } from "vitest";
import { committedContent } from "../../test/dj-content";
import { measureAudioDurationMs } from "./audio-duration";
import { DJ_SEGMENT_MIN_MS } from "./constants";
import { runGeneration, type GenerationInput, type GenerationPorts } from "./generate";
import { buildSegmentPlan } from "./segment-plan";
import { FakeLlm, FakeTts, SHORT_COPY, VirtualClock, type TtsOutcome } from "./testing/fake-providers";
import type { TtsProviderName } from "../providers/tts/types";
import type { VoiceRegistry } from "./types";
import { estimateDurationMs } from "./words";

const content = committedContent();
const plan = buildSegmentPlan({ personas: content.personas, blockConfig: content.blockConfig, playlist: content.playlist, licenses: content.licenses, seed: "godwoken" });

const input = (over: Partial<GenerationInput> = {}): GenerationInput => ({
  plan,
  personas: content.personas,
  rules: content.rules,
  voices: { voices: [] },
  existing: { segments: [] },
  licenses: content.manifest,
  today: "2026-12-01",
  seed: "godwoken",
  ...over,
});

/** An LLM that always writes SHORT_COPY, like the first local Ollama run did for most segments. */
function shortCopyPorts(ttsName: TtsProviderName, ttsOutcomes: TtsOutcome[]): { ports: GenerationPorts; tts: FakeTts } {
  const clock = new VirtualClock();
  const tts = new FakeTts(ttsName, ttsOutcomes);
  return { tts, ports: { llm: new FakeLlm("ollama", false, ["too-short"], clock), tts, now: clock.now, sleep: clock.sleep, log: () => {} } };
}

function fallbackLineOf(segmentId: string): string {
  const item = plan.find((p) => p.segmentId === segmentId)!;
  const lines = content.personas.find((p) => p.personaId === item.personaId)!.fallbackLines[item.kind]!;
  return lines[item.fallbackIndex % lines.length]!;
}

describe("runGeneration: copy below the minimum length (Req 7.6)", () => {
  it("keeps every planned segment when the LLM writes short lines (regression: 7 of 13 dropped on the first Ollama run)", async () => {
    expect(estimateDurationMs(SHORT_COPY)).toBeLessThan(DJ_SEGMENT_MIN_MS);
    const { ports } = shortCopyPorts("mock", [{ kind: "text-only" }]);
    const out = await runGeneration(input(), ports);

    expect(out.report.counts.omitted).toBe(0);
    expect(out.manifest.segments.map((r) => r.segmentId).sort()).toEqual(plan.map((p) => p.segmentId).sort());
    for (const entry of out.report.segments) {
      expect(entry).toMatchObject({ llm: "fallback", validation: "fallback", outcome: "written" });
      expect(entry.codes).toContainEqual({ code: "too-short", detail: String(estimateDurationMs(SHORT_COPY)) });
    }
    for (const row of out.manifest.segments) {
      expect(row.text).toBe(fallbackLineOf(row.segmentId));
      expect(row.durationMs).toBeGreaterThanOrEqual(DJ_SEGMENT_MIN_MS);
      expect(row.generator).toEqual({ llm: "fallback", tts: "none" });
    }
  });

  it("speaks the Fallback_Line again when the short copy came back as short audio", async () => {
    const item = plan[0]!;
    const persona = content.personas.find((p) => p.personaId === item.personaId)!;
    const voices: VoiceRegistry = {
      voices: [{ provider: "piper", voiceId: persona.voices.piper!, licenseName: "Test", licenseUrl: "https://example.org/voice", publicUseAllowed: true, synthetic: true }],
    };
    const { ports, tts } = shortCopyPorts("piper", [{ kind: "audio", ms: 3000 }, { kind: "audio", ms: 12_000 }]);
    const out = await runGeneration(input({ plan: [item], voices }), ports);

    expect(tts.calls.map((c) => c.text)).toEqual([SHORT_COPY, fallbackLineOf(item.segmentId)]);
    const [first, second] = tts.calls.map((c) => (c.result.ok && c.result.kind === "audio" ? measureAudioDurationMs(c.result.bytes) : undefined));
    expect(out.report.segments[0]!.codes).toContainEqual({ code: "too-short", detail: String(first) });
    const row = out.manifest.segments.find((r) => r.segmentId === item.segmentId)!;
    expect(row).toMatchObject({ text: fallbackLineOf(item.segmentId), durationMs: second, assetFile: `public/audio/dj/${item.segmentId}.wav` });
    expect(out.stagedAudio.map((a) => a.file)).toEqual([row.assetFile]);
  });

  it("leaves copy that already fills the segment alone", async () => {
    const clock = new VirtualClock();
    const out = await runGeneration(input(), { llm: new FakeLlm("ollama", false, ["valid"], clock), tts: new FakeTts("mock", [{ kind: "text-only" }]), now: clock.now, sleep: clock.sleep, log: () => {} });
    expect(out.report.segments.every((e) => e.llm === "ollama" && !e.codes.some((c) => c.code === "too-short"))).toBe(true);
    expect(out.report.counts.omitted).toBe(0);
  });
});
