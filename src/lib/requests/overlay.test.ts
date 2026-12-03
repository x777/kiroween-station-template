import { describe, expect, it } from "vitest";
import { resolvePlayback } from "@station/core/lib/scheduler/resolve-playback";
import { speechUnavailableKey } from "@station/core/lib/scheduler/unavailable";
import { applyAirLog } from "./overlay";
import { DEAD_AIR_BOUND_MS } from "./constants";
import { IDENT, START, TRACK_A, TRACK_MS, baseSchedule, blockConfig, licenses, overlayCtx } from "./testing/fixtures";
import type { AirAssignment } from "./types";

const SLOT = START + 5 * 120_000;
const assignment = (over: Partial<AirAssignment> = {}): AirAssignment => ({
  requestId: "req1",
  airedMs: SLOT,
  blockId: "evening",
  personaId: "evening-host",
  readText: "A request just came in from Ada. Here is Lantern Waltz.",
  readDurationMs: 10_000,
  trackFile: TRACK_A,
  assignedMs: START,
  ...over,
});

describe("applyAirLog (Req 7.3, 7.8)", () => {
  it("puts the request read at the Aired_Time, then the track, then legal fill up to the next base item", () => {
    const base = baseSchedule();
    const out = applyAirLog(base, { assignments: [assignment()] }, overlayCtx).items;
    const i = out.findIndex((it) => it.startMs === SLOT);
    expect(out.slice(0, i)).toEqual(base.items.slice(0, 5));
    expect(out[i]).toMatchObject({
      type: "dj",
      segmentId: "request-req1",
      speechText: assignment().readText,
      startMs: SLOT,
      durationMs: 10_000,
      blockId: "evening",
      personaId: "evening-host",
    });
    expect(out[i]!.assetFile).toBeUndefined();
    expect(out[i + 1]).toMatchObject({ type: "music", assetFile: TRACK_A, startMs: SLOT + 10_000, durationMs: TRACK_MS, title: "Lantern Waltz", artist: "Lantern Waltz Ensemble" });
    const resume = out.findIndex((it) => it.id === base.items[6]!.id);
    const fill = out.slice(i + 2, resume);
    expect(fill.every((f) => (f.type === "ident" && f.assetFile === IDENT) || (f.type === "silence" && f.durationMs <= DEAD_AIR_BOUND_MS))).toBe(true);
    expect(out[resume]).toEqual(base.items[6]);
    expect(out.slice(resume)).toEqual(base.items.slice(6));
  });

  it.each<[string, Partial<AirAssignment>, boolean]>([
    ["a track that is not a Catalog_Track", { trackFile: "public/audio/music/unknown.wav" }, false],
    ["a track whose license row is not allowed on this client", { trackFile: "public/audio/music/req-b.wav" }, true],
    ["an Aired_Time that is not a music start", { airedMs: SLOT + 1 }, false],
  ])("skips %s and keeps the base items", (_label, over, withoutB) => {
    const base = baseSchedule();
    const ctx = { ...overlayCtx, licenses: withoutB ? noB() : licenses };
    expect(applyAirLog(base, { assignments: [assignment(over)] }, ctx).items).toEqual(base.items);
  });
});

function noB() {
  return { ...licenses, isApproved: (f: string, k: Parameters<typeof licenses.isApproved>[1]) => !f.endsWith("req-b.wav") && licenses.isApproved(f, k) };
}

describe("request read through the real Playback_Resolver (Req 8.1, 8.3)", () => {
  const onAir = applyAirLog(baseSchedule(), { assignments: [assignment()] }, overlayCtx);
  const ctx = { licenses, blockConfig };
  const read = onAir.items.find((it) => it.segmentId === "request-req1")!;

  it("resolves the request-read item to speech-fallback with its stored text", () => {
    const np = resolvePlayback(onAir, SLOT + 3000, new Set(), ctx);
    expect(np.status).toBe("speech-fallback");
    expect(np.speechText).toBe(assignment().readText);
  });

  it("tiles a legal fallback when speech is unavailable, and the requested track keeps its start", () => {
    const np = resolvePlayback(onAir, SLOT + 3000, new Set([speechUnavailableKey(read.id)]), ctx);
    expect(np.status).toBe("fallback");
    expect(np.item.endMs).toBeLessThanOrEqual(read.endMs);
    const track = resolvePlayback(onAir, read.endMs, new Set([speechUnavailableKey(read.id)]), ctx);
    expect(track.status).toBe("ok");
    expect(track.item).toMatchObject({ assetFile: TRACK_A, startMs: SLOT + 10_000 });
  });
});
