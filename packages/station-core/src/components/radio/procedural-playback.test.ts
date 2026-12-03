// station-template tasks 13.7 and 13.8 (Req 10.2, 10.6, 10.7): `procedural:` assets play through their own port, from any
// offset, and a failed one is marked unavailable, so the resolver's fallback chain takes over. Fake ports and a fake
// AudioContext; no browser and no sound.
import { describe, expect, it } from "vitest";
import { createStationClock } from "../../lib/clock/station-clock";
import { indexManifest } from "../../lib/licenses/index-manifest";
import type { LicenseRow } from "../../lib/licenses/types";
import type { ProceduralRecipe } from "../../lib/procedural/types";
import { EMPTY_AIR_LOG, programAt, type ProgramContext } from "../../lib/radio/program";
import { DEAD_AIR_BOUND_MS } from "../../lib/scheduler/constants";
import { resolvePlayback } from "../../lib/scheduler/resolve-playback";
import type { BlockConfig, Schedule, ScheduleItem } from "../../lib/scheduler/types";
import { LEGACY_DIAL, LEGACY_THEMES } from "../../test/legacy-station";
import { createProceduralPort, createRoutingAudioPort, type ProceduralPort } from "./browser-ports";
import { createStationSession, type AudioPort } from "./station-session";

const HYMN = "procedural:hymn";
const IDENT = "public/audio/idents/a.wav";
const BED = "public/audio/idents/b.wav";
const SONG = "public/audio/music/song.wav";

function fakePort(name: string, log: string[]) {
  let errorCb: ((src: string) => void) | undefined;
  const port: AudioPort = {
    prime: (src, offsetMs) => (log.push(`${name} prime ${src ?? "silent"}@${offsetMs ?? 0}`), Promise.resolve()),
    load: (src, offsetMs) => void log.push(`${name} load ${src}@${offsetMs}`),
    seek: (offsetMs) => void log.push(`${name} seek ${offsetMs}`),
    stop: () => void log.push(`${name} stop`),
    positionMs: () => (name === "files" ? 1 : 2),
    isAudible: () => name === "files",
    onError: (cb) => void (errorCb = cb),
  };
  return { port, fail: (src: string) => errorCb?.(src) };
}

describe("createRoutingAudioPort", () => {
  it("sends procedural keys to the renderer and every other source to the files", async () => {
    const log: string[] = [];
    const errors: string[] = [];
    const files = fakePort("files", log);
    const recipes = fakePort("recipes", log);
    const port = createRoutingAudioPort(files.port, recipes.port as ProceduralPort);
    port.onError((src) => errors.push(src));

    port.load("/audio/music/a.wav", 10);
    expect([port.positionMs(), port.isAudible()]).toEqual([1, true]);
    port.load(HYMN, 20);
    port.seek(30);
    expect([port.positionMs(), port.isAudible()]).toEqual([2, false]);
    port.load("/audio/music/b.wav", 0);
    expect(log).toEqual(["files load /audio/music/a.wav@10", "files stop", `recipes load ${HYMN}@20`, "recipes seek 30", "recipes stop", "files load /audio/music/b.wav@0"]);

    // A tune-in on a procedural bed still primes the element inside the gesture.
    log.length = 0;
    await port.prime(HYMN, 40);
    expect(log).toEqual(["files stop", "files prime silent@0", `recipes load ${HYMN}@40`]);

    files.fail("/audio/music/b.wav");
    recipes.fail(HYMN);
    expect(errors).toEqual(["/audio/music/b.wav", HYMN]);
  });
});

const row = (file: string, kind: LicenseRow["kind"]): LicenseRow => ({
  file, kind, title: file, artist: "Station", license: "CC0-1.0", sourceUrl: "https://example.org/cc0", dateAdded: "2026-12-01", allowed: true,
  ...(file === HYMN ? { generator: "procedural:web-audio" } : {}),
});
const manifest = { version: 1, assets: [row(HYMN, "bed"), row(IDENT, "ident"), row(BED, "sfx"), row(SONG, "music")] };
const blockConfig = (beds: string[]): BlockConfig => ({
  blocks: [{ blockId: "day", personaId: "host", start: "00:00", beds: beds.map((file) => ({ file, durationMs: 20_000 })), playlistRules: { allowDjSlots: false } }],
});

describe("a procedural bed that cannot play", () => {
  const T = Date.UTC(2026, 11, 3, 12);
  const item = (id: string, type: ScheduleItem["type"], assetFile: string, at: number): ScheduleItem => ({ id, type, assetFile, startMs: T + at, durationMs: 20_000, endMs: T + at + 20_000, blockId: "day" });
  const licenses = indexManifest(manifest);
  const resolve = (items: ScheduleItem[], beds: string[], unavailable: string[]) => {
    const schedule: Schedule = { date: "2026-12-03", seed: "s", items };
    return resolvePlayback(schedule, T + 3_000, new Set(unavailable), { licenses, blockConfig: blockConfig(beds) });
  };

  it("needs no file, and falls back to in-block music, idents, beds, then bounded silence", () => {
    const bed = item("bed", "bed", HYMN, 0);
    const song = item("song", "music", SONG, 20_000);
    const all = [HYMN, IDENT, BED];
    expect(resolve([bed, song], all, [])).toMatchObject({ status: "ok", item: { assetFile: HYMN } });
    expect(resolve([bed, song], all, [HYMN])).toMatchObject({ status: "fallback", item: { type: "music", assetFile: SONG } });
    expect(resolve([bed], all, [HYMN])).toMatchObject({ status: "fallback", item: { type: "ident", assetFile: IDENT } });
    expect(resolve([bed], all, [HYMN, IDENT])).toMatchObject({ status: "fallback", item: { type: "bed", assetFile: BED } });
    const silent = resolve([bed], all, [HYMN, IDENT, BED]);
    expect([silent.status, silent.item.type]).toEqual(["no-legal-audio", "silence"]);
    expect(silent.item.durationMs).toBeLessThanOrEqual(DEAD_AIR_BOUND_MS);
  });

  it("is marked unavailable by the session, which loads the fallback at once", async () => {
    const config = blockConfig([HYMN, IDENT]);
    const program: ProgramContext = {
      base: { seed: "s", playlist: { entries: [] }, manifest, segments: { segments: [] }, blockConfig: config },
      overlay: { licenses, blockConfig: config, playlist: { entries: [] } },
      resolve: { licenses, blockConfig: config },
    };
    let t0 = T;
    const at = (t: number) => programAt(t, EMPTY_AIR_LOG, new Set(), program).nowPlaying;
    while (at(t0).item.assetFile !== HYMN) t0 += 1_000;

    const log: string[] = [];
    const files = fakePort("files", log);
    const procedural = createProceduralPort(() => undefined, () => undefined);
    const session = createStationSession({
      clock: createStationClock({ now: () => t0, fetchServerTime: async () => t0, sleep: async () => {} }),
      audio: createRoutingAudioPort(files.port, procedural),
      noise: { resumeInGesture: () => {}, start: () => {}, stop: () => {} },
      speech: { update: () => {}, dispose: () => {} },
      speaking: () => false,
      fetchAirLog: async () => EMPTY_AIR_LOG,
      program,
      dialSpec: LEGACY_DIAL,
      themes: LEGACY_THEMES,
      monotonicNow: () => 0,
      setTimer: () => () => {},
      debugEnabled: false,
    });
    session.start();
    await new Promise((r) => setTimeout(r, 0));
    expect(session.view().nowPlaying?.item.assetFile).toBe(HYMN);
    // This browser has no Web Audio, so the renderer reports the key.
    session.tuneIn();
    await new Promise((r) => setTimeout(r, 0));
    expect(session.view().nowPlaying).toMatchObject({ status: "fallback", item: { assetFile: IDENT } });
    expect(log.some((line) => line.startsWith("files load /audio/idents/a.wav@"))).toBe(true);
    session.dispose();
  });
});

/** Just enough of an AudioContext to record when each oscillator starts and stops. */
function fakeContext() {
  const started: { hz: number; start: number; stop: number }[] = [];
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {} });
  const node = (extra: object = {}) => {
    const n = { connect: (to: unknown) => to, disconnect() {}, gain: param(), frequency: param(), detune: param(), ...extra };
    return n;
  };
  const ctx = {
    currentTime: 10,
    state: "running",
    destination: {},
    createGain: () => node(),
    createBiquadFilter: () => node(),
    createOscillator: () => {
      const frequency = param();
      const rec = { hz: 0, start: NaN, stop: NaN };
      return node({
        frequency,
        start: (t: number) => (Object.assign(rec, { hz: frequency.value, start: t }), started.push(rec)),
        stop: (t: number) => void (rec.stop = t),
      });
    },
  };
  return { ctx, started };
}

describe("createProceduralPort", () => {
  const note = (startMs: number, frequencyHz: number): ProceduralRecipe["events"][number] => ({
    startMs, durationMs: 900, frequencyHz, waveform: "sine", gain: { peak: 0.5, attackMs: 10, decayMs: 0, sustain: 1, releaseMs: 100 },
  });
  const recipe: ProceduralRecipe = { key: HYMN, totalMs: 6000, master: { gain: 0.4, lowpassHz: 3000 }, events: [0, 1000, 2000, 3000, 4000, 5000].map((ms, i) => note(ms, 100 * (i + 1))) };

  it("seeks like a file: ended notes are skipped, a sounding note starts now, later notes wait, 2 s ahead", () => {
    const { ctx, started } = fakeContext();
    let refill = () => {};
    const port = createProceduralPort(() => ctx as unknown as AudioContext, () => recipe, (_ms, fn) => ((refill = fn), () => {}));
    port.load(HYMN, 1500);
    expect(started.map((s) => [s.hz, s.start])).toEqual([[200, 10], [300, 10.5], [400, 11.5]]);
    expect(port.positionMs()).toBe(1500);
    expect(port.isAudible()).toBe(true);

    ctx.currentTime = 12;
    refill();
    expect(started.map((s) => s.hz)).toEqual([200, 300, 400, 500, 600]);
    expect(port.positionMs()).toBe(3500);
    ctx.currentTime = 15;
    expect(port.isAudible()).toBe(false);
    port.stop();
    expect(port.positionMs()).toBeUndefined();
  });

  it("reports a key without a recipe, without Web Audio, or whose render throws, after load returns", async () => {
    const { ctx } = fakeContext();
    const broken = { ...ctx, createOscillator: () => { throw new Error("no oscillators"); } };
    for (const [context, found] of [[ctx, undefined], [undefined, recipe], [broken, recipe]] as const) {
      const errors: string[] = [];
      const port = createProceduralPort(() => context as unknown as AudioContext | undefined, () => found, () => () => {});
      port.onError((key) => errors.push(key));
      port.load(HYMN, 0);
      expect(errors).toEqual([]);
      await Promise.resolve();
      expect(errors).toEqual([HYMN]);
      expect(port.isAudible()).toBe(false);
    }
  });
});
