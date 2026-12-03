// Mock_MusicProvider (generated-music Req 2.6): deterministic soft chords as 8 kHz 8-bit mono WAV,
// computed only from the request. No network, no files. Good for tests and runs without a GPU.
import { createRng, hashSeed } from "@station/core/lib/scheduler/prng";
import type { MusicProvider, MusicRequest, MusicResult } from "./types";

const RATE = 8000;
/** Cap so mock runs stay small; the generator still measures whatever comes back. */
export const MOCK_MAX_SECONDS = 120;

const CHORDS: readonly (readonly number[])[] = [
  [220.0, 277.18, 329.63],
  [196.0, 246.94, 293.66],
  [174.61, 220.0, 261.63],
  [146.83, 174.61, 220.0],
  [110.0, 130.81, 164.81],
];

export function mockMusicWav(req: MusicRequest): Uint8Array {
  const seconds = Math.max(1, Math.min(MOCK_MAX_SECONDS, Math.round(Number.isFinite(req.durationSec) ? req.durationSec : 1)));
  const rng = createRng("mock-music", hashSeed(`${req.seed}|${req.caption}`));
  const chords = [0, 1, 2, 3].map(() => CHORDS[rng.pickIndex(CHORDS.length)]!);
  const n = seconds * RATE;
  const out = new Uint8Array(44 + n);
  const v = new DataView(out.buffer);
  const str = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) out[o + i] = s.charCodeAt(i);
  };
  str(0, "RIFF");
  v.setUint32(4, 36 + n, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, RATE, true);
  v.setUint32(28, RATE, true);
  v.setUint16(32, 1, true);
  v.setUint16(34, 8, true);
  str(36, "data");
  v.setUint32(40, n, true);
  const fade = Math.min(RATE, n / 4);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const chord = chords[Math.floor(t / 4) % chords.length]!;
    let s = 0;
    for (const f of chord) s += Math.sin(2 * Math.PI * f * t);
    const env = Math.min(1, i / fade, (n - 1 - i) / fade);
    out[44 + i] = Math.round(128 + 127 * 0.2 * (s / chord.length) * env);
  }
  return out;
}

export class MockMusicProvider implements MusicProvider {
  readonly name = "mock" as const;
  readonly model = "chords";
  async generate(request: MusicRequest): Promise<MusicResult> {
    return { ok: true, bytes: mockMusicWav(request) };
  }
}
