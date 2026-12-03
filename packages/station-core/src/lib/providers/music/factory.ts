// Music_Factory (generated-music Req 2.5, 2.6): the only place that constructs a concrete MusicProvider.
// With a station's music config, its tier picks the provider and music.comfyui.url may set the address
// (station-template Req 10.1 to 10.3, 10.5); without one, MUSIC_PROVIDER and COMFYUI_HOST decide alone.
import type { MusicConfig } from "../../config/schema";
import { selectMusicTier } from "../../music/tier";
import { safeValue, type Env } from "../llm/factory";
import { ComfyUiMusicProvider, comfyUiUrl, type ComfyUiDeps } from "./comfyui";
import { MockMusicProvider } from "./mock";
import type { MusicProvider } from "./types";

export function createMusicProvider(
  env: Env,
  log: (msg: string) => void,
  deps: ComfyUiDeps = {},
  config?: Pick<MusicConfig, "tier" | "comfyui">,
): MusicProvider {
  const raw = env.MUSIC_PROVIDER;
  const name = config ? selectMusicTier(config, env).generation : (raw ?? "").trim().toLowerCase();
  if (config && name === "none") {
    log("Music: the bundled tier renders nothing; using the mock music.");
    return new MockMusicProvider();
  }
  if (name === "mock") {
    log("Music: using the mock (soft test chords).");
    return new MockMusicProvider();
  }
  if (name === "comfyui") {
    const host = comfyUiUrl(env, config?.comfyui?.url);
    if (!host.ok) {
      log(`Warning: ComfyUI music: ${host.reason}; using the mock music.`);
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
