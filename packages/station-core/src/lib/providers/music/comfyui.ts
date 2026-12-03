// ComfyUI MusicProvider (generated-music Req 2.1 to 2.5): renders MiniMax-Music3 instrumentals on a
// ComfyUI server on this machine through its HTTP API (POST /prompt, GET /history, GET /view).
// Constructed only by createMusicProvider, which has already checked that the host is loopback.
import type { MusicProvider, MusicRequest, MusicResult } from "./types";

export type HttpLike = (
  url: string,
  init: { method: "GET" | "POST"; headers?: Record<string, string>; body?: string; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown>; arrayBuffer(): Promise<ArrayBuffer> }>;

export const COMFYUI_DEFAULT_URL = "http://127.0.0.1:8188";

/**
 * The client id of every job and the output folder of every render: the core's own name, the same for every station
 * (station-template task 9.9). Neither is part of the scripts' render-cache key.
 */
export const COMFY_CLIENT_ID = "station-core";

/** File names of the ComfyUI repackage of MiniMax-Music3 (Comfy-Org/MiniMax-Music-3). */
export const MINIMAX_FILES = {
  unet: "minimax_music3_dit_fp16.safetensors",
  clip: "minimax_music3_text_encoder_pruned_int8_convrot.safetensors",
  vae: "minimax_music3_dav.safetensors",
} as const;

export interface ComfyUiConfig {
  host: string;
  steps?: number;
  cfg?: number;
  pollMs?: number;
  /** Wall-clock budget per second of requested audio; an RTX 4060 needs about 15 s per second. */
  msPerAudioSecond?: number;
  minTimeoutMs?: number;
}

export interface ComfyUiDeps {
  http?: HttpLike;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const LOOPBACK_V4 = /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;

export type LocalUrl = { ok: true; url: string } | { ok: false; reason: string };

/** Base URL of a server on this machine only: localhost, 127.x.x.x or ::1 (Req 2.5). `setting` names the value in a reason. */
export function parseLocalUrl(raw: string | undefined, fallback = COMFYUI_DEFAULT_URL, setting = "COMFYUI_HOST"): LocalUrl {
  const text = (raw ?? "").trim() || fallback;
  let u: URL;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`);
  } catch {
    return { ok: false, reason: `${setting} is not a valid URL` };
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return { ok: false, reason: `${setting} must use http or https` };
  const host = u.hostname.toLowerCase();
  const loopback = host === "localhost" || host === "[::1]" || (LOOPBACK_V4.test(host) && host.split(".").every((p) => Number(p) <= 255));
  if (!loopback) return { ok: false, reason: `${setting} must point at this machine (localhost, 127.x.x.x or ::1)` };
  if (u.username || u.password) return { ok: false, reason: `${setting} must not contain credentials` };
  const port = u.port || (new URL(fallback).port ?? "");
  return { ok: true, url: `${u.protocol}//${host}${port ? `:${port}` : ""}` };
}

/** Where ComfyUI answers: COMFYUI_HOST, else the station's music.comfyui.url, else the default (station-template Req 10.3). */
export function comfyUiUrl(env: Readonly<Record<string, string | undefined>>, configUrl?: string): LocalUrl {
  return env.COMFYUI_HOST?.trim() ? parseLocalUrl(env.COMFYUI_HOST) : parseLocalUrl(configUrl, COMFYUI_DEFAULT_URL, "music.comfyui.url");
}

/** The MiniMax-Music3 text-to-music graph in ComfyUI API format (same nodes as the official template). */
export function minimaxGraph(req: MusicRequest, opts: { steps: number; cfg: number; prefix: string }): Record<string, unknown> {
  return {
    unet: { class_type: "UNETLoader", inputs: { unet_name: MINIMAX_FILES.unet, weight_dtype: "default" } },
    clip: { class_type: "CLIPLoader", inputs: { clip_name: MINIMAX_FILES.clip, type: "minimax", device: "default" } },
    vae: { class_type: "VAELoader", inputs: { vae_name: MINIMAX_FILES.vae } },
    enc: {
      class_type: "MiniMaxMusic3TextEncode",
      inputs: { clip: ["clip", 0], caption: req.caption, lyrics: req.lyrics, seed: req.seed, max_duration: req.durationSec, cfg_scale: opts.cfg, top_k: 50 },
    },
    neg: { class_type: "ConditioningZeroOut", inputs: { conditioning: ["enc", 0] } },
    latent: { class_type: "EmptyMiniMaxMusic3LatentAudio", inputs: { seconds: ["enc", 1], batch_size: 1 } },
    sampler: {
      class_type: "KSampler",
      inputs: {
        model: ["unet", 0],
        positive: ["enc", 0],
        negative: ["neg", 0],
        latent_image: ["latent", 0],
        seed: req.seed,
        steps: opts.steps,
        cfg: opts.cfg,
        sampler_name: "euler",
        scheduler: "simple",
        denoise: 1,
      },
    },
    decode: { class_type: "VAEDecodeAudioTiled", inputs: { samples: ["sampler", 0], vae: ["vae", 0], tile_size: 1536, overlap: 64 } },
    out: { class_type: "SaveAudioMP3", inputs: { audio: ["decode", 0], filename_prefix: opts.prefix, quality: "128k" } },
  };
}

function errorText(entry: Record<string, unknown>): string {
  const status = isObj(entry.status) ? entry.status : {};
  const msgs = Array.isArray(status.messages) ? status.messages : [];
  for (const m of msgs) {
    if (Array.isArray(m) && m[0] === "execution_error" && isObj(m[1]) && typeof m[1].exception_message === "string") {
      return m[1].exception_message.split("\n")[0]!.slice(0, 200);
    }
  }
  return "ComfyUI reported an error";
}

export class ComfyUiMusicProvider implements MusicProvider {
  readonly name = "comfyui" as const;
  readonly model = "minimax-music3";
  private readonly http: HttpLike;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;

  constructor(
    private readonly cfg: ComfyUiConfig,
    deps: ComfyUiDeps = {},
  ) {
    this.http = deps.http ?? ((url, init) => globalThis.fetch(url, init));
    this.sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.now = deps.now ?? (() => Date.now());
  }

  private async getJson(path: string, signal?: AbortSignal): Promise<unknown> {
    const res = await this.http(`${this.cfg.host}${path}`, { method: "GET", ...(signal ? { signal } : {}) });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${path.split("?")[0]}`);
    return res.json();
  }

  /** Server up and the MiniMax-Music3 nodes and files present (Req 2.5). */
  async ready(signal?: AbortSignal): Promise<{ ok: true } | { ok: false; reason: string }> {
    try {
      const enc = await this.getJson("/object_info/MiniMaxMusic3TextEncode", signal);
      if (!isObj(enc) || !isObj(enc.MiniMaxMusic3TextEncode)) return { ok: false, reason: "this ComfyUI has no MiniMax Music3 nodes; update ComfyUI" };
      for (const [node, field, file] of [
        ["UNETLoader", "unet_name", MINIMAX_FILES.unet],
        ["CLIPLoader", "clip_name", MINIMAX_FILES.clip],
        ["VAELoader", "vae_name", MINIMAX_FILES.vae],
      ] as const) {
        const info = await this.getJson(`/object_info/${node}`, signal);
        const options = isObj(info) && isObj(info[node]) && isObj(info[node].input) && isObj(info[node].input.required) ? info[node].input.required[field] : undefined;
        const list = Array.isArray(options) && Array.isArray(options[0]) ? (options[0] as unknown[]) : [];
        if (!list.includes(file)) return { ok: false, reason: `ComfyUI cannot see ${file}; check extra_model_paths.yaml` };
      }
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: `ComfyUI is not reachable at ${this.cfg.host} (${(e as Error).message})` };
    }
  }

  async generate(request: MusicRequest, signal: AbortSignal): Promise<MusicResult> {
    const timeoutMs = Math.max(this.cfg.minTimeoutMs ?? 20 * 60_000, Math.ceil(request.durationSec * (this.cfg.msPerAudioSecond ?? 30_000)));
    const deadline = this.now() + timeoutMs;
    const prefix = `${COMFY_CLIENT_ID}/${request.seed}`;
    let promptId: string;
    try {
      const res = await this.http(`${this.cfg.host}/prompt`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: minimaxGraph(request, { steps: this.cfg.steps ?? 30, cfg: this.cfg.cfg ?? 1.7, prefix }), client_id: COMFY_CLIENT_ID }),
        signal,
      });
      const body = await res.json().catch(() => undefined);
      if (!res.ok || !isObj(body) || typeof body.prompt_id !== "string") {
        const why = isObj(body) && isObj(body.error) && typeof body.error.message === "string" ? body.error.message : `HTTP ${res.status}`;
        return { ok: false, code: "music-error", detail: `ComfyUI refused the job: ${why}` };
      }
      promptId = body.prompt_id;
    } catch (e) {
      return { ok: false, code: signal.aborted ? "music-timeout" : "music-error", detail: `ComfyUI is not reachable (${(e as Error).message})` };
    }

    for (;;) {
      if (signal.aborted || this.now() > deadline) {
        await this.http(`${this.cfg.host}/interrupt`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).catch(() => undefined);
        return { ok: false, code: "music-timeout", detail: `no result within ${Math.round(timeoutMs / 60_000)} min` };
      }
      await this.sleep(this.cfg.pollMs ?? 5000);
      let entry: unknown;
      try {
        const history = await this.getJson(`/history/${encodeURIComponent(promptId)}`);
        entry = isObj(history) ? history[promptId] : undefined;
      } catch {
        continue; // a busy server may drop a poll; keep waiting until the deadline
      }
      if (!isObj(entry)) continue;
      const status = isObj(entry.status) ? entry.status : {};
      if (status.status_str === "error") return { ok: false, code: "music-error", detail: errorText(entry) };
      if (status.completed !== true) continue;
      const outputs = isObj(entry.outputs) ? entry.outputs : {};
      const saved = isObj(outputs.out) && Array.isArray(outputs.out.audio) ? outputs.out.audio[0] : undefined;
      if (!isObj(saved) || typeof saved.filename !== "string") return { ok: false, code: "music-error", detail: "ComfyUI finished without an audio file" };
      const q = new URLSearchParams({ filename: saved.filename, subfolder: typeof saved.subfolder === "string" ? saved.subfolder : "", type: typeof saved.type === "string" ? saved.type : "output" });
      try {
        const res = await this.http(`${this.cfg.host}/view?${q.toString()}`, { method: "GET" });
        if (!res.ok) return { ok: false, code: "music-error", detail: `HTTP ${res.status} downloading the audio` };
        return { ok: true, bytes: new Uint8Array(await res.arrayBuffer()) };
      } catch (e) {
        return { ok: false, code: "music-error", detail: `download failed (${(e as Error).message})` };
      }
    }
  }
}
