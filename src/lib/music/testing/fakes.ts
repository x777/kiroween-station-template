// Fakes and generators for generated-music tests (Req 8.1). Tests never need Ollama or ComfyUI.
import fc from "fast-check";
import { encodeWav } from "@station/core/lib/dj/testing/audio-encoders";
import type { LlmProvider, LlmResult, TextRequest } from "@station/core/lib/providers/llm/types";
import type { MusicProvider, MusicRequest, MusicResult } from "@/lib/providers/music/types";

/** A WAV of exactly `ms` milliseconds at 1 kHz 8-bit mono: one byte per millisecond. */
export function wavMs(ms: number): Uint8Array {
  return encodeWav({ sampleRate: 1000, channels: 1, bitsPerSample: 8, sampleCount: Math.max(0, Math.round(ms)) }).bytes;
}

/** LLM replies for briefs: valid JSON, broken shapes, banned or duplicate titles, failures. */
export type BriefReply =
  | { kind: "valid"; title: string; mood: string; tempoBpm: number; instruments: string[]; fenced: boolean }
  | { kind: "text"; text: string }
  | { kind: "fail" };

export class ScriptedLlm implements LlmProvider {
  readonly name = "ollama" as const;
  readonly network = false;
  readonly calls: TextRequest[] = [];
  constructor(private readonly replies: readonly BriefReply[]) {}
  async generate(): Promise<LlmResult> {
    return { ok: false, code: "llm-error" };
  }
  async complete(req: TextRequest): Promise<LlmResult> {
    const r = this.replies.length ? this.replies[this.calls.length % this.replies.length]! : { kind: "fail" as const };
    this.calls.push(req);
    if (r.kind === "fail") return { ok: false, code: "llm-timeout" };
    if (r.kind === "text") return { ok: true, text: r.text };
    const json = JSON.stringify({ title: r.title, mood: r.mood, tempoBpm: r.tempoBpm, instruments: r.instruments });
    return { ok: true, text: r.fenced ? `Here you go:\n\`\`\`json\n${json}\n\`\`\`` : json };
  }
}

const WORD = fc.constantFrom("Amber", "Lantern", "Quiet", "Harbor", "Moth", "Velvet", "Hallway", "Ember", "Willow", "Silver", "Drift", "Echo");
export const arbTitle = fc.array(WORD, { minLength: 1, maxLength: 4 }).map((w) => w.join(" "));
export const arbBriefReply: fc.Arbitrary<BriefReply> = fc.oneof(
  {
    arbitrary: fc.record({
      kind: fc.constant("valid" as const),
      title: arbTitle,
      mood: fc.constantFrom("warm and easy", "calm and a little uncanny", "slow, soft and kind"),
      tempoBpm: fc.integer({ min: 40, max: 160 }),
      instruments: fc.uniqueArray(fc.constantFrom("felt piano", "upright bass", "music box", "brushed drums", "Rhodes piano", "cello"), { minLength: 0, maxLength: 6 }),
      fenced: fc.boolean(),
    }),
    weight: 6,
  },
  {
    arbitrary: fc.constantFrom(
      "not json at all",
      '{"title": "Track 9", "mood": "fine", "tempoBpm": 80, "instruments": ["piano"]}',
      '{"title": "Sponsored by Zorblax", "mood": "fine", "tempoBpm": 80, "instruments": ["piano"]}',
      '{"title": "\\"Quoted\\" Song", "mood": "warm", "tempoBpm": 80, "instruments": ["piano"]}',
      '{"title": "One Two Three Four Five Six Seven", "mood": "warm", "tempoBpm": 80, "instruments": ["piano"]}',
      '{"title": "Godwoken Air Theme", "mood": "warm", "tempoBpm": 80, "instruments": ["piano"]}',
      '{"title": "Ok", "mood": "warm", "tempoBpm": "85", "instruments": "piano, cello"}',
      '{"title": "", "mood": "", "tempoBpm": null, "instruments": []}',
      "[1, 2, 3]",
    ).map((text) => ({ kind: "text" as const, text })),
    weight: 3,
  },
  { arbitrary: fc.constant({ kind: "fail" as const }), weight: 1 },
);

export type RenderBehavior = { kind: "wav"; ms: number } | { kind: "error" } | { kind: "garbage" } | { kind: "throw" };

/** Durations around the 20 s and 360 s bounds plus ordinary lengths. */
export const arbRenderBehavior: fc.Arbitrary<RenderBehavior> = fc.oneof(
  { arbitrary: fc.integer({ min: 25_000, max: 200_000 }).map((ms) => ({ kind: "wav" as const, ms })), weight: 5 },
  { arbitrary: fc.integer({ min: 18_000, max: 22_000 }).map((ms) => ({ kind: "wav" as const, ms })), weight: 2 },
  { arbitrary: fc.integer({ min: 358_000, max: 362_000 }).map((ms) => ({ kind: "wav" as const, ms })), weight: 1 },
  { arbitrary: fc.constantFrom<RenderBehavior>({ kind: "error" }, { kind: "garbage" }, { kind: "throw" }), weight: 2 },
);

export class ScriptedMusic implements MusicProvider {
  readonly name = "mock" as const;
  readonly model = "scripted";
  readonly calls: MusicRequest[] = [];
  constructor(private readonly behaviors: readonly RenderBehavior[]) {}
  async generate(req: MusicRequest): Promise<MusicResult> {
    const b = this.behaviors.length ? this.behaviors[this.calls.length % this.behaviors.length]! : { kind: "wav" as const, ms: 60_000 };
    this.calls.push(req);
    if (b.kind === "throw") throw new Error("provider crashed");
    if (b.kind === "error") return { ok: false, code: "music-error", detail: "scripted failure" };
    if (b.kind === "garbage") return { ok: true, bytes: new Uint8Array([1, 2, 3, 4, 5, 6]) };
    return { ok: true, bytes: wavMs(b.ms) };
  }
}
