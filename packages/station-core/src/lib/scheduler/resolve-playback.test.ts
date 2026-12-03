import { describe, expect, it } from "vitest";
import { DEAD_AIR_BOUND_MS } from "./constants";
import { resolvePlayback } from "./resolve-playback";
import type { Schedule, ScheduleItem } from "./types";
import { markUnavailable, speechUnavailableKey } from "./unavailable";

const T0 = Date.UTC(2026, 10, 26, 20, 0, 0);

function item(id: string, type: ScheduleItem["type"], startMs: number, durationMs: number, extra: Partial<ScheduleItem> = {}): ScheduleItem {
  return { id, type, startMs, durationMs, endMs: startMs + durationMs, blockId: "evening", personaId: "evening-host", ...extra };
}

const music1 = item("m1", "music", T0, 180_000, { assetFile: "public/audio/music/a.wav", title: "A", artist: "X" });
const dj = item("dj", "dj", music1.endMs, 15_000, {
  assetFile: "public/audio/dj/s1.wav",
  segmentId: "s1",
  speechText: "Still with you on Godwoken Air.",
});
const music2 = item("m2", "music", dj.endMs, 200_000, { assetFile: "public/audio/music/b.wav", title: "B", artist: "Y" });
const ident = item("id", "ident", music2.endMs, 6_000, { assetFile: "public/audio/idents/i.wav" });
const schedule: Schedule = { date: "2026-11-26", seed: 1, items: [music1, dj, music2, ident] };
const allAssets = new Set(schedule.items.flatMap((it) => (it.assetFile ? [it.assetFile] : [])));

describe("resolvePlayback examples", () => {
  it("returns the scheduled item and offset when everything plays", () => {
    const r = resolvePlayback(schedule, T0 + 60_000, new Set());
    expect(r).toMatchObject({ item: music1, offsetMs: 60_000, status: "ok", blockId: "evening", personaId: "evening-host" });
  });

  it("returns the next item at offset 0 on an exact boundary (Req 2.4)", () => {
    const r = resolvePlayback(schedule, music1.endMs, new Set());
    expect(r.item).toBe(dj);
    expect(r.offsetMs).toBe(0);
  });

  it("returns no-legal-audio and bounded silence when all assets are unavailable (Req 6.6)", () => {
    const r = resolvePlayback(schedule, T0 + 100_000, allAssets);
    expect(r.status).toBe("no-legal-audio");
    expect(r.item.type).toBe("silence");
    expect(r.item.durationMs).toBeLessThanOrEqual(DEAD_AIR_BOUND_MS);
  });

  it("reads the stored text when DJ audio is unavailable (Req 6.7)", () => {
    const r = resolvePlayback(schedule, dj.startMs + 1_000, new Set([dj.assetFile!]));
    expect(r).toMatchObject({ item: dj, status: "speech-fallback", speechText: "Still with you on Godwoken Air.", offsetMs: 1_000 });
  });

  it("falls through to a legal fallback once speech:<id> is unavailable (ai-dj-tts Req 10.3)", () => {
    const unavailable = new Set([dj.assetFile!, speechUnavailableKey(dj.id)]);
    expect(speechUnavailableKey("dj")).toBe("speech:dj");
    const r = resolvePlayback(schedule, dj.startMs + 1_000, unavailable);
    expect(r.status).toBe("fallback");
    expect(r.item.type).toBe("music");
    expect(r.item.startMs).toBeGreaterThanOrEqual(dj.startMs);
    expect(r.item.endMs).toBeLessThanOrEqual(dj.endMs);
  });

  it("keeps a path unavailable on later resolves once marked (Req 6.1)", () => {
    let unavailable: ReadonlySet<string> = new Set();
    unavailable = markUnavailable(unavailable, music1.assetFile!);
    const first = resolvePlayback(schedule, T0 + 10_000, unavailable);
    const later = resolvePlayback(schedule, T0 + 170_000, unavailable);
    for (const r of [first, later]) {
      expect(r.status).toBe("fallback");
      expect(r.item.assetFile).not.toBe(music1.assetFile);
    }
    expect(markUnavailable(unavailable, music1.assetFile!)).toBe(unavailable);
    expect(unavailable.has(music1.assetFile!)).toBe(true);
  });

  it("substitutes the next in-block music first and keeps the next item on time (Req 6.3, 6.4)", () => {
    const r = resolvePlayback(schedule, T0 + 10_000, new Set([music1.assetFile!]));
    expect(r.item).toMatchObject({ type: "music", assetFile: music2.assetFile, title: "B", startMs: T0 });
    // music2 (200 s) is cut to the 180 s slot it replaces.
    expect(r.item.endMs).toBe(music1.endMs);
  });

  it("falls back to an ident when no other music is available", () => {
    const r = resolvePlayback(schedule, T0 + 10_000, new Set([music1.assetFile!, music2.assetFile!]));
    expect(r.status).toBe("fallback");
    expect(r.item.type).toBe("ident");
    expect(r.item.endMs).toBeLessThanOrEqual(music1.endMs);
  });

  it("returns an error code instead of throwing for an out-of-range time (Req 6.8)", () => {
    const r = resolvePlayback(schedule, T0 - 1, new Set());
    expect(r.status).toBe("error");
    expect(r.errorCode).toBe("out-of-range");
    expect(r.item.type).toBe("silence");
  });

  it("keeps the error silence bounded for times beyond the Date range (found by Property 14)", () => {
    const r = resolvePlayback({ date: "2026-11-26", seed: 0, items: [] }, 576460752303424000, new Set());
    expect(r.status).toBe("error");
    expect(r.errorCode).toBe("invalid-time");
    expect(r.item.durationMs).toBeLessThanOrEqual(DEAD_AIR_BOUND_MS);
  });
});
