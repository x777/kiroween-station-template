// Measured_Duration from WAV or MP3 bytes (Req 7.1). Pure, never throws.

export type AudioFormat = "wav" | "mp3";

const ascii = (b: Uint8Array, at: number, len: number) => {
  let s = "";
  for (let i = 0; i < len && at + i < b.length; i++) s += String.fromCharCode(b[at + i]!);
  return s;
};
const u32le = (b: Uint8Array, at: number) => (b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16)) + b[at + 3]! * 0x1000000;
const u32be = (b: Uint8Array, at: number) => b[at]! * 0x1000000 + ((b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!);

export function sniffAudioFormat(bytes: Uint8Array): AudioFormat | undefined {
  if (!(bytes instanceof Uint8Array) || bytes.length < 4) return undefined;
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WAVE") return "wav";
  if (ascii(bytes, 0, 3) === "ID3") return "mp3";
  if (bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0) return "mp3";
  return undefined;
}

/** Duration rounded to a whole millisecond. undefined for unknown or corrupt data. */
export function measureAudioDurationMs(bytes: Uint8Array): number | undefined {
  try {
    const format = sniffAudioFormat(bytes);
    const ms = format === "wav" ? wavDurationMs(bytes) : format === "mp3" ? mp3DurationMs(bytes) : undefined;
    return ms !== undefined && Number.isFinite(ms) && ms >= 0 ? Math.round(ms) : undefined;
  } catch {
    return undefined;
  }
}

function wavDurationMs(b: Uint8Array): number | undefined {
  let at = 12;
  let byteRate: number | undefined;
  while (at + 8 <= b.length) {
    const id = ascii(b, at, 4);
    const size = u32le(b, at + 4);
    const body = at + 8;
    if (id === "fmt ") {
      if (body + 16 > b.length) return undefined;
      byteRate = u32le(b, body + 8);
    } else if (id === "data") {
      if (!byteRate) return undefined;
      const available = b.length - body;
      // Streamed WAVs (e.g. a TTS binary writing to a pipe) may carry 0 or 0xFFFFFFFF here.
      const dataSize = size === 0 || size === 0xffffffff || size > available ? available : size;
      return (dataSize * 1000) / byteRate;
    }
    at = body + size + (size % 2);
  }
  return undefined;
}

const MP3_BITRATES = {
  v1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  v2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
const MP3_RATES: Record<number, number[]> = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

interface FrameHeader {
  length: number;
  samples: number;
  sampleRate: number;
  mpeg1: boolean;
  mono: boolean;
}

/** MPEG Layer III frame header at `at`, or undefined. */
export function readMp3Frame(b: Uint8Array, at: number): FrameHeader | undefined {
  if (at + 4 > b.length || b[at] !== 0xff || (b[at + 1]! & 0xe0) !== 0xe0) return undefined;
  const version = (b[at + 1]! >> 3) & 3;
  const layer = (b[at + 1]! >> 1) & 3;
  if (version === 1 || layer !== 1) return undefined;
  const brIdx = b[at + 2]! >> 4;
  const srIdx = (b[at + 2]! >> 2) & 3;
  const padding = (b[at + 2]! >> 1) & 1;
  if (brIdx === 0 || brIdx === 15 || srIdx === 3) return undefined;
  const mpeg1 = version === 3;
  const bitrate = (mpeg1 ? MP3_BITRATES.v1 : MP3_BITRATES.v2)[brIdx]! * 1000;
  const sampleRate = MP3_RATES[version]![srIdx]!;
  const length = Math.floor(((mpeg1 ? 144 : 72) * bitrate) / sampleRate) + padding;
  return { length, samples: mpeg1 ? 1152 : 576, sampleRate, mpeg1, mono: ((b[at + 3]! >> 6) & 3) === 3 };
}

function mp3DurationMs(b: Uint8Array): number | undefined {
  let at = 0;
  if (ascii(b, 0, 3) === "ID3") {
    if (b.length < 10) return undefined;
    const size = ((b[6]! & 0x7f) << 21) | ((b[7]! & 0x7f) << 14) | ((b[8]! & 0x7f) << 7) | (b[9]! & 0x7f);
    at = 10 + size + (b[5]! & 0x10 ? 10 : 0);
  }
  const first = readMp3Frame(b, at);
  if (!first) return undefined;

  // Xing / Info header inside the first frame.
  const side = first.mpeg1 ? (first.mono ? 17 : 32) : first.mono ? 9 : 17;
  const xing = at + 4 + side;
  const tag = ascii(b, xing, 4);
  if ((tag === "Xing" || tag === "Info") && xing + 12 <= b.length) {
    const flags = u32be(b, xing + 4);
    if (flags & 1) return (u32be(b, xing + 8) * first.samples * 1000) / first.sampleRate;
  }
  const vbri = at + 4 + 32;
  if (ascii(b, vbri, 4) === "VBRI" && vbri + 18 <= b.length) {
    return (u32be(b, vbri + 14) * first.samples * 1000) / first.sampleRate;
  }

  // Walk complete frames.
  // Samples are summed per sample rate so a constant-rate stream divides once (exact rounding).
  const samplesByRate = new Map<number, number>();
  let frames = 0;
  for (;;) {
    const f = readMp3Frame(b, at);
    if (!f || f.length < 4 || at + f.length > b.length) break;
    samplesByRate.set(f.sampleRate, (samplesByRate.get(f.sampleRate) ?? 0) + f.samples);
    frames++;
    at += f.length;
  }
  if (frames === 0) return undefined;
  let ms = 0;
  for (const [rate, samples] of samplesByRate) ms += (samples * 1000) / rate;
  return ms;
}
