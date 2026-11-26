// Cloudflare Workers AI TTS (Req 6.1, 8.1). Returns raw bytes; the format is sniffed later
// because the model has been seen returning WAV as well as the documented MP3.
import { TTS_TIMEOUT_MS } from "../../dj/constants";
import { defaultFetch, postWithTimeout, type FetchLike } from "../http";
import type { TtsProvider, TtsResult } from "./types";

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object";

function fromBase64(b64: string): Uint8Array | undefined {
  try {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.length ? out : undefined;
  } catch {
    return undefined;
  }
}

export class CloudflareTtsProvider implements TtsProvider {
  readonly name = "cloudflare" as const;
  private readonly fetch: FetchLike;
  private readonly timeoutMs: number;
  constructor(
    private readonly cfg: { accountId: string; apiToken: string; model: string },
    opts: { fetch?: FetchLike; timeoutMs?: number } = {},
  ) {
    this.fetch = opts.fetch ?? defaultFetch();
    this.timeoutMs = opts.timeoutMs ?? TTS_TIMEOUT_MS;
  }

  /** `voiceId` is the model language code (for example "en"). */
  async synthesize(text: string, voiceId: string, signal: AbortSignal): Promise<TtsResult> {
    const out = await postWithTimeout<Uint8Array>({
      fetch: this.fetch,
      url: `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(this.cfg.accountId)}/ai/run/${this.cfg.model}`,
      headers: { Authorization: `Bearer ${this.cfg.apiToken}`, "Content-Type": "application/json" },
      body: { prompt: text, lang: voiceId || "en" },
      timeoutMs: this.timeoutMs,
      signal,
      read: async (res) => {
        const type = res.headers.get("content-type") ?? "";
        if (type.includes("application/json")) {
          const json = await res.json();
          const audio = isObj(json) && isObj(json.result) ? json.result.audio : isObj(json) ? json.audio : undefined;
          return typeof audio === "string" ? fromBase64(audio) : undefined;
        }
        const bytes = new Uint8Array(await res.arrayBuffer());
        return bytes.length ? bytes : undefined;
      },
    });
    if (out.ok) return { ok: true, kind: "audio", bytes: out.value };
    return { ok: false, code: out.kind === "timeout" ? "tts-timeout" : "tts-error", detail: out.detail };
  }
}
