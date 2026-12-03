// Thin browser adapters for the Station_Session and Request_Slip. The only module that touches
// HTMLAudioElement, AudioContext, speechSynthesis, localStorage and crypto.getRandomValues.
// Program audio plays only manifest assets; static and the priming blip are generated here (Req 15.2).
import { encodeListenerToken, isStoredTokenValid } from "../../lib/radio/request-slip";
import type { FetchJson, StoragePort } from "./request-slip-controller";
import type { AudioPort, StaticPort } from "./station-session";
import type { SynthLike } from "./speech-fallback-player";
import { STORAGE_KEYS } from "./request-slip-controller";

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

/** Generated band-passed white noise; silently skipped without Web Audio. */
export function createStaticPort(): StaticPort {
  let ctx: AudioContext | undefined;
  let gain: GainNode | undefined;
  let source: AudioBufferSourceNode | undefined;

  const ensure = (): AudioContext | undefined => {
    if (ctx) return ctx;
    const w = window as unknown as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
    const Ctor = w.AudioContext ?? w.webkitAudioContext;
    if (!Ctor) return undefined;
    try {
      ctx = new Ctor();
      const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 1800;
      filter.Q.value = 0.7;
      gain = ctx.createGain();
      gain.gain.value = 0;
      source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(filter).connect(gain).connect(ctx.destination);
      source.start();
      return ctx;
    } catch {
      ctx = undefined;
      return undefined;
    }
  };

  const ramp = (to: number) => {
    const c = ensure();
    if (!c || !gain) return;
    const now = c.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(to, now + 0.04);
  };

  return {
    resumeInGesture() {
      const c = ensure();
      void c?.resume().catch(() => {});
    },
    start: () => ramp(0.08),
    stop: () => ramp(0),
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

/** Stored Listener_Token, or a new 128-bit one from the browser CSPRNG (Req 11.4). Kept in memory if storage fails. */
export function createListenerToken(storage: StoragePort): () => string {
  let token: string | undefined;
  return () => {
    if (token) return token;
    const stored = storage.get(STORAGE_KEYS.listenerToken);
    if (isStoredTokenValid(stored)) return (token = stored);
    token = encodeListenerToken(window.crypto.getRandomValues(new Uint8Array(16)));
    storage.set(STORAGE_KEYS.listenerToken, token);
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
