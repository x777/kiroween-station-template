"use client";
// Wires the browser ports to a Station_Session. No logic beyond wiring.
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createFetchServerTime } from "../../lib/clock/fetch-server-time";
import { createStationClock } from "../../lib/clock/station-clock";
import type { RadioContent } from "../../lib/radio/content";
import type { Tenths } from "../../lib/radio/dial";
import type { AirLog } from "../../lib/requests/types";
import {
  browserFetchJson,
  createAudioContextSource,
  createAudioPort,
  createCracklePort,
  createProceduralPort,
  createRoutingAudioPort,
  createStaticPort,
  speechSynth,
} from "./browser-ports";
import { createSpeechFallbackPlayer } from "./speech-fallback-player";
import { createStationSession, type SessionView, type StationSession } from "./station-session";

export interface StationActions {
  tuneIn(opts?: { keepDial?: boolean }): void;
  powerOff(): void;
  setDial(t: Tenths): void;
  jumpToLateNight(): void;
  resetDebugClock(): void;
  retune(): void;
  stationNow(): number;
}

const timer = (ms: number, fn: () => void) => {
  const id = setTimeout(fn, ms);
  return () => clearTimeout(id);
};

async function fetchAirLog(): Promise<AirLog> {
  const r = await browserFetchJson("/api/requests/air-log");
  if (r.status !== 200) throw new Error("air log unavailable");
  return r.body as AirLog;
}

/** `content` is the station's content; keep it stable, a new one starts a new session. */
export function useStationSession(audioRef: RefObject<HTMLAudioElement | null>, debugEnabled: boolean, content: RadioContent) {
  const [view, setView] = useState<SessionView | undefined>(undefined);
  const ref = useRef<StationSession | null>(null);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    const clock = createStationClock({
      now: () => Date.now(),
      fetchServerTime: createFetchServerTime((url, init) => fetch(url, init)),
    });
    const synth = speechSynth();
    const context = createAudioContextSource();
    const recipes = content.recipes ?? {};
    const procedural = createProceduralPort(context.get, (key) => (Object.hasOwn(recipes, key) ? recipes[key] : undefined));
    const crackle = content.skin.effects.crackle ? createCracklePort(context.get) : undefined;
    const speech = createSpeechFallbackPlayer({
      synth,
      onUnavailable: (key) => ref.current?.markUnavailable(key),
      scheduleAt: (ms, fn) => timer(Math.max(0, ms - (ref.current?.stationNow() ?? clock.now())), fn),
    });
    const session = createStationSession({
      clock,
      audio: createRoutingAudioPort(createAudioPort(el), procedural),
      noise: createStaticPort(context.get),
      speech,
      speaking: () => synth?.speaking ?? false,
      fetchAirLog,
      program: content.program,
      dialSpec: content.dial,
      themes: content.themes,
      monotonicNow: () => performance.now(),
      setTimer: timer,
      debugEnabled,
    });
    ref.current = session;
    let crackling = false;
    const unsubscribe = session.subscribe((v) => {
      setView(v);
      // The set crackles while it is switched on.
      const on = v.radioState !== "off";
      if (crackle && on !== crackling) {
        crackling = on;
        if (on) crackle.start();
        else crackle.stop();
      }
    });
    session.start();
    const onVisibility = () => {
      if (document.visibilityState === "visible") session.onVisible();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      unsubscribe();
      session.dispose();
      context.close();
      ref.current = null;
    };
  }, [audioRef, debugEnabled, content]);

  // Stable handlers; they read the session only when called (inside event handlers, never during render).
  const actions = useMemo<StationActions>(
    () => ({
      tuneIn: (opts) => ref.current?.tuneIn(opts),
      powerOff: () => ref.current?.powerOff(),
      setDial: (t) => ref.current?.setDial(t),
      jumpToLateNight: () => ref.current?.jumpToLateNight(),
      resetDebugClock: () => ref.current?.resetDebugClock(),
      retune: () => ref.current?.retune(),
      stationNow: () => ref.current?.stationNow() ?? Date.now(),
    }),
    [],
  );

  return { view, actions };
}
