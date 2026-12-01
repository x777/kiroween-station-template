import fc from "fast-check";
import type { DjSegmentManifest, DjSegmentRow } from "../types";

export const arbDjRow: fc.Arbitrary<DjSegmentRow> = fc
  .record(
    {
      segmentId: fc.string({ minLength: 1, maxLength: 12 }),
      personaId: fc.constantFrom("evening-host", "late-night-host", "x"),
      kind: fc.constantFrom("intro", "back-announce", "station-ident", "hand-off", "request-read"),
      assetFile: fc.oneof(fc.constant(""), fc.string({ maxLength: 20 }).map((s) => `public/audio/dj/${s}.wav`)),
      text: fc.string({ maxLength: 40 }),
      durationMs: fc.integer({ min: 1, max: 100_000 }),
      blockId: fc.constantFrom("evening" as const, "late-night" as const),
      mentions: fc.array(fc.string({ maxLength: 10 }), { maxLength: 3 }),
      generator: fc.record({
        llm: fc.constantFrom("cloudflare" as const, "groq" as const, "gemini" as const, "ollama" as const, "mock" as const, "fallback" as const),
        tts: fc.constantFrom("cloudflare" as const, "piper" as const, "mock" as const, "none" as const),
      }),
    },
    { requiredKeys: ["segmentId", "personaId", "kind", "assetFile", "text", "durationMs", "blockId"] },
  );

export const arbDjManifest: fc.Arbitrary<DjSegmentManifest> = fc.array(arbDjRow, { maxLength: 8 }).map((segments) => ({ segments }));
