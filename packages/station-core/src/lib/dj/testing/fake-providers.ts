// Scripted fake providers, a virtual clock and generation-case arbitraries (Req 12.6, 12.7).
import fc from "fast-check";
import type { LicenseRow } from "../../licenses/types";
import { indexManifest } from "../../licenses/index-manifest";
import type { LlmProvider, LlmProviderName, LlmResult } from "../../providers/llm/types";
import { mockCopy } from "../../providers/llm/mock";
import type { TtsProvider, TtsProviderName, TtsResult } from "../../providers/tts/types";
import type { BlockConfig } from "../../scheduler/types";
import { runGeneration, type GenerationInput, type GenerationOutput, type GenerationPorts } from "../generate";
import { buildSegmentPlan } from "../segment-plan";
import type { CopyPrompt, DjSegmentRow, Persona, VoiceEntry } from "../types";
import { IDENT_ROWS, arbBlockConfig, arbPersonaPair, testRules } from "./arbitraries";
import { wavOfDuration } from "./audio-encoders";

export class VirtualClock {
  t = 1_000_000;
  now = () => this.t;
  sleep = async (ms: number) => {
    this.t += Math.max(0, ms);
  };
}

export type LlmOutcome = "valid" | "invalid" | "too-long" | "too-short" | "llm-timeout" | "llm-rate-limited" | "llm-error";
export type TtsOutcome = { kind: "audio"; ms: number } | { kind: "text-only" } | { kind: "tts-error" } | { kind: "tts-timeout" } | { kind: "garbage" };

export const INVALID_COPY = 'Visit https://example.org for "Invented Song" tonight.';
/** Valid copy far below the 20-word minimum, as small local models often write (5 words, 2000 ms). */
export const SHORT_COPY = "Still here on Godwoken Air.";

export class FakeLlm implements LlmProvider {
  readonly calls: { prompt: CopyPrompt; startMs: number }[] = [];
  /** Per call: the outcome and what it returned. */
  readonly results: { outcome: LlmOutcome; result: LlmResult }[] = [];
  constructor(
    readonly name: LlmProviderName,
    readonly network: boolean,
    private readonly outcomes: readonly LlmOutcome[],
    private readonly clock: VirtualClock,
    private readonly latencies: readonly number[] = [0],
  ) {}
  async generate(prompt: CopyPrompt): Promise<LlmResult> {
    const i = this.calls.length;
    this.calls.push({ prompt: structuredClone(prompt), startMs: this.clock.now() });
    this.clock.t += this.latencies[i % this.latencies.length] ?? 0;
    const outcome = this.outcomes.length ? this.outcomes[i % this.outcomes.length]! : "valid";
    let result: LlmResult;
    if (outcome === "valid") result = { ok: true, text: mockCopy(prompt) };
    else if (outcome === "invalid") result = { ok: true, text: INVALID_COPY };
    else if (outcome === "too-long") result = { ok: true, text: Array.from({ length: prompt.maxWords + 3 }, () => "still").join(" ") };
    else if (outcome === "too-short") result = { ok: true, text: SHORT_COPY };
    else result = { ok: false, code: outcome };
    this.results.push({ outcome, result });
    return result;
  }
}

export class FakeTts implements TtsProvider {
  readonly calls: { text: string; voiceId: string; result: TtsResult }[] = [];
  constructor(
    readonly name: TtsProviderName,
    private readonly outcomes: readonly TtsOutcome[],
  ) {}
  async synthesize(text: string, voiceId: string): Promise<TtsResult> {
    const o = this.outcomes.length ? this.outcomes[this.calls.length % this.outcomes.length]! : { kind: "text-only" as const };
    let result: TtsResult;
    if (o.kind === "audio") result = { ok: true, kind: "audio", bytes: wavOfDuration(o.ms) };
    else if (o.kind === "text-only") result = { ok: true, kind: "text-only", estimatedMs: 0 };
    else if (o.kind === "garbage") result = { ok: true, kind: "audio", bytes: new Uint8Array([1, 2, 3, 4, 5]) };
    else result = { ok: false, code: o.kind };
    this.calls.push({ text, voiceId, result });
    return result;
  }
}

/** Durations biased around the 8000 and 45000 ms bounds. */
export const arbAudioMs = fc.oneof(
  fc.integer({ min: 7_000, max: 9_000 }),
  fc.integer({ min: 44_000, max: 70_000 }),
  fc.integer({ min: 1_000, max: 90_000 }),
);

export const arbLlmOutcome = fc.constantFrom<LlmOutcome>("valid", "valid", "valid", "invalid", "too-long", "too-short", "llm-timeout", "llm-rate-limited", "llm-error");
export const arbTtsOutcome: fc.Arbitrary<TtsOutcome> = fc.oneof(
  { arbitrary: arbAudioMs.map((ms) => ({ kind: "audio" as const, ms })), weight: 4 },
  { arbitrary: fc.constant({ kind: "text-only" as const }), weight: 1 },
  { arbitrary: fc.constant({ kind: "tts-error" as const }), weight: 1 },
  { arbitrary: fc.constant({ kind: "tts-timeout" as const }), weight: 1 },
  { arbitrary: fc.constant({ kind: "garbage" as const }), weight: 1 },
);

export interface GenCase {
  personas: Persona[];
  blockConfig: BlockConfig;
  input: GenerationInput;
  ttsName: TtsProviderName;
  llmName: LlmProviderName;
  network: boolean;
  llmOutcomes: LlmOutcome[];
  ttsOutcomes: TtsOutcome[];
  latencies: number[];
}

const FOREIGN: DjSegmentRow[] = [
  { segmentId: "placeholder-evening-ident-01", personaId: "evening-host", kind: "station-ident", assetFile: "", text: "You are on Godwoken Air, stay close to the dial.", durationMs: 9000, blockId: "evening" },
  { segmentId: "hand-edited-late-01", personaId: "late-night-host", kind: "intro", assetFile: "public/audio/dj/hand-edited-late-01.wav", text: "Still here.", durationMs: 12000, blockId: "late-night" },
];

/** Full generator input plus scripted provider behaviour. */
export const arbGenCase: fc.Arbitrary<GenCase> = fc
  .record({
    personas: arbPersonaPair,
    blockConfig: arbBlockConfig,
    seed: fc.string({ maxLength: 8 }),
    ttsName: fc.constantFrom<TtsProviderName>("mock", "piper", "cloudflare"),
    llmName: fc.constantFrom<LlmProviderName>("mock", "groq", "gemini", "cloudflare", "ollama"),
    llmOutcomes: fc.array(arbLlmOutcome, { minLength: 1, maxLength: 12 }),
    ttsOutcomes: fc.array(arbTtsOutcome, { minLength: 1, maxLength: 12 }),
    latencies: fc.array(fc.integer({ min: 0, max: 3_000 }), { minLength: 1, maxLength: 5 }),
    voiceAllowed: fc.record({ evening: fc.boolean(), late: fc.boolean(), emptyUrl: fc.boolean() }),
    foreign: fc.subarray(FOREIGN),
    previous: fc.array(fc.record({ index: fc.nat(20), ext: fc.constantFrom("wav", "mp3"), audio: fc.boolean() }), { maxLength: 4 }),
  })
  .map((g) => {
    const licenses = { version: 1, assets: [...IDENT_ROWS] as LicenseRow[] };
    const plan = buildSegmentPlan({ personas: g.personas, blockConfig: g.blockConfig, playlist: { entries: [] }, licenses: indexManifest(licenses), seed: g.seed });
    const existing: DjSegmentRow[] = [...g.foreign];
    for (const f of g.foreign) {
      if (f.assetFile) licenses.assets.push({ file: f.assetFile, kind: "dj", title: "Hand edited", artist: "Godwoken Air", license: "generated", generator: "piper:x", sourceUrl: "https://example.org", dateAdded: "2026-11-01", allowed: true });
    }
    const seen = new Set<string>();
    for (const p of g.previous) {
      const item = plan[p.index % Math.max(plan.length, 1)];
      if (!item || seen.has(item.segmentId)) continue;
      seen.add(item.segmentId);
      const assetFile = p.audio ? `public/audio/dj/${item.segmentId}.${p.ext}` : "";
      existing.push({ segmentId: item.segmentId, personaId: item.personaId, kind: item.kind, assetFile, text: "Old copy for Godwoken Air.", durationMs: 10_000, blockId: item.blockId });
      if (assetFile) licenses.assets.push({ file: assetFile, kind: "dj", title: "Old", artist: "Godwoken Air", license: "generated", generator: "piper:old", sourceUrl: "https://example.org/old", dateAdded: "2026-11-02", allowed: true });
    }
    const voices: VoiceEntry[] = [];
    for (const [persona, allowed] of [
      [g.personas[0]!, g.voiceAllowed.evening],
      [g.personas[1]!, g.voiceAllowed.late],
    ] as const) {
      for (const provider of ["piper", "cloudflare"] as const) {
        voices.push({
          provider,
          voiceId: persona.voices[provider]!,
          licenseName: "Test license",
          licenseUrl: g.voiceAllowed.emptyUrl && persona.blockId === "late-night" ? "" : `https://example.org/${provider}/${persona.personaId}`,
          publicUseAllowed: allowed,
          synthetic: true,
        });
      }
    }
    const input: GenerationInput = {
      plan,
      personas: g.personas,
      rules: testRules(),
      voices: { voices },
      existing: { segments: existing },
      licenses,
      today: "2026-11-26",
      seed: g.seed,
    };
    return {
      personas: g.personas,
      blockConfig: g.blockConfig,
      input,
      ttsName: g.ttsName,
      llmName: g.llmName,
      network: g.llmName !== "mock",
      llmOutcomes: g.llmOutcomes,
      ttsOutcomes: g.ttsOutcomes,
      latencies: g.latencies,
    };
  });

export function portsFor(c: GenCase): { ports: GenerationPorts; llm: FakeLlm; tts: FakeTts; clock: VirtualClock; logs: string[] } {
  const clock = new VirtualClock();
  const llm = new FakeLlm(c.llmName, c.network, c.llmOutcomes, clock, c.latencies);
  const tts = new FakeTts(c.ttsName, c.ttsName === "mock" ? [{ kind: "text-only" }] : c.ttsOutcomes);
  const logs: string[] = [];
  return { ports: { llm, tts, now: clock.now, sleep: clock.sleep, log: (l) => logs.push(l) }, llm, tts, clock, logs };
}

export async function runCase(c: GenCase) {
  const fakes = portsFor(c);
  const out = await runGeneration(c.input, fakes.ports);
  return { out, ...fakes };
}

/** Report entries joined with the LLM calls each segment made (calls are sequential per plan item). */
export function callsBySegment(out: GenerationOutput, llm: FakeLlm) {
  let k = 0;
  return out.report.segments.map((entry) => {
    const n = entry.codes.filter((c) => c.code === "length-retry").length + 1;
    const calls = llm.calls.slice(k, k + n).map((c, i) => ({ ...c, ...llm.results[k + i]! }));
    k += n;
    return { entry, calls };
  });
}
