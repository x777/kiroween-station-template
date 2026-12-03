import { describe, expect, it } from "vitest";
import { createStationClock } from "../../lib/clock/station-clock";
import { AIR_LOG_POLL_MS, DEAD_AIR_RETRY_MS, DEBUG_JUMP_LEAD_MS, JOINING_BOUND_MS, TICK_MS } from "../../lib/radio/constants";
import { LEGACY_DIAL, LEGACY_THEMES, STATION_FREQUENCY_TENTHS } from "../../test/legacy-station";
import { loadRadioContent } from "../../test/radio-content";
import { nextLateNightStart } from "../../lib/radio/debug-clock";
import { EMPTY_AIR_LOG, assetUrl, programAt } from "../../lib/radio/program";
import type { AirLog } from "../../lib/requests/types";
import type { NowPlaying } from "../../lib/scheduler/types";
import { createStationSession, type AudioPort, type SessionView } from "./station-session";

const { program } = loadRadioContent();

/** First instant from `from` (on a 1 s grid) where the committed program plays a music asset. */
function findMusic(from: number): number {
  for (let t = from; t < from + 3_600_000; t += 1000) {
    const np = programAt(t, EMPTY_AIR_LOG, new Set(), program).nowPlaying;
    if (np.item.type === "music" && np.status === "ok" && np.offsetMs > 5000 && np.item.endMs - t > 15_000) return t;
  }
  throw new Error("no music found");
}
const T0 = findMusic(Date.UTC(2026, 10, 26, 18, 0, 0));
const SERVER_OFFSET = 7_000; // device runs 7 s behind the server

function harness(opts: { syncFails?: boolean; airLog?: () => Promise<AirLog>; debugEnabled?: boolean; primeBlocked?: boolean } = {}) {
  let mono = 0;
  const deviceNow = () => T0 - SERVER_OFFSET + mono;
  const timers: { at: number; fn: () => void; alive: boolean }[] = [];
  const setTimer = (ms: number, fn: () => void) => {
    const t = { at: mono + Math.max(0, ms), fn, alive: true };
    timers.push(t);
    return () => {
      t.alive = false;
    };
  };
  const log: string[] = [];
  let audible = false;
  let position: number | undefined;
  let onErr: ((src: string) => void) | undefined;
  const audio: AudioPort & { lastLoad?: { src: string; offsetMs: number } } = {
    prime(src, offsetMs) {
      log.push(`prime:${src ?? "silent"}@${offsetMs ?? 0}`);
      return opts.primeBlocked ? Promise.reject({ blocked: true }) : Promise.resolve();
    },
    load(src, offsetMs) {
      log.push(`load:${src}`);
      audio.lastLoad = { src, offsetMs };
    },
    seek(offsetMs) {
      log.push(`seek:${offsetMs}`);
    },
    stop() {
      log.push("stop");
      audible = false;
    },
    positionMs: () => position,
    isAudible: () => audible,
    onError(cb) {
      onErr = cb;
    },
  };
  const noise = {
    on: false,
    resumeInGesture: () => log.push("resume"),
    start: () => {
      log.push("static:on");
      noise.on = true;
    },
    stop: () => {
      log.push("static:off");
      noise.on = false;
    },
  };
  const speechUpdates: NowPlaying[] = [];
  const speech = { update: (np: NowPlaying) => void speechUpdates.push(np), dispose: () => log.push("speech:dispose") };
  let syncCalls = 0;
  let programCallsBeforeSync = 0;
  const clock = createStationClock({
    now: deviceNow,
    fetchServerTime: async () => {
      syncCalls++;
      if (opts.syncFails) throw new Error("down");
      return deviceNow() + SERVER_OFFSET;
    },
    sleep: async () => {},
  });
  let airLogCalls = 0;
  const session = createStationSession({
    clock,
    audio,
    noise,
    speech,
    speaking: () => false,
    fetchAirLog: () => {
      airLogCalls++;
      return opts.airLog ? opts.airLog() : Promise.resolve(EMPTY_AIR_LOG);
    },
    program,
    dialSpec: LEGACY_DIAL,
    themes: LEGACY_THEMES,
    monotonicNow: () => mono,
    setTimer,
    debugEnabled: opts.debugEnabled ?? false,
  });
  const views: SessionView[] = [];
  session.subscribe((v) => {
    views.push(v);
    if (v.nowPlaying && syncCalls === 0) programCallsBeforeSync++;
  });

  const flush = async () => {
    await new Promise((r) => setTimeout(r, 0));
  };
  /** Advance fake time, running due timers in order. */
  const advance = async (ms: number) => {
    const end = mono + ms;
    for (;;) {
      const due = timers.filter((t) => t.alive && t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      due.alive = false;
      mono = Math.max(mono, due.at);
      due.fn();
      for (let i = 0; i < 5; i++) await Promise.resolve();
    }
    mono = end;
  };
  return {
    session,
    audio,
    noise,
    log,
    views,
    speechUpdates,
    flush,
    advance,
    view: () => session.view(),
    setAudible: (a: boolean) => {
      audible = a;
    },
    setPosition: (p: number | undefined) => {
      position = p;
    },
    fail: (src: string) => onErr?.(src),
    counts: () => ({ syncCalls, airLogCalls, programCallsBeforeSync }),
    mono: () => mono,
  };
}

async function tunedIn(opts?: Parameters<typeof harness>[0]) {
  const h = harness(opts);
  h.session.start();
  await h.flush();
  return h;
}

describe("Station_Session", () => {
  it("syncs the clock before computing Now_Playing and uses clock time, not the device clock (Req 12.1, 12.4)", async () => {
    const h = harness();
    h.session.start();
    expect(h.view().nowPlaying).toBeUndefined();
    await h.flush();
    expect(h.counts().syncCalls).toBe(1);
    expect(h.counts().programCallsBeforeSync).toBe(0);
    expect(h.view().firstSyncDone).toBe(true);
    expect(Math.abs(h.view().stationNowMs - T0)).toBeLessThan(50);
    expect(h.view().nowPlaying).toEqual(programAt(h.view().stationNowMs, EMPTY_AIR_LOG, new Set(), program).nowPlaying);
  });

  it("Tune in starts static and primes audio synchronously with the current offset (Req 1.4, 1.5, 4.5)", async () => {
    const h = await tunedIn();
    h.session.setDial(1000);
    h.log.length = 0;
    h.session.tuneIn();
    // No await happened: the calls are already recorded.
    expect(h.log.slice(0, 3)).toEqual(["resume", "static:on", expect.stringMatching(/^prime:\/audio\/music\/.+@\d+$/)]);
    const np = programAt(h.session.stationNow(), EMPTY_AIR_LOG, new Set(), program).nowPlaying;
    expect(h.log[2]).toBe(`prime:${assetUrl(np.item.assetFile)}@${np.offsetMs}`);
    expect(h.view().dial).toBe(STATION_FREQUENCY_TENTHS);
    expect(h.view().radioState).toBe("joining");
    expect(h.view().lamp.label).toBe("TUNING…");
  });

  it("blocked autoplay returns to off with audio-blocked (Req 1.7)", async () => {
    const h = await tunedIn({ primeBlocked: true });
    h.session.tuneIn();
    await h.flush();
    expect(h.view().radioState).toBe("off");
    expect(h.view().condition).toBe("audio-blocked");
    expect(h.noise.on).toBe(false);
  });

  it("becomes on-air within the joining bound once audio is audible, and static stops (Req 1.6)", async () => {
    const h = await tunedIn();
    h.session.tuneIn();
    await h.flush();
    expect(h.noise.on).toBe(true);
    h.setAudible(true);
    await h.advance(TICK_MS);
    expect(h.mono()).toBeLessThan(JOINING_BOUND_MS);
    expect(h.view().radioState).toBe("on-air");
    expect(h.view().lamp).toEqual({ lit: true, label: "ON AIR" });
    expect(h.noise.on).toBe(false);
  });

  it("goes to dead air after the joining bound and retries every 5000 ms (Req 7.4, 7.5)", async () => {
    const h = await tunedIn();
    h.session.tuneIn();
    await h.flush();
    h.log.length = 0;
    await h.advance(JOINING_BOUND_MS + TICK_MS);
    expect(h.view().radioState).toBe("dead-air");
    expect(h.view().condition).toBe("dead-air");
    expect(h.noise.on).toBe(true);
    const loads = () => h.log.filter((l) => l.startsWith("load:")).length;
    const first = loads();
    expect(first).toBeGreaterThanOrEqual(1);
    await h.advance(DEAD_AIR_RETRY_MS);
    expect(loads()).toBe(first + 1);
  });

  it("leaving and entering the lock-on range swaps static and program in the same call (Req 2.4 to 2.6)", async () => {
    const h = await tunedIn();
    h.session.tuneIn();
    await h.flush();
    h.setAudible(true);
    await h.advance(TICK_MS);
    expect(h.noise.on).toBe(false);
    h.log.length = 0;
    h.session.setDial(1000);
    expect(h.log).toContain("stop");
    expect(h.noise.on).toBe(true);
    expect(h.view().radioState).toBe("static");
    expect(h.view().condition).toBe("empty-frequency");
    expect(h.speechUpdates.at(-1)!.item.id).toBe("off");
    h.log.length = 0;
    h.session.setDial(STATION_FREQUENCY_TENTHS + 1);
    expect(h.log.some((l) => l.startsWith("load:"))).toBe(true);
    expect(h.view().radioState).toBe("joining");
  });

  it("power off stops everything; power on keeps the current dial (Req 4.3, 4.4)", async () => {
    const h = await tunedIn();
    h.session.tuneIn();
    await h.flush();
    h.log.length = 0;
    h.session.powerOff();
    expect(h.log).toEqual(expect.arrayContaining(["stop", "static:off"]));
    expect(h.speechUpdates.at(-1)!.item.id).toBe("off");
    expect(h.view().radioState).toBe("off");
    h.session.setDial(1000);
    h.session.tuneIn({ keepDial: true });
    expect(h.view().dial).toBe(1000);
    expect(h.view().radioState).toBe("static");
  });

  it("reseeks only past the drift tolerance (Req 4.6)", async () => {
    const h = await tunedIn();
    h.session.tuneIn();
    await h.flush();
    h.setAudible(true);
    const np = h.view().nowPlaying!;
    h.setPosition(np.offsetMs + 200);
    h.log.length = 0;
    await h.advance(TICK_MS);
    expect(h.log.some((l) => l.startsWith("seek:"))).toBe(false);
    h.setPosition(0);
    await h.advance(TICK_MS);
    expect(h.log.some((l) => l.startsWith("seek:"))).toBe(true);
  });

  it("starts the next item at its end within 500 ms and updates the panel within 1000 ms (Req 4.7, 6.10)", async () => {
    const h = await tunedIn();
    h.session.tuneIn();
    await h.flush();
    h.setAudible(true);
    const first = h.view().nowPlaying!;
    const msToEnd = first.item.endMs - h.session.stationNow();
    await h.advance(msToEnd);
    const next = h.view().nowPlaying!;
    expect(next.item.id).not.toBe(first.item.id);
    expect(h.view().stationNowMs - first.item.endMs).toBeLessThan(500);
  });

  it("an asset error marks the path unavailable and plays the fallback in the same tick (Req 7.1)", async () => {
    const h = await tunedIn();
    h.session.tuneIn();
    await h.flush();
    const np = h.view().nowPlaying!;
    h.log.length = 0;
    h.fail(`https://radio.example${assetUrl(np.item.assetFile)}`);
    const after = h.view().nowPlaying!;
    expect(after.status).toBe("fallback");
    expect(after.item.assetFile).not.toBe(np.item.assetFile);
    expect(h.log).toContain(`load:${assetUrl(after.item.assetFile)}`);
  });

  it("a speech unavailable key is marked and Now_Playing resolves again (Req 7.2, 7.3)", async () => {
    // Find a DJ item (text-only in the committed content).
    let t = T0;
    let np = programAt(t, EMPTY_AIR_LOG, new Set(), program).nowPlaying;
    while (np.status !== "speech-fallback") {
      t += 1000;
      np = programAt(t, EMPTY_AIR_LOG, new Set(), program).nowPlaying;
    }
    const h = await tunedIn();
    h.session.tuneIn();
    await h.flush();
    await h.advance(t - h.session.stationNow());
    expect(h.view().nowPlaying!.status).toBe("speech-fallback");
    expect(h.speechUpdates.at(-1)!.status).toBe("speech-fallback");
    h.session.markUnavailable(`speech:${h.view().nowPlaying!.item.id}`);
    expect(h.view().nowPlaying!.status).toBe("fallback");
  });

  it("polls the Air_Log at most every 30 s and keeps the last one on failure (Req 7.8, 12.3)", async () => {
    let fail = false;
    const h = await tunedIn({ airLog: () => (fail ? Promise.reject(new Error("x")) : Promise.resolve({ assignments: [] })) });
    expect(h.counts().airLogCalls).toBe(1);
    fail = true;
    await h.advance(AIR_LOG_POLL_MS);
    expect(AIR_LOG_POLL_MS).toBeLessThanOrEqual(30_000);
    expect(h.counts().airLogCalls).toBe(2);
    expect(h.view().condition).toBeUndefined();
    await h.advance(AIR_LOG_POLL_MS);
    expect(h.counts().airLogCalls).toBe(3);
  });

  it("shows clock-degraded when the time source is down", async () => {
    const h = await tunedIn({ syncFails: true });
    expect(h.view().clockDegraded).toBe(true);
    expect(h.view().condition).toBe("clock-degraded");
    expect(h.view().firstSyncDone).toBe(true);
  });

  it("debug jump lands 30 s before late night and re-resolves at once; disabled it does nothing (Req 13.2, 13.3)", async () => {
    const off = await tunedIn();
    off.session.jumpToLateNight();
    expect(off.view().debugOffsetMs).toBe(0);

    const h = await tunedIn({ debugEnabled: true });
    const before = h.session.stationNow();
    h.session.jumpToLateNight();
    const target = nextLateNightStart(before, program.base.blockConfig, LEGACY_THEMES)! - DEBUG_JUMP_LEAD_MS;
    expect(Math.abs(h.view().stationNowMs - target)).toBeLessThan(50);
    expect(h.view().debugOffsetMs).not.toBe(0);
    // The late-night block starts at the first item boundary at or after the window start.
    await h.advance(DEBUG_JUMP_LEAD_MS + 120_000);
    expect(h.view().nowPlaying!.blockId).toBe("late-night");
    expect(h.view().themeFlag).toBe(true);
    h.session.resetDebugClock();
    expect(h.view().debugOffsetMs).toBe(0);
  });
});
