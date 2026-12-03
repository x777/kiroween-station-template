// station-template task 9.9 (Req 2.1): every ComfyUI job carries the core's own client id and output folder,
// "station-core", whatever the station, so the provider names no station.
import { describe, expect, it } from "vitest";
import { COMFY_CLIENT_ID, ComfyUiMusicProvider, type HttpLike } from "./comfyui";

describe("ComfyUI client id and output prefix", () => {
  it("are station-core for every job", async () => {
    const bodies: { prompt: Record<string, { inputs: Record<string, unknown> }>; client_id: string }[] = [];
    const http: HttpLike = async (url, init) => {
      if (url.endsWith("/prompt")) bodies.push(JSON.parse(init.body!));
      return { ok: false, status: 500, json: async () => ({}), arrayBuffer: async () => new ArrayBuffer(0) };
    };
    const p = new ComfyUiMusicProvider({ host: "http://127.0.0.1:8188" }, { http, sleep: async () => {} });
    await p.generate({ caption: "c", lyrics: "[Intro]", durationSec: 30, seed: 42 }, new AbortController().signal);
    expect(COMFY_CLIENT_ID).toBe("station-core");
    expect(bodies).toHaveLength(1);
    expect(bodies[0]!.client_id).toBe("station-core");
    expect(bodies[0]!.prompt.out!.inputs.filename_prefix).toBe("station-core/42");
  });
});
