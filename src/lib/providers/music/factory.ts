// Music_Factory (generated-music Req 2.5, 2.6): the only place that constructs a concrete MusicProvider.
import { safeValue, type Env } from "@station/core/lib/providers/llm/factory";
import { ComfyUiMusicProvider, parseLocalUrl, type ComfyUiDeps } from "./comfyui";
import { MockMusicProvider } from "./mock";
import type { MusicProvider } from "./types";

export function createMusicProvider(env: Env, log: (msg: string) => void, deps: ComfyUiDeps = {}): MusicProvider {
  const raw = env.MUSIC_PROVIDER;
  const name = (raw ?? "").trim().toLowerCase();
  if (name === "mock") {
    log("Music: using the mock (soft test chords, MUSIC_PROVIDER=mock).");
    return new MockMusicProvider();
  }
  if (name === "comfyui") {
    const host = parseLocalUrl(env.COMFYUI_HOST);
    if (!host.ok) {
      log(`Warning: MUSIC_PROVIDER=comfyui: ${host.reason}; using the mock music.`);
      return new MockMusicProvider();
    }
    log(`Music: using ComfyUI with MiniMax-Music3 at ${host.url}.`);
    return new ComfyUiMusicProvider({ host: host.url }, deps);
  }
  log(
    raw === undefined || raw.trim() === ""
      ? "Warning: MUSIC_PROVIDER is unset; using the mock music."
      : `Warning: MUSIC_PROVIDER=${safeValue(raw, env)} is not one of comfyui, mock; using the mock music.`,
  );
  return new MockMusicProvider();
}
