// Local Piper TTS (Req 6.1, 8.1). Node-only: spawns PIPER_BIN with text on stdin and raw
// 16-bit mono PCM on stdout, then wraps it in a WAV header. Never imported by app code.
// Writes no files; the child is killed on abort or timeout.
import { spawn as nodeSpawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { TTS_TIMEOUT_MS } from "../../dj/constants";
import type { TtsProvider, TtsResult } from "./types";

export interface ChildLike {
  stdin: { write(data: string): unknown; end(): unknown } | null;
  stdout: { on(event: "data", fn: (chunk: Uint8Array) => void): unknown } | null;
  on(event: "close", fn: (code: number | null) => void): unknown;
  on(event: "error", fn: (err: Error) => void): unknown;
  kill(): unknown;
}
export type SpawnLike = (bin: string, args: string[]) => ChildLike;

export interface PiperOptions {
  spawn?: SpawnLike;
  /** Sample rate lookup; defaults to `<model>.json` audio.sample_rate, else 22050. */
  sampleRate?: (modelPath: string) => number;
  timeoutMs?: number;
}

function sampleRateFromConfig(modelPath: string): number {
  try {
    const cfg = JSON.parse(readFileSync(`${modelPath}.json`, "utf8")) as { audio?: { sample_rate?: number } };
    const sr = cfg.audio?.sample_rate;
    return Number.isInteger(sr) && sr! > 0 ? sr! : 22050;
  } catch {
    return 22050;
  }
}

/** RIFF/WAVE header + 16-bit mono PCM. */
export function wrapPcm16Mono(pcm: Uint8Array, sampleRate: number): Uint8Array {
  const out = new Uint8Array(44 + pcm.length);
  const dv = new DataView(out.buffer);
  const tag = (at: number, s: string) => [...s].forEach((c, i) => (out[at + i] = c.charCodeAt(0)));
  tag(0, "RIFF");
  dv.setUint32(4, 36 + pcm.length, true);
  tag(8, "WAVE");
  tag(12, "fmt ");
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, sampleRate, true);
  dv.setUint32(28, sampleRate * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  tag(36, "data");
  dv.setUint32(40, pcm.length, true);
  out.set(pcm, 44);
  return out;
}

export class PiperTtsProvider implements TtsProvider {
  readonly name = "piper" as const;
  private readonly spawn: SpawnLike;
  private readonly sampleRate: (modelPath: string) => number;
  private readonly timeoutMs: number;
  constructor(
    private readonly cfg: { bin: string; model: string },
    opts: PiperOptions = {},
  ) {
    this.spawn = opts.spawn ?? ((bin, args) => nodeSpawn(bin, args, { stdio: ["pipe", "pipe", "ignore"] }) as unknown as ChildLike);
    this.sampleRate = opts.sampleRate ?? sampleRateFromConfig;
    this.timeoutMs = opts.timeoutMs ?? TTS_TIMEOUT_MS;
  }

  /** `voiceId` names the registry entry; the model file comes from PIPER_VOICE_MODEL. */
  synthesize(text: string, _voiceId: string, signal: AbortSignal): Promise<TtsResult> {
    return new Promise<TtsResult>((resolve) => {
      if (signal.aborted) return resolve({ ok: false, code: "tts-timeout", detail: "aborted" });
      let settled = false;
      const chunks: Uint8Array[] = [];
      let child: ChildLike;
      const finish = (r: TtsResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        resolve(r);
      };
      const stop = (detail: string) => {
        try {
          child?.kill();
        } catch {
          // already gone
        }
        finish({ ok: false, code: "tts-timeout", detail });
      };
      const onAbort = () => stop("aborted");
      const timer = setTimeout(() => stop(`no audio within ${this.timeoutMs} ms`), this.timeoutMs);
      signal.addEventListener("abort", onAbort, { once: true });
      try {
        child = this.spawn(this.cfg.bin, ["--model", this.cfg.model, "--output_raw"]);
      } catch {
        return finish({ ok: false, code: "tts-error", detail: "could not start piper" });
      }
      child.on("error", () => finish({ ok: false, code: "tts-error", detail: "piper process error" }));
      child.stdout?.on("data", (c) => chunks.push(c));
      child.on("close", (code) => {
        if (code !== 0) return finish({ ok: false, code: "tts-error", detail: `piper exited with ${code}` });
        const total = chunks.reduce((n, c) => n + c.length, 0);
        if (total === 0) return finish({ ok: false, code: "tts-error", detail: "piper produced no audio" });
        const pcm = new Uint8Array(total);
        let at = 0;
        for (const c of chunks) {
          pcm.set(c, at);
          at += c.length;
        }
        finish({ ok: true, kind: "audio", bytes: wrapPcm16Mono(pcm, this.sampleRate(this.cfg.model)) });
      });
      child.stdin?.write(text);
      child.stdin?.end();
    });
  }
}
