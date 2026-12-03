import { describe, expect, it } from "vitest";
import type { LicenseRow } from "../licenses/types";
import { midnightUtc, parseHhMm } from "./blocks";
import { buildSchedule } from "./build-schedule";
import { DEAD_AIR_BOUND_MS } from "./constants";
import type { BlockConfig, ScheduleInputs, SegmentRow } from "./types";

const DATE = "2026-11-26";
const cc0 = (file: string, kind: LicenseRow["kind"], title = file): LicenseRow => ({
  file,
  kind,
  title,
  artist: "Test Artist",
  license: kind === "music" ? "CC0-1.0" : "generated",
  sourceUrl: "https://example.org/cc0",
  dateAdded: "2026-11-26",
  allowed: true,
  ...(kind === "music" ? {} : { generator: "test-tone" }),
});

const IDENT = "public/audio/idents/ident.wav";
const BED = "public/audio/idents/bed.wav";

function config(window = { startHhMm: "23:00", endHhMm: "03:00" }, allowDjSlots = true): BlockConfig {
  return {
    blocks: [
      {
        blockId: "evening",
        personaId: "evening-host",
        beds: [{ file: IDENT, durationMs: 6_000 }, { file: BED, durationMs: 20_000 }],
        playlistRules: { allowDjSlots, minTrackGapForDj: 0 },
      },
      {
        blockId: "late-night",
        personaId: "late-night-host",
        window,
        beds: [{ file: IDENT, durationMs: 6_000 }],
        playlistRules: { allowDjSlots, minTrackGapForDj: 0 },
      },
    ],
  };
}

function inputs(partial: Partial<ScheduleInputs> = {}): ScheduleInputs {
  const music = ["e1", "e2", "e3"].map((n) => `public/audio/music/${n}.mp3`);
  const late = ["l1", "l2"].map((n) => `public/audio/music/${n}.mp3`);
  return {
    scheduleDate: DATE,
    seed: "test",
    playlist: {
      entries: [
        ...music.map((file, i) => ({ file, blockId: "evening" as const, durationMs: 180_000 + i * 10_000 })),
        ...late.map((file, i) => ({ file, blockId: "late-night" as const, durationMs: 200_000 + i * 15_000 })),
      ],
    },
    manifest: { version: 1, assets: [...music, ...late].map((f) => cc0(f, "music")).concat([cc0(IDENT, "ident"), cc0(BED, "sfx")]) },
    segments: { segments: [] },
    blockConfig: config(),
    ...partial,
  };
}

const segment = (over: Partial<SegmentRow>): SegmentRow => ({
  segmentId: "s",
  personaId: "late-night-host",
  kind: "hand-off",
  assetFile: "",
  text: "The lamps are low now. This is Godwoken Air after dark.",
  durationMs: 12_000,
  blockId: "late-night",
  ...over,
});

describe("buildSchedule examples", () => {
  it("fills a block with no approved music with idents, beds and bounded silence (Req 4.5)", () => {
    const base = inputs();
    const onlyLate = { entries: base.playlist.entries.filter((e) => e.blockId === "late-night") };
    const { schedule } = buildSchedule({ ...base, playlist: onlyLate });
    const evening = schedule.items.filter((it) => it.blockId === "evening");
    expect(evening.length).toBeGreaterThan(0);
    for (const it of evening) {
      expect(["ident", "bed", "silence"]).toContain(it.type);
      if (it.type === "silence") expect(it.durationMs).toBeLessThanOrEqual(DEAD_AIR_BOUND_MS);
      else expect([IDENT, BED]).toContain(it.assetFile);
    }
  });

  it("opens each late-night occurrence with the hand-off segment (Req 7.8)", () => {
    const handOff = segment({ segmentId: "handoff-1" });
    const { schedule } = buildSchedule(inputs({ segments: { segments: [handOff] } }));
    const items = schedule.items;
    const firstLate = items.findIndex((it, i) => it.blockId === "late-night" && i > 0 && items[i - 1]!.blockId === "evening");
    expect(firstLate).toBeGreaterThan(0);
    expect(items[firstLate]).toMatchObject({ type: "dj", segmentId: "handoff-1", personaId: "late-night-host", speechText: handOff.text });
    expect(items[firstLate]!.startMs).toBeGreaterThanOrEqual(midnightUtc(DATE) + parseHhMm("23:00"));
  });

  it("omits a DJ slot when no segment is valid and plays music there instead (Req 9.7)", () => {
    const invalid = [
      segment({ segmentId: "too-short", kind: "intro", blockId: "evening", personaId: "evening-host", durationMs: 4_000 }),
      segment({ segmentId: "too-long", kind: "intro", blockId: "evening", personaId: "evening-host", durationMs: 60_000 }),
      segment({ segmentId: "wrong-persona", kind: "intro", blockId: "evening", personaId: "late-night-host" }),
      segment({ segmentId: "no-audio-no-text", kind: "intro", blockId: "evening", personaId: "evening-host", text: "  " }),
    ];
    const { schedule } = buildSchedule(inputs({ segments: { segments: invalid } }));
    expect(schedule.items.some((it) => it.type === "dj")).toBe(false);
    const evening = schedule.items.filter((it) => it.blockId === "evening" && it.type !== "silence");
    expect(evening.filter((it) => it.type === "music").length).toBeGreaterThan(evening.length / 2);
  });

  it("places valid mid-block DJ slots between two music items", () => {
    const talk = segment({ segmentId: "talk", kind: "request-read", blockId: "evening", personaId: "evening-host", durationMs: 20_000 });
    const { schedule } = buildSchedule(inputs({ segments: { segments: [talk] } }));
    const items = schedule.items;
    const djs = items.map((it, i) => [it, i] as const).filter(([it]) => it.type === "dj");
    expect(djs.length).toBeGreaterThan(10);
    for (const [, i] of djs) {
      expect(items[i - 1]!.type).toBe("music");
      expect(items[i + 1]!.type).toBe("music");
    }
  });

  it("reports excluded playlist files", () => {
    const base = inputs();
    const extra = [
      { file: "public/audio/music/unlisted.mp3", blockId: "evening" as const, durationMs: 100_000 },
      { file: "public/audio/music/ccby.mp3", blockId: "evening" as const, durationMs: 100_000 },
    ];
    const manifest = { ...base.manifest, assets: [...base.manifest.assets, { ...cc0("public/audio/music/ccby.mp3", "music"), license: "CC-BY-4.0" }] };
    const result = buildSchedule({ ...base, manifest, playlist: { entries: [...base.playlist.entries, ...extra] } });
    expect(result.excluded).toEqual(["public/audio/music/unlisted.mp3", "public/audio/music/ccby.mp3"]);
  });

  it("ends each day exactly at the next midnight", () => {
    const { schedule } = buildSchedule(inputs());
    expect(schedule.items.at(-1)!.endMs).toBe(midnightUtc("2026-11-27"));
  });
});
