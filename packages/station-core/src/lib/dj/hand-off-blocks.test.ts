// station-template task 8.6 (Req 6.2, 7.5): the late-night hand-off generalises to every block with handOffIn. On a
// grid with two hand-off blocks, checkPersonas asks each block's persona for a hand-off line, the Segment_Plan plans a
// hand-off for both, the schedule opens every occurrence of both with it, and the Request_Selector keeps both opening
// slots free; the legacy late-night rules are unchanged.
import { describe, expect, it } from "vitest";
import { indexManifest } from "../licenses/index-manifest";
import type { LicenseRow } from "../licenses/types";
import { selectRequests, isHandOffSlot } from "../requests/selector";
import { handOffBlockIds } from "../scheduler/block-grid";
import { buildSchedule } from "../scheduler/build-schedule";
import type { BlockConfig, BlockDefinition, SegmentRow } from "../scheduler/types";
import { checkPersonas, personaFileName } from "./persona";
import { buildSegmentPlan, PLAN_COUNTS } from "./segment-plan";
import { blockConfigWith, personaJson, testRules, WORDS } from "./testing/arbitraries";
import type { Persona } from "./types";

const DATE = "2026-11-26";
const at = (hhmm: string) => Date.parse(`${DATE}T${hhmm}:00Z`);
const IDENT = "public/audio/idents/grid-ident.wav";

const block = (blockId: string, start: string, extra: Partial<BlockDefinition> = {}): BlockDefinition => ({
  blockId,
  personaId: `${blockId}-host`,
  start,
  beds: [{ file: IDENT, durationMs: 30_000 }],
  playlistRules: { allowDjSlots: true, minTrackGapForDj: 1 },
  ...extra,
});

/** Two hand-off blocks (eve 18:00, vigil 01:00) and a plain day block (09:00); eve never runs past its end. */
const GRID: BlockConfig = {
  blocks: [
    block("eve", "18:00", { handOffIn: true, overrunMs: 0 }),
    block("vigil", "01:00", { handOffIn: true, playlistRules: { allowDjSlots: true, minTrackGapForDj: 0 } }),
    block("day", "09:00"),
  ],
};

const persona = (blockId: string, handOff = true): Persona =>
  personaJson(
    { personaId: `${blockId}-host`, blockId, maxWords: 60, lineWords: { intro: [24], "back-announce": [24], "station-ident": [24], ...(handOff ? { "hand-off": [24] } : {}) } },
    WORDS,
  );
const PERSONAS = [persona("eve"), persona("vigil"), persona("day", false)];

const row = (file: string, kind: LicenseRow["kind"], title: string): LicenseRow => ({
  file,
  kind,
  title,
  artist: "Station Band",
  license: kind === "music" ? "CC0-1.0" : "generated",
  ...(kind === "music" ? {} : { generator: "test-tone" }),
  sourceUrl: "https://example.org/cc0",
  dateAdded: "2026-12-01",
  allowed: true,
});
const track = (blockId: string, n: number) => `public/audio/music/${blockId}-${n}.wav`;
const manifest = {
  version: 1,
  assets: [row(IDENT, "ident", "Ident"), ...["eve", "vigil", "day"].flatMap((b) => [row(track(b, 1), "music", `${b} Hymn`), row(track(b, 2), "music", `${b} Air`)])],
};
const playlist = { entries: ["eve", "vigil", "day"].flatMap((b) => [{ file: track(b, 1), blockId: b, durationMs: 150_000 }, { file: track(b, 2), blockId: b, durationMs: 210_000 }]) };
const segment = (blockId: string, kind: string, n: number): SegmentRow => ({
  segmentId: `${blockId}-host-${kind}-0${n}`,
  personaId: `${blockId}-host`,
  kind,
  assetFile: "",
  text: `The ${blockId} host, ${kind} ${n}.`,
  durationMs: 20_000,
  blockId,
});
const SEGMENTS = [segment("eve", "hand-off", 1), segment("vigil", "hand-off", 1), segment("eve", "intro", 1), segment("day", "intro", 1), segment("day", "station-ident", 1)];

describe("checkPersonas on hand-off blocks", () => {
  it("passes when the persona of every handOffIn block has a hand-off line", () => {
    expect(checkPersonas(PERSONAS, GRID)).toEqual([]);
  });

  it("names each handOffIn block whose persona has no hand-off line, once per persona", () => {
    const errors = checkPersonas([persona("eve", false), persona("vigil", false), persona("day", false)], GRID);
    expect(errors.map((e) => [e.file, e.field, e.code, e.message])).toEqual([
      [personaFileName("eve-host"), "fallbackLines.hand-off", "missing-fallback-kind", "content/personas/eve-host.json fallbackLines.hand-off: the eve persona needs a hand-off line"],
      [personaFileName("vigil-host"), "fallbackLines.hand-off", "missing-fallback-kind", "content/personas/vigil-host.json fallbackLines.hand-off: the vigil persona needs a hand-off line"],
    ]);
    const shared: BlockConfig = { blocks: GRID.blocks.map((b) => ({ ...b, personaId: b.blockId === "day" ? "day-host" : "eve-host" })) };
    expect(checkPersonas([persona("eve", false), persona("day", false)], shared).filter((e) => e.code === "missing-fallback-kind")).toHaveLength(1);
  });

  it("asks nothing of a block without handOffIn, and keeps the legacy late-night rule and message", () => {
    expect(checkPersonas([persona("eve"), persona("vigil"), persona("day", false)], GRID).some((e) => e.file === personaFileName("day-host"))).toBe(false);
    const legacy = blockConfigWith({ startHhMm: "23:00", endHhMm: "03:00" });
    const late = { ...persona("late-night", false), personaId: "late-night-host" };
    expect(checkPersonas([{ ...persona("evening"), personaId: "evening-host" }, late], legacy).map((e) => e.message)).toEqual([
      "content/personas/late-night-host.json fallbackLines.hand-off: the late-night persona needs a hand-off line",
    ]);
  });
});

describe("a grid with two hand-off blocks", () => {
  it("plans a hand-off for each handOffIn block and none elsewhere", () => {
    const plan = buildSegmentPlan({ personas: PERSONAS, blockConfig: GRID, playlist, licenses: indexManifest(manifest), seed: "grid" });
    const handOffs = plan.filter((i) => i.kind === "hand-off").map((i) => [i.blockId, i.personaId]);
    expect(handOffs).toEqual([
      ...Array.from({ length: PLAN_COUNTS["hand-off"] }, () => ["eve", "eve-host"]),
      ...Array.from({ length: PLAN_COUNTS["hand-off"] }, () => ["vigil", "vigil-host"]),
    ]);
    expect(plan.some((i) => i.blockId === "day" && i.kind === "intro")).toBe(true);
  });

  it("opens every occurrence of both blocks with its hand-off, and the selector keeps the slot after it free", () => {
    const base = { scheduleDate: DATE, seed: "grid", playlist, manifest, segments: { segments: SEGMENTS }, blockConfig: GRID };
    const { items } = buildSchedule(base).schedule;
    const opens = items.flatMap((it, i) => (i > 0 && items[i - 1]!.blockId !== it.blockId ? [[it.blockId, it.type, it.segmentId]] : []));
    expect(opens).toEqual([
      ["vigil", "dj", "vigil-host-hand-off-01"],
      ["day", "dj", "day-host-intro-01"],
      ["eve", "dj", "eve-host-hand-off-01"],
    ]);
    // The day starts inside eve's 18:00 to 01:00 window: that occurrence opened yesterday, so no hand-off at midnight.
    expect(items[0]).toMatchObject({ startMs: at("00:00"), blockId: "eve" });
    expect(items[0]!.type).not.toBe("dj");

    const handOffBlocks = handOffBlockIds(GRID);
    const firstMusicAfter = (segmentId: string) => items.findIndex((it, i) => it.type === "music" && items.slice(0, i).some((x) => x.segmentId === segmentId));
    const vigilSlot = firstMusicAfter("vigil-host-hand-off-01");
    const eveSlot = firstMusicAfter("eve-host-hand-off-01");
    const daySlot = firstMusicAfter("day-host-intro-01");
    expect([vigilSlot, eveSlot].map((i) => isHandOffSlot(items, i, handOffBlocks))).toEqual([true, true]);
    expect(isHandOffSlot(items, daySlot, handOffBlocks)).toBe(false);
    // The two-block default protects only the late-night block.
    expect(isHandOffSlot(items, vigilSlot)).toBe(false);

    // A request for a vigil track, due as vigil opens, skips the hand-off sequence and takes the next vigil track.
    const sel = selectRequests({
      personas: PERSONAS,
      blockConfig: GRID,
      playlist,
      licenses: indexManifest(manifest),
      rules: testRules(),
      active: [{ requestId: "vigil-req", listenerKey: "l", networkKey: "n", trackFile: track("vigil", 1), displayName: "Ada", dedication: "", submittedMs: at("00:57") }],
      airLog: { assignments: [] },
      baseSchedule: { date: DATE, seed: "grid", items },
      stationTime: at("00:57"),
    });
    expect(sel.rejections).toEqual([]);
    expect(sel.assignments).toHaveLength(1);
    const aired = sel.assignments[0]!;
    expect(aired.blockId).toBe("vigil");
    expect(aired.airedMs).toBeGreaterThan(items[vigilSlot]!.startMs);
    expect(items.findIndex((it) => it.startMs === aired.airedMs)).toBe(items.findIndex((it, i) => i > vigilSlot && it.type === "music"));
  });
});
