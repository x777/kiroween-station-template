import { describe, expect, it } from "vitest";
import type { NowPlaying, ScheduleItem } from "../scheduler/types";
import { loadRadioContent } from "../../test/radio-content";
import { LEGACY_TEXT_CONTEXT } from "../../test/legacy-station";
import { itemText, nowPlayingText, offAirLine } from "./now-playing-text";

const { personaNames } = loadRadioContent();
const ctx = { ...LEGACY_TEXT_CONTEXT, personaNames };
const base = { startMs: 0, durationMs: 1000, endMs: 1000 };
const item = (over: Partial<ScheduleItem>): ScheduleItem => ({ id: "2026-11-26#4", type: "music", blockId: "evening", personaId: "evening-host", ...base, ...over });
const np = (it: ScheduleItem): NowPlaying => ({ item: it, offsetMs: 0, blockId: it.blockId, ...(it.personaId ? { personaId: it.personaId } : {}), status: "ok" });

describe("now-playing text examples (Req 6.3 to 6.8, 1.8)", () => {
  it("music with title and artist", () => {
    expect(itemText(item({ title: "Lanterns at Dusk", artist: "The Hollow Choir" }), ctx).primary).toBe("Lanterns at Dusk — The Hollow Choir");
  });
  it("music missing title or artist", () => {
    expect(itemText(item({ artist: "The Hollow Choir" }), ctx).primary).toBe("A record from the station library — The Hollow Choir");
    expect(itemText(item({ title: "Lanterns at Dusk", artist: "" }), ctx).primary).toBe("Lanterns at Dusk");
  });
  it("dj items name the persona from content/personas", () => {
    expect(itemText(item({ type: "dj" }), ctx).primary).toBe("Mara Vell on the mic");
    expect(itemText(item({ type: "dj", blockId: "late-night", personaId: "late-night-host" }), ctx).primary).toBe("The Night Clerk on the mic");
  });
  it("request reads add the stored read text", () => {
    const t = itemText(item({ type: "dj", segmentId: "request-abc", speechText: "A request just came in from Moth." }), ctx);
    expect(t).toEqual({ primary: "Mara Vell on the mic", secondary: "A request just came in from Moth." });
  });
  it("ident and bed", () => {
    expect(itemText(item({ type: "ident" }), ctx).primary).toBe("Godwoken Air, station break");
    expect(itemText(item({ type: "bed" }), ctx).primary).toBe("Godwoken Air, station break");
  });
  it("silence uses the previous item", () => {
    const prev = item({ title: "Lanterns at Dusk", artist: "The Hollow Choir" });
    expect(itemText(item({ type: "silence" }), ctx, prev).primary).toBe("Lanterns at Dusk — The Hollow Choir fading out");
    expect(itemText(item({ type: "silence" }), ctx).primary).toBe("Godwoken Air fading out");
  });
  it("off-air line names the block and the host", () => {
    expect(offAirLine(np(item({ blockId: "late-night", personaId: "late-night-host" })), ctx)).toBe("Now on Godwoken Air: the late-night show with The Night Clerk.");
    expect(nowPlayingText("joining", undefined, undefined, ctx).primary).toBe("Joining the broadcast…");
  });
});
