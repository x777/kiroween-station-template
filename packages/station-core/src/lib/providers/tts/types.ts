// TtsProvider interface (Req 6.3). Interface only: no fetch, no Node or browser imports.

export type TtsProviderName = "cloudflare" | "piper" | "kokoro" | "mock";

export type TtsFailureCode = "tts-timeout" | "tts-error";

export type TtsResult =
  | { ok: true; kind: "audio"; bytes: Uint8Array }
  | { ok: true; kind: "text-only"; estimatedMs: number }
  | { ok: false; code: TtsFailureCode; detail?: string };

export interface TtsProvider {
  readonly name: TtsProviderName;
  /** Returns bytes only; never writes files (Req 8.2). */
  synthesize(text: string, voiceId: string, signal: AbortSignal): Promise<TtsResult>;
}
