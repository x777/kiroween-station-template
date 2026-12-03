// Station_Session (retro-radio-ui design): plain TypeScript with injected ports, so it runs under
// Vitest in Node. The Radio_Model decides; the session reads the clock and ports, asks the model,
// and applies the difference. Imports no LLM/TTS provider (Req 12.5).
import type { StationClock } from "../../lib/clock/types";
import {
  AIR_LOG_POLL_MS,
  CLOCK_RESYNC_DEGRADED_MS,
  CLOCK_RESYNC_MS,
  DEAD_AIR_RETRY_MS,
  TICK_MS,
} from "../../lib/radio/constants";
import { jumpOffset } from "../../lib/radio/debug-clock";
import { clampTenths, isLockedOn, type DialSpec, type Tenths } from "../../lib/radio/dial";
import { activeCondition, type HauntedCode } from "../../lib/radio/notices";
import { EMPTY_AIR_LOG, assetPathOf, needsReseek, playableSrc, programAt, type ProgramContext } from "../../lib/radio/program";
import { audioDecision, deriveRadioState, lampOf, type Lamp, type RadioState, type SessionSnapshot } from "../../lib/radio/radio-state";
import { themeFlag, type BlockThemes } from "../../lib/radio/theme";
import type { AirLog } from "../../lib/requests/types";
import { markUnavailable } from "../../lib/scheduler/unavailable";
import type { NowPlaying, ScheduleItem } from "../../lib/scheduler/types";
import type { SpeechFallbackPlayer } from "./speech-fallback-player";

export interface AudioPort {
  /** Called synchronously inside the gesture. Plays src (seeking to offsetMs), or a silent blob when src is undefined. */
  prime(src: string | undefined, offsetMs?: number): Promise<void>;
  /** Set src, seek on loadedmetadata, play. */
  load(src: string, offsetMs: number): void;
  seek(offsetMs: number): void;
  stop(): void;
  positionMs(): number | undefined;
  /** !paused && !ended && readyState >= HAVE_FUTURE_DATA. */
  isAudible(): boolean;
  /** Load or decode failure of the given src. */
  onError(cb: (src: string) => void): void;
}

export interface StaticPort {
  resumeInGesture(): void;
  start(): void;
  stop(): void;
}

export interface SessionDeps {
  clock: StationClock;
  audio: AudioPort;
  noise: StaticPort;
  /** Created with onUnavailable → session.markUnavailable. */
  speech: SpeechFallbackPlayer;
  /** speechSynthesis.speaking. */
  speaking: () => boolean;
  fetchAirLog: () => Promise<AirLog>;
  program: ProgramContext;
  /** The station's dial: its band, range, step, station frequency and lock-on range (station-template task 9.7). */
  dialSpec: DialSpec;
  /** The station's themes per block and its default theme (station-template task 9.11). */
  themes: BlockThemes;
  /** performance.now(): local bounds only, never Station_Time. */
  monotonicNow: () => number;
  setTimer: (ms: number, fn: () => void) => () => void;
  debugEnabled: boolean;
}

export interface SessionView {
  radioState: RadioState;
  lamp: Lamp;
  dial: Tenths;
  nowPlaying?: NowPlaying;
  previous?: ScheduleItem;
  /** The item on air belongs to a block whose theme is not the station's default theme. */
  themeFlag: boolean;
  clockDegraded: boolean;
  firstSyncDone: boolean;
  debugOffsetMs: number;
  condition?: HauntedCode;
  stationNowMs: number;
}

export interface StationSession {
  /** Page load: sync, poll the Air_Log, tick (no audio). */
  start(): void;
  /** Tune_In_Button (dial to the station frequency) or Power on (keepDial). Call inside the gesture handler. */
  tuneIn(opts?: { keepDial?: boolean }): void;
  powerOff(): void;
  setDial(t: Tenths): void;
  /** Preview clock: jump to just before the next block whose theme differs from the default (late night on the legacy station). */
  jumpToLateNight(): void;
  resetDebugClock(): void;
  /** Power off, clear fault conditions, tune in again (Req 7.9). */
  retune(): void;
  /** Called by the speech player for an unavailable speech key (Req 7.3). */
  markUnavailable(key: string): void;
  /** Resync the clock when the page becomes visible again. */
  onVisible(): void;
  stationNow(): number;
  view(): SessionView;
  subscribe(fn: (v: SessionView) => void): () => void;
  dispose(): void;
}

/** Placeholder that makes the speech player stop. */
const OFF_NP: NowPlaying = {
  item: { id: "off", type: "silence", startMs: 0, durationMs: 1, endMs: 1, blockId: "evening" },
  offsetMs: 0,
  blockId: "evening",
  status: "ok",
};

const isBlocked = (e: unknown) => typeof e === "object" && e !== null && (e as { blocked?: unknown }).blocked === true;

export function createStationSession(deps: SessionDeps): StationSession {
  const { clock, audio, noise, speech } = deps;
  let sessionActive = false;
  const spec = deps.dialSpec;
  let dial: Tenths = spec.station;
  let lockedSinceMs: number | undefined;
  let lastAudibleMs: number | undefined;
  let airLog: AirLog = EMPTY_AIR_LOG;
  let unavailable: ReadonlySet<string> = new Set();
  let firstSyncDone = false;
  let debugOffsetMs = 0;
  let audioBlocked = false;
  let fault = false;
  let staticOn = false;
  let loadedItemId: string | undefined;
  let loadedSrc: string | undefined;
  let lastLoadMs: number | undefined;
  let started = false;
  let disposed = false;
  let syncing = false;
  let current: SessionView;
  const listeners = new Set<(v: SessionView) => void>();
  const cancels: { tick?: () => void; end?: () => void; poll?: () => void; resync?: () => void } = {};

  const stationNow = () => clock.now() + debugOffsetMs;

  const setStatic = (on: boolean) => {
    if (on === staticOn) return;
    staticOn = on;
    if (on) noise.start();
    else noise.stop();
  };

  const stopProgram = () => {
    if (loadedItemId !== undefined || loadedSrc !== undefined) audio.stop();
    loadedItemId = undefined;
    loadedSrc = undefined;
  };

  const emit = (v: SessionView) => {
    current = v;
    for (const fn of [...listeners]) {
      try {
        fn(v);
      } catch {
        // a broken listener must not stop the radio
      }
    }
  };

  /** Bring the element in line with the program item (Req 4.5 to 4.7). */
  const applyProgram = (np: NowPlaying) => {
    const src = playableSrc(np);
    if (np.item.id !== loadedItemId || src !== loadedSrc) {
      loadedItemId = np.item.id;
      if (src) {
        audio.load(src, np.offsetMs);
        lastLoadMs = deps.monotonicNow();
      } else if (loadedSrc !== undefined) {
        audio.stop();
      }
      loadedSrc = src;
    } else if (src && audio.isAudible() && needsReseek(audio.positionMs(), np.offsetMs)) {
      audio.seek(np.offsetMs);
    }
  };

  function tick(): void {
    if (disposed) return;
    try {
      const t = stationNow();
      const program = firstSyncDone ? programAt(t, airLog, unavailable, deps.program) : undefined;
      const np = program?.nowPlaying;
      const locked = isLockedOn(dial, spec);
      const stationAudio = sessionActive && locked;

      if (stationAudio && np) applyProgram(np);
      else stopProgram();
      speech.update(stationAudio && np ? np : OFF_NP, t);

      const mono = deps.monotonicNow();
      const audible = stationAudio && (audio.isAudible() || deps.speaking());
      if (audible) lastAudibleMs = mono;
      const snap: SessionSnapshot = {
        sessionActive,
        dial,
        dialSpec: spec,
        nowMs: mono,
        audible,
        ...(lockedSinceMs !== undefined ? { lockedSinceMs } : {}),
        ...(lastAudibleMs !== undefined ? { lastAudibleMs } : {}),
      };
      const radioState = deriveRadioState(snap);
      const decision = audioDecision(snap);
      setStatic(decision.staticNoise);
      if (!decision.stationAudio) stopProgram();

      // Dead air: retry the current item at most every DEAD_AIR_RETRY_MS (Req 7.5).
      if (radioState === "dead-air" && np && loadedSrc && (lastLoadMs === undefined || mono - lastLoadMs >= DEAD_AIR_RETRY_MS)) {
        audio.load(loadedSrc, np.offsetMs);
        lastLoadMs = mono;
      }

      // Exact one-shot at the item end so the next item starts within 500 ms (Req 4.7).
      cancels.end?.();
      cancels.end = np ? deps.setTimer(Math.max(0, np.item.endMs - t), tick) : undefined;

      const condition = activeCondition({
        unknown: fault,
        audioBlocked,
        noLegalAudio: stationAudio && np?.status === "no-legal-audio",
        deadAir: radioState === "dead-air",
        emptyFrequency: radioState === "static",
        clockDegraded: clock.degraded,
      });
      emit({
        radioState,
        lamp: lampOf(radioState),
        dial,
        ...(np ? { nowPlaying: np } : {}),
        ...(program?.previous ? { previous: program.previous } : {}),
        themeFlag: themeFlag(np, firstSyncDone, deps.themes),
        clockDegraded: clock.degraded,
        firstSyncDone,
        debugOffsetMs,
        ...(condition ? { condition } : {}),
        stationNowMs: t,
      });
    } catch {
      fault = true;
      emit({ ...current, condition: "unknown" });
    }
  }

  const loop = () => {
    tick();
    if (!disposed) cancels.tick = deps.setTimer(TICK_MS, loop);
  };

  async function pollAirLog(): Promise<void> {
    if (disposed) return;
    try {
      const log = await deps.fetchAirLog();
      if (log && Array.isArray(log.assignments)) airLog = log;
    } catch {
      // keep the last Air_Log, retry at the next interval (Req 7.8)
    }
    if (disposed) return;
    tick();
    cancels.poll = deps.setTimer(AIR_LOG_POLL_MS, () => void pollAirLog());
  }

  async function sync(): Promise<void> {
    if (syncing || disposed) return;
    syncing = true;
    try {
      await clock.sync();
    } catch {
      // the clock degrades on its own
    }
    syncing = false;
    if (disposed) return;
    const first = !firstSyncDone;
    firstSyncDone = true;
    cancels.resync?.();
    cancels.resync = deps.setTimer(clock.degraded ? CLOCK_RESYNC_DEGRADED_MS : CLOCK_RESYNC_MS, () => void sync());
    tick();
    if (first) void pollAirLog();
  }

  audio.onError((src) => {
    const path = assetPathOf(src);
    if (!path || unavailable.has(path)) return;
    unavailable = markUnavailable(unavailable, path);
    loadedItemId = undefined;
    loadedSrc = undefined;
    tick(); // the resolver's Fallback_Item starts now (Req 7.1)
  });

  current = {
    radioState: "off",
    lamp: lampOf("off"),
    dial,
    themeFlag: false,
    clockDegraded: false,
    firstSyncDone: false,
    debugOffsetMs: 0,
    stationNowMs: clock.now(),
  };

  const session: StationSession = {
    start() {
      if (started || disposed) return;
      started = true;
      loop();
      void sync(); // Req 12.1: Now_Playing is computed only after this settles
    },

    tuneIn(opts) {
      if (disposed) return;
      sessionActive = true;
      audioBlocked = false;
      if (!opts?.keepDial) dial = spec.station;
      const mono = deps.monotonicNow();
      lockedSinceMs = isLockedOn(dial, spec) ? mono : undefined;
      lastAudibleMs = undefined;
      // Everything below runs synchronously inside the gesture, no await before it (Req 1.4, 1.5).
      noise.resumeInGesture();
      noise.start();
      staticOn = true;
      let src: string | undefined;
      let offsetMs = 0;
      if (firstSyncDone && isLockedOn(dial, spec)) {
        const np = programAt(stationNow(), airLog, unavailable, deps.program).nowPlaying;
        src = playableSrc(np);
        offsetMs = np.offsetMs;
        loadedItemId = np.item.id;
        loadedSrc = src;
        lastLoadMs = mono;
      } else {
        loadedItemId = undefined;
        loadedSrc = undefined;
      }
      let primed: Promise<void>;
      try {
        primed = audio.prime(src, offsetMs);
      } catch (e) {
        primed = Promise.reject(e);
      }
      primed.then(
        () => tick(),
        (e) => {
          if (!isBlocked(e)) return tick();
          sessionActive = false;
          audioBlocked = true;
          lockedSinceMs = undefined;
          setStatic(false);
          stopProgram();
          tick();
        },
      );
      tick();
    },

    powerOff() {
      sessionActive = false;
      lockedSinceMs = undefined;
      lastAudibleMs = undefined;
      audio.stop();
      loadedItemId = undefined;
      loadedSrc = undefined;
      speech.update(OFF_NP, stationNow());
      noise.stop();
      staticOn = false;
      tick();
    },

    setDial(t) {
      const next = clampTenths(t, spec);
      const was = isLockedOn(dial, spec);
      dial = next;
      const now = isLockedOn(dial, spec);
      if (now !== was) {
        lockedSinceMs = now && sessionActive ? deps.monotonicNow() : undefined;
        lastAudibleMs = undefined;
      }
      tick(); // swap static and program immediately (Req 2.4, 2.5)
    },

    jumpToLateNight() {
      if (!deps.debugEnabled) return;
      debugOffsetMs += jumpOffset(stationNow(), deps.program.base.blockConfig, deps.themes);
      loadedItemId = undefined;
      tick();
    },

    resetDebugClock() {
      if (!deps.debugEnabled) return;
      debugOffsetMs = 0;
      loadedItemId = undefined;
      tick();
    },

    retune() {
      session.powerOff();
      fault = false;
      audioBlocked = false;
      session.tuneIn({ keepDial: false });
    },

    markUnavailable(key) {
      if (unavailable.has(key)) return;
      unavailable = markUnavailable(unavailable, key);
      tick();
    },

    onVisible() {
      void sync();
    },

    stationNow,
    view: () => current,

    subscribe(fn) {
      listeners.add(fn);
      fn(current);
      return () => listeners.delete(fn);
    },

    dispose() {
      disposed = true;
      for (const c of Object.values(cancels)) c?.();
      audio.stop();
      noise.stop();
      speech.dispose();
      listeners.clear();
    },
  };
  return session;
}
