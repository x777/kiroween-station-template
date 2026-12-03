// Thin browser adapters for the Station_Session and Request_Slip. The only module that touches
// HTMLAudioElement, AudioContext, speechSynthesis, localStorage and crypto.getRandomValues.
// Program audio plays only manifest assets: files, and `procedural:` recipes rendered here. Static, crackle and the priming
// blip are generated here too (Req 15.2).
import { isProceduralKey } from "../../lib/procedural/build-recipe";
import type { ProceduralEvent, ProceduralRecipe } from "../../lib/procedural/types";
import { encodeListenerToken, isStoredTokenValid } from "../../lib/radio/request-slip";
import { createRng } from "../../lib/scheduler/prng";
import type { FetchJson, StoragePort } from "./request-slip-controller";
import type { AudioPort, StaticPort } from "./station-session";
import type { SynthLike } from "./speech-fallback-player";

const HAVE_FUTURE_DATA = 3;

/** 100 ms of silent 8 kHz mono 8-bit PCM WAV, built in memory (no media file). */
function silentWavUrl(): string | undefined {
  try {
    const samples = 800;
    const buf = new ArrayBuffer(44 + samples);
    const v = new DataView(buf);
    const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    str(0, "RIFF");
    v.setUint32(4, 36 + samples, true);
    str(8, "WAVE");
    str(12, "fmt ");
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); // PCM
    v.setUint16(22, 1, true); // mono
    v.setUint32(24, 8000, true);
    v.setUint32(28, 8000, true);
    v.setUint16(32, 1, true);
    v.setUint16(34, 8, true);
    str(36, "data");
    v.setUint32(40, samples, true);
    for (let i = 0; i < samples; i++) v.setUint8(44 + i, 128);
    return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
  } catch {
    return undefined;
  }
}

export function createAudioPort(el: HTMLAudioElement): AudioPort {
  let errorCb: ((src: string) => void) | undefined;
  let currentSrc: string | undefined;
  let silent: string | undefined;
  let pendingSeek: (() => void) | undefined;

  const report = (src: string | undefined) => {
    if (src && errorCb) errorCb(src);
  };

  el.addEventListener("error", () => report(currentSrc));

  const seekWhenReady = (offsetMs: number) => {
    if (pendingSeek) el.removeEventListener("loadedmetadata", pendingSeek);
    const apply = () => {
      pendingSeek = undefined;
      const d = Number.isFinite(el.duration) ? el.duration : Infinity;
      try {
        el.currentTime = Math.max(0, Math.min(offsetMs / 1000, Math.max(0, d - 0.05)));
      } catch {
        // seek before metadata: retried on loadedmetadata
      }
    };
    if (el.readyState >= 1) apply();
    else {
      pendingSeek = apply;
      el.addEventListener("loadedmetadata", apply, { once: true });
    }
  };

  const play = (src: string | undefined) =>
    el.play().catch((e: unknown) => {
      if ((e as { name?: string })?.name === "NotAllowedError") throw { blocked: true };
      if ((e as { name?: string })?.name !== "AbortError") report(src);
    });

  return {
    prime(src, offsetMs = 0) {
      // Synchronous play() inside the gesture (iOS Safari needs this).
      if (src) {
        currentSrc = src;
        el.src = src;
        seekWhenReady(offsetMs);
      } else {
        silent ??= silentWavUrl();
        currentSrc = undefined;
        if (silent) el.src = silent;
      }
      return play(src);
    },
    load(src, offsetMs) {
      currentSrc = src;
      el.src = src;
      seekWhenReady(offsetMs);
      void play(src).catch(() => {});
    },
    seek(offsetMs) {
      seekWhenReady(offsetMs);
    },
    stop() {
      el.pause();
      currentSrc = undefined;
    },
    positionMs: () => (currentSrc && Number.isFinite(el.currentTime) ? el.currentTime * 1000 : undefined),
    isAudible: () => !!currentSrc && !el.paused && !el.ended && el.readyState >= HAVE_FUTURE_DATA,
    onError(cb) {
      errorCb = cb;
    },
  };
}

type AudioContextCtor = new () => AudioContext;
/** The radio's AudioContext, or undefined without Web Audio. */
export type AudioContextOf = () => AudioContext | undefined;

/**
 * One AudioContext for the whole radio, made on first use: the static port resumes it in the tune-in gesture, and the
 * procedural and crackle ports play through the same one.
 */
export function createAudioContextSource(): { get: AudioContextOf; close(): void } {
  let ctx: AudioContext | undefined;
  return {
    get() {
      if (ctx) return ctx;
      const w = window as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
      const Ctor = w.AudioContext ?? w.webkitAudioContext;
      if (!Ctor) return undefined;
      try {
        return (ctx = new Ctor());
      } catch {
        return undefined;
      }
    },
    close() {
      void ctx?.close().catch(() => {});
      ctx = undefined;
    },
  };
}

/** A looping noise bed that fades in and out; silently skipped without Web Audio. */
function createLoopPort(contextOf: AudioContextOf, level: number, seconds: number, fill: (data: Float32Array, sampleRate: number) => void, band: { hz: number; q: number }): StaticPort {
  let gain: GainNode | undefined;

  const ensure = (): AudioContext | undefined => {
    const ctx = contextOf();
    if (!ctx || gain) return ctx;
    try {
      const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
      fill(buffer.getChannelData(0), ctx.sampleRate);
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = band.hz;
      filter.Q.value = band.q;
      const out = ctx.createGain();
      out.gain.value = 0;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(filter).connect(out).connect(ctx.destination);
      source.start();
      gain = out;
      return ctx;
    } catch {
      return undefined;
    }
  };

  const ramp = (to: number) => {
    const ctx = ensure();
    if (!ctx || !gain) return;
    const now = ctx.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(to, now + 0.04);
  };

  return {
    resumeInGesture() {
      void ensure()?.resume().catch(() => {});
    },
    start: () => ramp(level),
    stop: () => ramp(0),
  };
}

/** Generated band-passed white noise between stations. */
export function createStaticPort(contextOf: AudioContextOf): StaticPort {
  const whiteNoise = (data: Float32Array) => {
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  };
  return createLoopPort(contextOf, 0.08, 2, whiteNoise, { hz: 1800, q: 0.7 });
}

/** The soft crackle of an old set (skin.effects.crackle): short seeded clicks under the programme. */
export function createCracklePort(contextOf: AudioContextOf): StaticPort {
  const clicks = (data: Float32Array, sampleRate: number) => {
    const rng = createRng("crackle", "bed");
    const clickLength = Math.round(sampleRate * 0.002);
    for (let n = 0; n < 60; n++) {
      const at = rng.pickIndex(data.length - clickLength);
      const level = 0.2 + 0.8 * rng.nextFloat() ** 3;
      for (let i = 0; i < clickLength; i++) data[at + i] = level * (rng.nextFloat() * 2 - 1) * (1 - i / clickLength);
    }
  };
  return createLoopPort(contextOf, 0.05, 6, clicks, { hz: 2600, q: 0.5 });
}

/** How far ahead notes are scheduled, and how often the window is refilled. */
const LOOK_AHEAD_MS = 2000;
const REFILL_MS = 500;
const FADE_IN_S = 0.03;

/** An AudioPort that renders `procedural:` keys; it needs no priming of its own. */
export type ProceduralPort = Omit<AudioPort, "prime">;

/**
 * Plays a recipe through oscillators on the AudioContext clock, from any offset, as a file would play: ended notes are
 * skipped, a sounding note starts at once with a short fade-in, and later notes wait for their time. A key without a
 * recipe, a browser without Web Audio and a failed render are reported through onError, so the radio falls back.
 */
export function createProceduralPort(
  contextOf: AudioContextOf,
  recipeFor: (key: string) => ProceduralRecipe | undefined,
  every: (ms: number, fn: () => void) => () => void = (ms, fn) => {
    const id = setInterval(fn, ms);
    return () => clearInterval(id);
  },
): ProceduralPort {
  let errorCb: ((key: string) => void) | undefined;
  let playing: { recipe: ProceduralRecipe; ctx: AudioContext; bus: GainNode; input: AudioNode; t0: number; next: number; stopRefill: () => void } | undefined;

  const positionMs = () => (playing ? (playing.ctx.currentTime - playing.t0) * 1000 : undefined);

  const stop = () => {
    const p = playing;
    playing = undefined;
    if (!p) return;
    p.stopRefill();
    const now = p.ctx.currentTime;
    p.bus.gain.setTargetAtTime(0, now, 0.01);
    setTimeout(() => p.bus.disconnect(), 100);
  };

  /** Asynchronously: load() runs inside the session's tick, which must finish before it hears of the failure. */
  const fail = (key: string) => {
    stop();
    void Promise.resolve().then(() => errorCb?.(key));
  };

  const schedule = (p: NonNullable<typeof playing>, e: ProceduralEvent) => {
    const { ctx, t0 } = p;
    const now = ctx.currentTime;
    const start = t0 + e.startMs / 1000;
    const end = start + e.durationMs / 1000;
    const gone = end + e.gain.releaseMs / 1000;
    if (gone <= now) return;
    const osc = ctx.createOscillator();
    osc.type = e.waveform;
    osc.frequency.value = e.frequencyHz;
    if (e.detuneCents !== undefined) osc.detune.value = e.detuneCents;
    const g = ctx.createGain();
    const { peak, attackMs, decayMs, sustain } = e.gain;
    const from = Math.max(start, now);
    g.gain.setValueAtTime(0, from);
    if (start >= now) {
      g.gain.linearRampToValueAtTime(peak, from + attackMs / 1000);
      if (decayMs > 0) g.gain.setTargetAtTime(peak * sustain, from + attackMs / 1000, decayMs / 3000);
    } else {
      // Joined mid-note: fade in to where the decay has come to.
      const held = decayMs > 0 ? sustain + (1 - sustain) * Math.exp((-3 * (now - start) * 1000) / decayMs) : 1;
      g.gain.linearRampToValueAtTime(peak * held, from + FADE_IN_S);
    }
    g.gain.setTargetAtTime(0, Math.max(end, from), Math.max(0.005, e.gain.releaseMs / 4000));
    osc.connect(g).connect(p.input);
    osc.start(from);
    osc.stop(gone);
  };

  const refill = () => {
    const p = playing;
    if (!p) return;
    const until = positionMs()! + LOOK_AHEAD_MS;
    try {
      while (p.next < p.recipe.events.length && p.recipe.events[p.next]!.startMs < until) schedule(p, p.recipe.events[p.next++]!);
    } catch {
      fail(p.recipe.key);
    }
  };

  const load = (key: string, offsetMs: number) => {
    stop();
    const ctx = contextOf();
    const recipe = recipeFor(key);
    if (!ctx || !recipe) return fail(key);
    try {
      const bus = ctx.createGain();
      bus.gain.value = recipe.master.gain;
      bus.connect(ctx.destination);
      let input: AudioNode = bus;
      if (recipe.master.lowpassHz !== undefined) {
        const filter = ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = recipe.master.lowpassHz;
        filter.connect(bus);
        input = filter;
      }
      playing = { recipe, ctx, bus, input, t0: ctx.currentTime - offsetMs / 1000, next: 0, stopRefill: every(REFILL_MS, refill) };
    } catch {
      return fail(key);
    }
    refill();
  };

  return {
    load,
    seek(offsetMs) {
      if (playing) load(playing.recipe.key, offsetMs);
    },
    stop,
    positionMs,
    isAudible() {
      const at = positionMs();
      return playing !== undefined && playing.ctx.state === "running" && at !== undefined && at >= 0 && at < playing.recipe.totalMs;
    },
    onError(cb) {
      errorCb = cb;
    },
  };
}

/** One AudioPort over both kinds of asset: `procedural:` keys go to the renderer, every other source to the files. */
export function createRoutingAudioPort(files: AudioPort, procedural: ProceduralPort): AudioPort {
  let active: ProceduralPort = files;
  const route = (src: string | undefined): boolean => {
    const next: ProceduralPort = isProceduralKey(src) ? procedural : files;
    if (next !== active) active.stop();
    active = next;
    return next === procedural;
  };
  return {
    prime(src, offsetMs = 0) {
      if (!route(src)) return files.prime(src, offsetMs);
      // The element still needs its play() inside the gesture, for the files that follow.
      const primed = files.prime(undefined);
      procedural.load(src!, offsetMs);
      return primed;
    },
    load(src, offsetMs) {
      route(src);
      active.load(src, offsetMs);
    },
    seek: (offsetMs) => active.seek(offsetMs),
    stop() {
      files.stop();
      procedural.stop();
    },
    positionMs: () => active.positionMs(),
    isAudible: () => active.isAudible(),
    onError(cb) {
      files.onError(cb);
      procedural.onError(cb);
    },
  };
}

/** localStorage with try/catch; undefined when storage is unavailable (Req 9.9). */
export function createStorage(): StoragePort {
  const ls = (): Storage | undefined => {
    try {
      return window.localStorage;
    } catch {
      return undefined;
    }
  };
  return {
    get(key) {
      try {
        return ls()?.getItem(key) ?? undefined;
      } catch {
        return undefined;
      }
    },
    set(key, value) {
      try {
        ls()?.setItem(key, value);
      } catch {
        // full or blocked
      }
    },
    remove(key) {
      try {
        ls()?.removeItem(key);
      } catch {
        // blocked
      }
    },
  };
}

/**
 * Stored Listener_Token, or a new 128-bit one from the browser CSPRNG (Req 11.4). Kept in memory if storage fails.
 * `key` is the station's listener-token key (storageKeysFor its identity.name).
 */
export function createListenerToken(storage: StoragePort, key: string): () => string {
  let token: string | undefined;
  return () => {
    if (token) return token;
    const stored = storage.get(key);
    if (isStoredTokenValid(stored)) return (token = stored);
    token = encodeListenerToken(window.crypto.getRandomValues(new Uint8Array(16)));
    storage.set(key, token);
    return token;
  };
}

export function speechSynth(): (SynthLike & { speaking: boolean }) | undefined {
  try {
    return typeof window !== "undefined" && "speechSynthesis" in window ? (window.speechSynthesis as unknown as SynthLike & { speaking: boolean }) : undefined;
  } catch {
    return undefined;
  }
}

/** Same-origin JSON fetch; rejects only on network failure. */
export const browserFetchJson: FetchJson = async (url, init) => {
  const res = await fetch(url, { cache: "no-store", ...(init ?? {}) });
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    body = undefined;
  }
  return { status: res.status, body };
};
