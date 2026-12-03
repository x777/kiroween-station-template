// WAV and MP3 test encoders that return the exact expected duration (Req 7.1 tests).

export interface WavParams {
  sampleRate: number;
  channels: number;
  bitsPerSample: 8 | 16 | 24 | 32;
  sampleCount: number;
  /** Extra chunks written between `fmt ` and `data`. */
  extraChunks?: { id: string; size: number }[];
}

const writeTag = (out: Uint8Array, at: number, s: string) => {
  for (let i = 0; i < 4; i++) out[at + i] = s.charCodeAt(i);
};

export function encodeWav(p: WavParams): { bytes: Uint8Array; exactMs: number } {
  const blockAlign = p.channels * (p.bitsPerSample / 8);
  const dataSize = p.sampleCount * blockAlign;
  const extras = p.extraChunks ?? [];
  const extraBytes = extras.reduce((n, c) => n + 8 + c.size + (c.size % 2), 0);
  const total = 12 + 24 + extraBytes + 8 + dataSize;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  writeTag(out, 0, "RIFF");
  dv.setUint32(4, total - 8, true);
  writeTag(out, 8, "WAVE");
  writeTag(out, 12, "fmt ");
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, p.channels, true);
  dv.setUint32(24, p.sampleRate, true);
  dv.setUint32(28, p.sampleRate * blockAlign, true);
  dv.setUint16(32, blockAlign, true);
  dv.setUint16(34, p.bitsPerSample, true);
  let at = 36;
  for (const c of extras) {
    writeTag(out, at, c.id);
    dv.setUint32(at + 4, c.size, true);
    at += 8 + c.size + (c.size % 2);
  }
  writeTag(out, at, "data");
  dv.setUint32(at + 4, dataSize, true);
  return { bytes: out, exactMs: (p.sampleCount * 1000) / p.sampleRate };
}

/** MPEG-1 Layer III. */
export const MP3_V1_BITRATES = [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
export const MP3_V1_RATES = [44100, 48000, 32000];

export interface Mp3Params {
  sampleRateIndex: 0 | 1 | 2;
  /** 1..14 */
  bitrateIndex: number;
  frames: number;
  id3Bytes?: number;
  xing?: boolean;
  mono?: boolean;
}

export function encodeMp3(p: Mp3Params): { bytes: Uint8Array; exactMs: number } {
  const sr = MP3_V1_RATES[p.sampleRateIndex]!;
  const br = MP3_V1_BITRATES[p.bitrateIndex - 1]! * 1000;
  const frameLen = Math.floor((144 * br) / sr);
  const header = (pad = 0) => [0xff, 0xfb, (p.bitrateIndex << 4) | (p.sampleRateIndex << 2) | (pad << 1), p.mono ? 0xc4 : 0x44];
  const chunks: number[][] = [];
  if (p.id3Bytes !== undefined) {
    const n = p.id3Bytes;
    const tag = [0x49, 0x44, 0x33, 4, 0, 0, (n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f];
    chunks.push([...tag, ...new Array(n).fill(0)]);
  }
  if (p.xing) {
    const f = new Array(frameLen).fill(0);
    header().forEach((b, i) => (f[i] = b));
    const at = 4 + (p.mono ? 17 : 32);
    "Xing".split("").forEach((c, i) => (f[at + i] = c.charCodeAt(0)));
    f[at + 7] = 1; // flags: frames present
    const n = p.frames;
    f[at + 8] = (n >>> 24) & 0xff;
    f[at + 9] = (n >>> 16) & 0xff;
    f[at + 10] = (n >>> 8) & 0xff;
    f[at + 11] = n & 0xff;
    chunks.push(f);
  }
  for (let i = 0; i < p.frames; i++) {
    const f = new Array(frameLen).fill(0);
    header().forEach((b, j) => (f[j] = b));
    chunks.push(f);
  }
  const bytes = Uint8Array.from(chunks.flat());
  return { bytes, exactMs: (p.frames * 1152 * 1000) / sr };
}

/** A WAV of a chosen duration in ms (8 kHz, 8-bit mono, so 8 samples per ms). */
export function wavOfDuration(ms: number): Uint8Array {
  return encodeWav({ sampleRate: 8000, channels: 1, bitsPerSample: 8, sampleCount: Math.max(0, Math.round(ms * 8)) }).bytes;
}
