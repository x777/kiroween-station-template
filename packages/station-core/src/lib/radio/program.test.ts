import { describe, expect, it } from "vitest";
import { DRIFT_TOLERANCE_MS } from "./constants";
import { loadRadioContent } from "../../test/radio-content";
import { EMPTY_AIR_LOG, assetPathOf, assetUrl, needsReseek, onAirSchedule, programAt } from "./program";

describe("asset URLs (Req 15.2)", () => {
  it("maps public/audio paths to /audio URLs and back", () => {
    expect(assetUrl("public/audio/x.mp3")).toBe("/audio/x.mp3");
    expect(assetUrl("public/audio/music/placeholder-evening-01.wav")).toBe("/audio/music/placeholder-evening-01.wav");
    expect(assetPathOf("/audio/music/a.wav")).toBe("public/audio/music/a.wav");
    expect(assetPathOf("https://radio.example/audio/music/a.wav")).toBe("public/audio/music/a.wav");
    for (const p of ["public/audio/music/a.wav", "public/audio/idents/b-c.mp3"]) expect(assetPathOf(assetUrl(p))).toBe(p);
  });

  it("rejects paths outside public/audio", () => {
    for (const p of ["public/images/x.png", "audio/x.mp3", "public/audio/../secret.mp3", "/etc/passwd", "", undefined]) expect(assetUrl(p)).toBeUndefined();
    for (const u of ["/images/x.png", "/audio/../x.mp3", "blob:abc", undefined]) expect(assetPathOf(u)).toBeUndefined();
  });
});

describe("drift (Req 4.6)", () => {
  it("reseeks only past the tolerance", () => {
    expect(needsReseek(10_000, 10_000 + DRIFT_TOLERANCE_MS)).toBe(false);
    expect(needsReseek(10_000, 10_001 + DRIFT_TOLERANCE_MS)).toBe(true);
    expect(needsReseek(10_000, 9_000 - 1)).toBe(true);
    expect(needsReseek(undefined, 5000)).toBe(false);
    expect(needsReseek(Number.NaN, 5000)).toBe(false);
  });
});

describe("programAt on the committed content", () => {
  const { program, personaNames } = loadRadioContent();

  it("reads persona names from the persona files", () => {
    expect(personaNames).toEqual({ "evening-host": "Mara Vell", "late-night-host": "The Night Clerk" });
  });

  it("returns a NowPlaying for a fixed Station_Time in each block", () => {
    const evening = programAt(Date.UTC(2026, 10, 26, 18, 0, 0), EMPTY_AIR_LOG, new Set(), program);
    expect(evening.nowPlaying.blockId).toBe("evening");
    expect(["ok", "fallback", "speech-fallback"]).toContain(evening.nowPlaying.status);
    const late = programAt(Date.UTC(2026, 10, 26, 23, 30, 0), EMPTY_AIR_LOG, new Set(), program);
    expect(late.nowPlaying.blockId).toBe("late-night");
  });

  it("memoises the on-air schedule per Air_Log object and never throws on bad time", () => {
    const t = Date.UTC(2026, 10, 26, 18, 0, 0);
    expect(onAirSchedule(t, EMPTY_AIR_LOG, program)).toBe(onAirSchedule(t + 1000, EMPTY_AIR_LOG, program));
    const bad = programAt(Number.NaN, EMPTY_AIR_LOG, new Set(), program);
    expect(bad.nowPlaying.status).toBe("error");
  });
});
