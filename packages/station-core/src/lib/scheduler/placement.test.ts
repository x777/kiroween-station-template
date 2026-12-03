// station-template task 9.17 (Req 6.2, 6.3, 6.5): the scheduler places each DJ item by its kind's placement: the blocks
// it names, atBlockStart, betweenTracks and minTrackGap. Without segment types the base engine's rules hold.
import { describe, expect, it } from "vitest";
import type { LicenseRow } from "../licenses/types";
import { buildSchedule } from "./build-schedule";
import { basePlacement, placementIn } from "./placement";
import type { BlockConfig, BlockDefinition, ScheduleItem, SegmentKindRule, SegmentRow } from "./types";

const block = (blockId: string, start: string, segmentKinds?: string[], extra: Partial<BlockDefinition> = {}): BlockDefinition => ({
  blockId,
  personaId: "host",
  start,
  beds: [],
  playlistRules: { allowDjSlots: true, minTrackGapForDj: 1 },
  ...(segmentKinds ? { segmentKinds } : {}),
  ...extra,
});

const track = (blockId: string) => `public/audio/music/${blockId}.wav`;
const musicRow = (blockId: string): LicenseRow => ({
  file: track(blockId), kind: "music", title: blockId, artist: "Band", license: "CC0-1.0", sourceUrl: "https://example.org/cc0", dateAdded: "2026-12-01", allowed: true,
});
const segment = (blockId: string, kind: string, durationMs = 20_000): SegmentRow => ({
  segmentId: `${blockId}-${kind}-${durationMs}`, personaId: "host", kind, assetFile: "", text: `${kind} for ${blockId}`, durationMs, blockId,
});

/** One day of two blocks, "day" from 06:00 and "night" from 18:00, with the given kinds and segments. */
function dayOf(segmentTypes: SegmentKindRule[] | undefined, segments: SegmentRow[], blocks?: BlockDefinition[]): { items: ScheduleItem[]; kindOf: (it: ScheduleItem) => string | undefined } {
  const blockConfig: BlockConfig = { blocks: blocks ?? [block("day", "06:00"), block("night", "18:00")], ...(segmentTypes ? { segmentTypes } : {}) };
  const ids = blockConfig.blocks.map((b) => b.blockId);
  const { items } = buildSchedule({
    scheduleDate: "2026-11-26",
    seed: "placement",
    playlist: { entries: ids.map((blockId) => ({ file: track(blockId), blockId, durationMs: 120_000 })) },
    manifest: { version: 1, assets: ids.map(musicRow) },
    segments: { segments },
    blockConfig,
  }).schedule;
  const kinds = new Map(segments.map((s) => [s.segmentId, s.kind] as const));
  return { items, kindOf: (it) => (it.segmentId === undefined ? undefined : kinds.get(it.segmentId)) };
}

describe("placementIn", () => {
  it("keeps the base rules for a config without segment types", () => {
    const place = placementIn({ blocks: [] }, block("day", "06:00", ["tip"]));
    expect(place).toBe(basePlacement);
    expect([place("hand-off"), place("intro"), place("anything")].map((p) => [p?.opens, p?.between])).toEqual([[true, false], [true, true], [false, true]]);
  });

  it("airs a kind only where it is declared, named, listed by the block and placeable", () => {
    const types: SegmentKindRule[] = [
      { kind: "tip", placement: { blocks: ["day"], betweenTracks: true, minTrackGap: 3 } },
      { kind: "shout-out", placement: { betweenTracks: true } },
      { kind: "nowhere", placement: {} },
      { kind: "hand-off", placement: { atBlockStart: true, betweenTracks: true } },
    ];
    const day = placementIn({ blocks: [], segmentTypes: types }, block("day", "06:00", ["tip", "nowhere", "hand-off", "undeclared"]));
    expect(day("tip")).toEqual({ opens: false, between: true, minTrackGap: 3 });
    expect(day("hand-off")).toEqual({ opens: true, between: false, minTrackGap: 0 });
    expect([day("shout-out"), day("nowhere"), day("undeclared")]).toEqual([undefined, undefined, undefined]);
    expect(placementIn({ blocks: [], segmentTypes: types }, block("night", "18:00"))("tip")).toBeUndefined();
  });
});

describe("buildSchedule with segment types", () => {
  const both = (kind: string) => [segment("day", kind), segment("night", kind)];

  it("airs a kind only in the blocks its placement names", () => {
    const { items, kindOf } = dayOf([{ kind: "tip", placement: { blocks: ["day"], betweenTracks: true } }], both("tip"));
    const tips = items.filter((it) => kindOf(it) === "tip");
    expect(tips.length).toBeGreaterThan(0);
    expect(new Set(tips.map((it) => it.blockId))).toEqual(new Set(["day"]));
  });

  it("opens a block only with a kind placed at the block start, and never uses it between tracks otherwise", () => {
    const { items, kindOf } = dayOf([{ kind: "welcome", placement: { atBlockStart: true } }], both("welcome"));
    const at = items.flatMap((it, i) => (kindOf(it) === "welcome" ? [i] : []));
    expect(at).toHaveLength(2);
    for (const i of at) expect(items[i - 1]!.blockId).not.toBe(items[i]!.blockId);
  });

  it("keeps minTrackGap music items between two segments of the kind", () => {
    const { items, kindOf } = dayOf([{ kind: "tip", placement: { betweenTracks: true, minTrackGap: 5 } }], both("tip"));
    let music = Infinity;
    let seen = 0;
    for (const it of items) {
      if (it.type === "music") music++;
      if (kindOf(it) !== "tip") continue;
      expect(music).toBeGreaterThanOrEqual(5);
      music = 0;
      seen++;
    }
    expect(seen).toBeGreaterThan(5);
  });

  it("never airs an undeclared kind or a segment outside the 8 to 45 second bounds", () => {
    const segments = [segment("day", "tip", 7_999), segment("day", "tip", 45_001), segment("day", "jingle"), segment("day", "tip", 8_000), segment("day", "tip", 45_000)];
    const { items } = dayOf([{ kind: "tip", placement: { betweenTracks: true } }], segments);
    expect(new Set(items.filter((it) => it.type === "dj").map((it) => it.durationMs))).toEqual(new Set([8_000, 45_000]));
  });
});
