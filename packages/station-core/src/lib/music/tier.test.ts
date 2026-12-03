// station-template task 13.2 (Req 10.5, 10.8, 18.3): which tier a config gets, what its scripts render, and the one plain
// line that says so.
import { describe, expect, it } from "vitest";
import type { MusicConfig } from "../config/schema";
import { selectMusicTier, type MusicTierPlan } from "./tier";

const CASES: [string, unknown, string | undefined, MusicTierPlan["tier"], MusicTierPlan["generation"], string][] = [
  ["an omitted tier", undefined, "comfyui", "bundled", "none", "Music tier: bundled."],
  ["an explicit bundled tier", "bundled", undefined, "bundled", "none", "Music tier: bundled."],
  ["the generated tier", "generated", undefined, "generated", "comfyui", "Music tier: generated, on a local ComfyUI."],
  ["the generated tier on ComfyUI by name", "generated", " ComfyUI ", "generated", "comfyui", "Music tier: generated, on a local ComfyUI."],
  ["MUSIC_PROVIDER=mock", "generated", "mock", "generated", "mock", "Music tier: generated, on the mock"],
  ["an invalid MUSIC_PROVIDER", "generated", "jukebox", "generated", "comfyui", "Warning: MUSIC_PROVIDER is not comfyui or mock"],
  ["a tier that skipped the validator", "vinyl", "comfyui", "bundled", "none", 'Warning: music.tier "vinyl" is not bundled or generated'],
];

describe("selectMusicTier", () => {
  it.each(CASES)("%s", (_name, tier, provider, expectedTier, generation, reason) => {
    const plan = selectMusicTier({ tier } as Pick<MusicConfig, "tier">, { MUSIC_PROVIDER: provider });
    expect(plan).toMatchObject({ tier: expectedTier, runtime: "bundled+procedural", generation });
    expect(plan.reasons).toEqual([expect.stringContaining(reason)]);
  });
});
