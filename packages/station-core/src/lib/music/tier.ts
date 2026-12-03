// The music tier (station-template Req 10.1 to 10.3, 10.8). The tier decides only what the scripts produce: listeners
// always hear committed files plus recipes rendered in the browser. Pure.
import type { MusicConfig, MusicTier } from "../config/schema";
import { safeValue } from "../providers/llm/factory";

export interface MusicTierPlan {
  tier: MusicTier;
  /** What listeners hear, in every tier (Req 10.7). */
  runtime: "bundled+procedural";
  /** What generate:music renders. */
  generation: "none" | "comfyui" | "mock";
  /** One plain line per decision; warnings start with "Warning:". */
  reasons: string[];
}

/** Pick the tier from music.tier, and the provider of the generated tier from MUSIC_PROVIDER. */
export function selectMusicTier(config: Pick<MusicConfig, "tier">, env: Readonly<Record<string, string | undefined>>): MusicTierPlan {
  const plan = (tier: MusicTier, generation: MusicTierPlan["generation"], reason: string): MusicTierPlan => ({ tier, runtime: "bundled+procedural", generation, reasons: [reason] });
  const tier: unknown = config.tier;
  if (tier === undefined || tier === "bundled") return plan("bundled", "none", "Music tier: bundled. The station plays its committed tracks and browser-made beds; there is nothing to render.");
  if (tier !== "generated") return plan("bundled", "none", `Warning: music.tier ${JSON.stringify(tier)} is not bundled or generated; using bundled, so there is nothing to render.`);
  const provider = (env.MUSIC_PROVIDER ?? "").trim().toLowerCase();
  if (provider === "mock") return plan("generated", "mock", "Music tier: generated, on the mock (MUSIC_PROVIDER=mock).");
  if (provider === "" || provider === "comfyui") return plan("generated", "comfyui", "Music tier: generated, on a local ComfyUI.");
  return plan("generated", "comfyui", `Warning: MUSIC_PROVIDER=${safeValue(env.MUSIC_PROVIDER!, env)} is not comfyui or mock; using a local ComfyUI for the generated tier.`);
}
