// MusicProvider interface (generated-music Req 2.1). Interface only: no fetch, no Node or browser imports.

export type MusicProviderName = "comfyui" | "mock";

export interface MusicRequest {
  /** Structured description of the instrumental (see src/lib/music/caption.ts). */
  caption: string;
  /** Section tags only, never words to sing. */
  lyrics: string;
  /** Longest length asked for; the model may end earlier. */
  durationSec: number;
  /** Unsigned 32-bit seed. */
  seed: number;
}

export type MusicFailureCode = "music-timeout" | "music-error";

export type MusicResult = { ok: true; bytes: Uint8Array } | { ok: false; code: MusicFailureCode; detail?: string };

export interface MusicProvider {
  readonly name: MusicProviderName;
  /** Model id recorded as `<name>:<model>` in the licence row's `generator`. */
  readonly model: string;
  /** Returns WAV or MP3 bytes only; never writes files. */
  generate(request: MusicRequest, signal: AbortSignal): Promise<MusicResult>;
}
