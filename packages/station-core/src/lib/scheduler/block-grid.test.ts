// station-template tasks 8.2 and 8.4 (Req 5.1, 5.3, 5.5): examples for normalizeBlocks and the N-block resolver, and
// regression examples for the risks the migration names: a boundary tie, a window that starts or ends at midnight,
// and the midnight carry-over, each against the frozen two-block oracle or the grid's own rules.
import { describe, expect, it } from "vitest";
import type { LicenseRow } from "../licenses/types";
import { blockIdsOf, handOffBlockIds, isBlockGrid, normalizeBlocks } from "./block-grid";
import { blockAt, midnightUtc, resolveBlockIntervals } from "./blocks";
import { buildSchedule } from "./build-schedule";
import { LATE_NIGHT_OVERRUN_MS } from "./constants";
import { legacyBuildSchedule, legacyResolveBlockIntervals } from "./testing/block-grid-legacy";
import type { BlockConfig, BlockDefinition, ScheduleInputs, ScheduleItem } from "./types";

const DATE = "2026-11-26";
const at = (hhmm: string, date = DATE) => Date.parse(`${date}T${hhmm}:00Z`);
const block = (blockId: string, extra: Partial<BlockDefinition> = {}): BlockDefinition => ({
  blockId,
  personaId: `${blockId}-host`,
  beds: [{ file: `public/audio/idents/${blockId}.wav`, durationMs: 30_000 }],
  playlistRules: { allowDjSlots: true },
  ...extra,
});
const legacy = (startHhMm: string, endHhMm: string, lateNightOverrunMs?: number): BlockConfig => ({
  blocks: [block("evening"), block("late-night", { window: { startHhMm, endHhMm } })],
  ...(lateNightOverrunMs !== undefined ? { lateNightOverrunMs } : {}),
});

const row = (file: string, kind: LicenseRow["kind"]): LicenseRow => ({
  file,
  kind,
  title: file.split("/").pop()!,
  artist: "Station Band",
  license: kind === "music" ? "CC0-1.0" : "generated",
  ...(kind === "music" ? {} : { generator: "test-tone" }),
  sourceUrl: "https://example.org/cc0",
  dateAdded: "2026-12-01",
  allowed: true,
});

/** A day of inputs: two tracks per block (3 and 4 minutes), an ident per block, and the given segments. */
function inputsFor(blockConfig: BlockConfig, extra: Partial<ScheduleInputs> = {}): ScheduleInputs {
  const ids = [...new Set(blockConfig.blocks.map((b) => b.blockId))];
  const music = ids.flatMap((id) => [`public/audio/music/${id}-a.mp3`, `public/audio/music/${id}-b.mp3`]);
  return {
    scheduleDate: DATE,
    seed: "grid",
    playlist: { entries: ids.flatMap((id) => [{ file: `public/audio/music/${id}-a.mp3`, blockId: id, durationMs: 180_000 }, { file: `public/audio/music/${id}-b.mp3`, blockId: id, durationMs: 240_000 }]) },
    manifest: { version: 1, assets: [...music.map((f) => row(f, "music")), ...ids.map((id) => row(`public/audio/idents/${id}.wav`, "ident"))] },
    segments: { segments: [] },
    blockConfig,
    ...extra,
  };
}

describe("normalizeBlocks", () => {
  it("gives a grid the windows [start, next start) in config order, the latest start wrapping past midnight", () => {
    const grid = normalizeBlocks({ blocks: [block("night", { start: "22:00", handOffIn: true, overrunMs: 120_000 }), block("morning", { start: "06:00" }), block("noon", { start: "12:00" })] });
    expect(grid.blocks.map((b) => [b.blockId, b.window, b.spanMs / 3_600_000, b.handOffIn, b.overrunMs])).toEqual([
      ["night", { startHhMm: "22:00", endHhMm: "06:00" }, 8, true, 120_000],
      ["morning", { startHhMm: "06:00", endHhMm: "12:00" }, 6, false, undefined],
      ["noon", { startHhMm: "12:00", endHhMm: "22:00" }, 10, false, undefined],
    ]);
    expect(normalizeBlocks(grid)).toEqual(grid);
  });

  it("runs a one-block grid all day as one interval", () => {
    const iv = resolveBlockIntervals(DATE, { blocks: [block("all-day", { start: "05:30" })] });
    expect(iv).toEqual([{ blockId: "all-day", startMs: midnightUtc(DATE) - 86_400_000, endMs: midnightUtc(DATE) + 2 * 86_400_000 }]);
  });

  it("keeps the legacy late-night window, gives evening the complement and the late-night block the overrun", () => {
    const n = normalizeBlocks(legacy("23:00", "03:00"));
    expect(n.blocks.map((b) => [b.blockId, b.start, b.window, b.handOffIn, b.overrunMs])).toEqual([
      ["evening", "03:00", { startHhMm: "03:00", endHhMm: "23:00" }, false, undefined],
      ["late-night", "23:00", { startHhMm: "23:00", endHhMm: "03:00" }, true, LATE_NIGHT_OVERRUN_MS],
    ]);
    expect(normalizeBlocks(legacy("23:00", "03:00", 90_000)).blocks[1]!.overrunMs).toBe(90_000);
    expect(normalizeBlocks(n)).toEqual(n);
    expect(isBlockGrid(legacy("23:00", "03:00"))).toBe(false);
    expect(isBlockGrid(n)).toBe(true);
  });

  it("runs evening all day when the legacy late-night window is empty or missing", () => {
    for (const cfg of [legacy("02:00", "02:00"), { blocks: [block("evening")] }]) {
      const iv = resolveBlockIntervals(DATE, cfg);
      expect(iv.map((x) => x.blockId)).toEqual(["evening"]);
      expect(iv).toEqual(legacyResolveBlockIntervals(DATE, cfg));
    }
  });

  it("puts the first of two blocks with the same start on air and never the other", () => {
    const n = normalizeBlocks({ blocks: [block("a", { start: "06:00" }), block("b", { start: "18:00" }), block("c", { start: "06:00" })] });
    expect(n.blocks.map((b) => [b.blockId, b.spanMs / 3_600_000])).toEqual([["a", 12], ["b", 12], ["c", 0]]);
    expect(new Set(resolveBlockIntervals(DATE, n).map((x) => x.blockId))).toEqual(new Set(["a", "b"]));
  });

  it("throws on a start that is not HH:MM, as the two-block engine did on a bad window", () => {
    expect(() => normalizeBlocks({ blocks: [block("a", { start: "24:00" })] })).toThrow(/invalid HH:MM "24:00"/);
    expect(() => resolveBlockIntervals(DATE, legacy("23:00", "3:00"))).toThrow(/invalid HH:MM/);
  });

  it("names the hand-off blocks and the block ids without reading any time", () => {
    expect([...handOffBlockIds({ blocks: [block("a", { start: "nonsense", handOffIn: true }), block("b", { start: "10:00" })] })]).toEqual(["a"]);
    expect([...handOffBlockIds(legacy("bad", "worse"))]).toEqual(["late-night"]);
    expect([...handOffBlockIds({ blocks: [block("evening")] })]).toEqual([]);
    expect(blockIdsOf({ blocks: [block("x", { start: "01:00" }), block("y", { start: "02:00" }), block("x", { start: "03:00" })] })).toEqual(["x", "y"]);
    expect(blockIdsOf({ blocks: [block("late-night", { window: { startHhMm: "23:00", endHhMm: "03:00" } })] })).toEqual(["evening", "late-night"]);
  });
});

describe("the N-block engine against the two-block oracle (regression examples)", () => {
  for (const [startHhMm, endHhMm] of [["00:00", "03:00"], ["21:00", "00:00"], ["23:59", "00:01"], ["12:00", "11:59"]] as const) {
    it(`a late-night window ${startHhMm} to ${endHhMm} gives the same intervals and the same day`, () => {
      const cfg = legacy(startHhMm, endHhMm, 300_000);
      expect(resolveBlockIntervals(DATE, cfg)).toEqual(legacyResolveBlockIntervals(DATE, cfg));
      const inputs = inputsFor(cfg);
      expect(buildSchedule(inputs)).toEqual(legacyBuildSchedule(inputs));
    });
  }

  it("a carry-over that ends exactly at the late-night start opens late-night there, as the oracle does", () => {
    const cfg = legacy("00:05", "03:00");
    const carry: ScheduleItem = { id: "carry", type: "music", assetFile: "public/audio/music/evening-a.mp3", startMs: at("23:58", "2026-11-25"), durationMs: 420_000, endMs: at("00:05"), blockId: "evening", personaId: "evening-host" };
    const inputs = inputsFor(cfg, { carryOverItem: carry });
    const built = buildSchedule(inputs);
    expect(built).toEqual(legacyBuildSchedule(inputs));
    expect(built.schedule.items[0]).toMatchObject({ startMs: at("00:05"), blockId: "late-night" });
  });
});

describe("the N-block engine on a grid", () => {
  const grid: BlockConfig = { blocks: [block("dawn", { start: "05:00", overrunMs: 0 }), block("day", { start: "09:00" }), block("dusk", { start: "18:00", overrunMs: 60_000 }), block("night", { start: "23:30" })] };

  it("starts each block's first item at the first item boundary at or after its start, within the previous block's overrun", () => {
    const { items } = buildSchedule(inputsFor(grid)).schedule;
    const firstOf = (id: string, from: number) => items.find((x) => x.blockId === id && x.startMs >= from)!;
    // dawn has overrunMs 0: nothing of dawn runs past 09:00, so day starts exactly there (a boundary tie).
    expect(firstOf("day", at("05:00")).startMs).toBe(at("09:00"));
    expect(items.filter((x) => x.blockId === "dawn").every((x) => x.endMs <= at("09:00"))).toBe(true);
    // day overruns by at most its longest track (4 minutes); dusk by at most its 60 s overrunMs.
    expect(firstOf("dusk", at("09:00")).startMs).toBeLessThanOrEqual(at("18:00") + 240_000);
    expect(firstOf("night", at("18:00")).startMs).toBeLessThanOrEqual(at("23:30") + 60_000);
    for (const it of items) expect(it.blockId).toBe(blockAt(it.startMs, resolveBlockIntervals(DATE, grid)));
  });

  it("keeps the wrapping night block across midnight with a carry-over from the previous day", () => {
    const carry: ScheduleItem = { id: "carry", type: "music", assetFile: "public/audio/music/night-b.mp3", startMs: at("23:58", "2026-11-25"), durationMs: 240_000, endMs: at("00:02"), blockId: "night", personaId: "night-host" };
    const { items } = buildSchedule(inputsFor(grid, { carryOverItem: carry })).schedule;
    expect(items[0]).toMatchObject({ startMs: at("00:02"), blockId: "night", personaId: "night-host" });
    expect(items.find((x) => x.blockId === "dawn")!.startMs).toBeGreaterThanOrEqual(at("05:00"));
    expect(items[items.length - 1]!.endMs).toBe(at("00:00", "2026-11-27"));
  });
});
