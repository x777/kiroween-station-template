// Feature: ai-dj-tts, Property 16: Duration reader matches the encoded length
import fc from "fast-check";
import { describe, it } from "vitest";
import { NUM_RUNS, ok } from "../scheduler/testing/helpers";
import { measureAudioDurationMs } from "./audio-duration";
import { encodeMp3, encodeWav } from "./testing/audio-encoders";

const arbWav = fc.record({
  sampleRate: fc.constantFrom(8000, 16000, 22050, 24000, 44100, 48000),
  channels: fc.integer({ min: 1, max: 2 }),
  bitsPerSample: fc.constantFrom<8 | 16 | 24 | 32>(8, 16, 24, 32),
  sampleCount: fc.integer({ min: 0, max: 60_000 }),
  extraChunks: fc.array(fc.record({ id: fc.constantFrom("LIST", "fact", "junk", "bext"), size: fc.integer({ min: 0, max: 64 }) }), { maxLength: 3 }),
});

const arbMp3 = fc.record({
  sampleRateIndex: fc.constantFrom<0 | 1 | 2>(0, 1, 2),
  bitrateIndex: fc.integer({ min: 1, max: 14 }),
  frames: fc.integer({ min: 1, max: 60 }),
  id3Bytes: fc.option(fc.integer({ min: 0, max: 300 }), { nil: undefined }),
  xing: fc.boolean(),
  mono: fc.boolean(),
});

describe("measureAudioDurationMs", () => {
  it("Property 16: WAV and MP3 durations match the encoded length; bad buffers never throw", () => {
    fc.assert(
      fc.property(arbWav, arbMp3, fc.uint8Array({ maxLength: 512 }), fc.nat(), (w, m, junk, cut) => {
        const wav = encodeWav(w);
        ok(measureAudioDurationMs(wav.bytes) === Math.round(wav.exactMs), () => `wav ${measureAudioDurationMs(wav.bytes)} vs ${wav.exactMs}`);
        const mp3 = encodeMp3(m);
        ok(measureAudioDurationMs(mp3.bytes) === Math.round(mp3.exactMs), () => `mp3 ${measureAudioDurationMs(mp3.bytes)} vs ${mp3.exactMs}`);
        for (const bytes of [junk, wav.bytes.slice(0, cut % (wav.bytes.length + 1)), mp3.bytes.slice(0, cut % (mp3.bytes.length + 1))]) {
          const r = measureAudioDurationMs(bytes);
          ok(r === undefined || (Number.isInteger(r) && r >= 0), () => `bad result ${r}`);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
