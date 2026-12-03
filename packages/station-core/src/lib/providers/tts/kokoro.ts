// Local Kokoro TTS (Req 6.1, 8.1). Node-only: spawns KOKORO_PYTHON with scripts/kokoro-tts.py, the model, the voice
// pack and the persona's voice id, writes the text to its stdin and takes MP3 (or WAV) bytes from its stdout. Never
// imported by app code. Writes no files; the child is killed on abort or timeout.
import { spawn as nodeSpawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { TTS_TIMEOUT_MS } from "../../dj/constants";
import type { ChildLike, SpawnLike } from "./piper";
import type { TtsProvider, TtsResult } from "./types";

/** The helper script beside the core's other scripts. */
export const KOKORO_SCRIPT = fileURLToPath(new URL("../../../../scripts/kokoro-tts.py", import.meta.url));

export interface KokoroOptions {
  spawn?: SpawnLike;
  timeoutMs?: number;
  script?: string;
}

export class KokoroTtsProvider implements TtsProvider {
  readonly name = "kokoro" as const;
  private readonly spawn: SpawnLike;
  private readonly timeoutMs: number;
  private readonly script: string;
  constructor(
    private readonly cfg: { python: string; model: string; voices: string },
    opts: KokoroOptions = {},
  ) {
    this.spawn = opts.spawn ?? ((bin, args) => nodeSpawn(bin, args, { stdio: ["pipe", "pipe", "ignore"] }) as unknown as ChildLike);
    this.timeoutMs = opts.timeoutMs ?? TTS_TIMEOUT_MS;
    this.script = opts.script ?? KOKORO_SCRIPT;
  }

  /** `voiceId` is a Kokoro voice, optionally with a speed: `am_michael` or `am_michael@0.92`. */
  synthesize(text: string, voiceId: string, signal: AbortSignal): Promise<TtsResult> {
    return new Promise<TtsResult>((resolve) => {
      if (signal.aborted) return resolve({ ok: false, code: "tts-timeout", detail: "aborted" });
      let settled = false;
      const chunks: Uint8Array[] = [];
      let child: ChildLike | undefined;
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
        child = this.spawn(this.cfg.python, [this.script, this.cfg.model, this.cfg.voices, voiceId]);
      } catch {
        return finish({ ok: false, code: "tts-error", detail: "could not start kokoro" });
      }
      child.on("error", () => finish({ ok: false, code: "tts-error", detail: "kokoro process error" }));
      child.stdout?.on("data", (c) => chunks.push(c));
      child.on("close", (code) => {
        if (code !== 0) return finish({ ok: false, code: "tts-error", detail: `kokoro exited with ${code}` });
        const total = chunks.reduce((n, c) => n + c.length, 0);
        if (total === 0) return finish({ ok: false, code: "tts-error", detail: "kokoro produced no audio" });
        const bytes = new Uint8Array(total);
        let at = 0;
        for (const c of chunks) {
          bytes.set(c, at);
          at += c.length;
        }
        finish({ ok: true, kind: "audio", bytes });
      });
      child.stdin?.write(text);
      child.stdin?.end();
    });
  }
}
