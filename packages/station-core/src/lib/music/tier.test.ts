// station-template task 13.2 (Req 10.5, 10.8, 18.3): which tier a config gets, what its scripts render, the one plain
// line that says so, and the provider the factory builds from the config.
import { describe, expect, it } from "vitest";
import type { MusicConfig } from "../config/schema";
import { createMusicProvider } from "../providers/music/factory";
import type { HttpLike } from "../providers/music/comfyui";
import { selectMusicTier, type MusicTierPlan } from "./tier";

const CASES: [string, unknown, string | undefined, MusicTierPlan["tier"], MusicTierPlan["generation"], string][] = [
  ["an omitted tier", undefined, "comfyui", "bundled", "none", "Music tier: bundled."],
  ["an explicit bundled tier", "bundled", undefined, "bundled", "none", "Music tier: bundled."],
  ["the generated tier", "generated", undefined, "generated", "comfyui", "Music tier: generated, on a local ComfyUI."],
  ["the generated tier on ComfyUI by name", "generated", " ComfyUI ", "generated", "comfyui", "Music tier: generated, on a local ComfyUI."],
  ["MUSIC_PROVIDER=mock", "generated", "mock", "generated", "mock", "Music tier: generated, on the mock"],
  ["an invalid MUSIC_PROVIDER", "generated", "jukebox", "generated", "comfyui", 'Warning: MUSIC_PROVIDER="jukebox" is not comfyui or mock'],
  ["a tier that skipped the validator", "vinyl", "comfyui", "bundled", "none", 'Warning: music.tier "vinyl" is not bundled or generated'],
];

describe("selectMusicTier", () => {
  it.each(CASES)("%s", (_name, tier, provider, expectedTier, generation, reason) => {
    const plan = selectMusicTier({ tier } as Pick<MusicConfig, "tier">, { MUSIC_PROVIDER: provider });
    expect(plan).toMatchObject({ tier: expectedTier, runtime: "bundled+procedural", generation });
    expect(plan.reasons).toEqual([expect.stringContaining(reason)]);
  });
});

it("never prints a secret that was pasted into MUSIC_PROVIDER", () => {
  const plan = selectMusicTier({ tier: "generated" }, { MUSIC_PROVIDER: "AbCdEf123456", GROQ_API_KEY: "AbCdEf123456" });
  expect(plan.reasons).toEqual([expect.stringContaining("MUSIC_PROVIDER=<redacted>")]);
});

describe("createMusicProvider with the station's music config", () => {
  /** The provider for a config, the URL its first request goes to, and what the factory logged. */
  async function build(music: Pick<MusicConfig, "tier" | "comfyui">, env: Record<string, string> = {}) {
    const logs: string[] = [];
    const urls: string[] = [];
    const http: HttpLike = async (url) => {
      urls.push(url);
      throw new Error("no server in tests");
    };
    const provider = createMusicProvider(env, (line) => logs.push(line), { http }, music);
    if ("ready" in provider) await (provider as unknown as { ready(): Promise<unknown> }).ready();
    return { name: provider.name, origin: urls[0] && new URL(urls[0]).origin, logs };
  }

  it.each([
    ["COMFYUI_HOST first", { url: "http://127.0.0.1:9001" }, { COMFYUI_HOST: "http://127.0.0.1:9002" }, "http://127.0.0.1:9002"],
    ["then music.comfyui.url", { url: "http://127.0.0.1:9001" }, { COMFYUI_HOST: " " }, "http://127.0.0.1:9001"],
    ["then the default", undefined, {}, "http://127.0.0.1:8188"],
  ] as const)("takes the ComfyUI address from %s", async (_name, comfyui, env, origin) => {
    expect(await build({ tier: "generated", comfyui }, env as Record<string, string>)).toMatchObject({ name: "comfyui", origin });
  });

  it.each([
    ["COMFYUI_HOST", { url: "http://127.0.0.1:8188" }, { COMFYUI_HOST: "http://192.168.1.4:8188" }],
    ["music.comfyui.url", { url: "http://music.example:8188" }, {}],
  ] as const)("falls back to the mock with one warning when %s is not on this machine", async (setting, comfyui, env) => {
    const r = await build({ tier: "generated", comfyui }, env as Record<string, string>);
    expect(r).toMatchObject({ name: "mock", origin: undefined });
    expect(r.logs).toEqual([expect.stringMatching(new RegExp(`^Warning: .*${setting} must point at this machine`))]);
  });

  it("uses the mock for MUSIC_PROVIDER=mock and whenever the tier renders nothing", async () => {
    expect((await build({ tier: "generated" }, { MUSIC_PROVIDER: "mock" })).name).toBe("mock");
    expect((await build({}, { MUSIC_PROVIDER: "comfyui" })).name).toBe("mock");
  });
});
