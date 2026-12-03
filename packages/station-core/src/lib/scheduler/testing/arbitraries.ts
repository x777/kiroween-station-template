// Shared fast-check generators for broadcast-engine property tests (Req 10.4).
import fc from "fast-check";
import type { LicenseRow } from "../../licenses/types";
import { DAY_MS, midnightUtc, utcDateOf } from "../blocks";
import type {
  BedEntry,
  BlockConfig,
  LegacyBlockId,
  PlaylistEntry,
  Schedule,
  ScheduleInputs,
  ScheduleItem,
  SegmentRow,
} from "../types";

/** Persona of each legacy block; indexing with any other block id gives undefined. */
export const PERSONA: Readonly<Record<LegacyBlockId, string>> & Readonly<Record<string, string>> = { evening: "evening-host", "late-night": "late-night-host" };

/** How a generated music entry relates to the license manifest. */
export type MusicStatus = "approved" | "missing" | "disallowed" | "non-cc0" | "wrong-kind";

const FIRST_DAY = Date.UTC(2026, 0, 1);

export const arbDate = fc.integer({ min: 0, max: 729 }).map((d) => utcDateOf(FIRST_DAY + d * DAY_MS));
export const arbSeed = fc.oneof(fc.string({ maxLength: 8 }), fc.nat());
const arbBlockId = fc.constantFrom<LegacyBlockId>("evening", "late-night");
const arbHhMm = fc
  .record({ h: fc.integer({ min: 0, max: 23 }), m: fc.constantFrom(0, 15, 30, 45) })
  .map(({ h, m }) => `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);

const row = (file: string, kind: LicenseRow["kind"], license: string, allowed: boolean, title: string): LicenseRow => ({
  file,
  kind,
  title,
  artist: `Artist of ${title}`,
  license,
  sourceUrl: "https://example.org/cc0",
  dateAdded: "2026-11-26",
  allowed,
  ...(license === "generated" ? { generator: "test-tone" } : {}),
});

const arbMusic = fc.record({
  status: fc.constantFrom<MusicStatus>("approved", "approved", "approved", "missing", "disallowed", "non-cc0", "wrong-kind"),
  blockId: arbBlockId,
  durationMs: fc.integer({ min: 60_000, max: 360_000 }),
  weight: fc.option(fc.integer({ min: 1, max: 5 }), { nil: undefined }),
});

const arbBed = fc.record({
  kind: fc.constantFrom<"ident" | "sfx">("ident", "sfx"),
  license: fc.constantFrom("CC0-1.0", "generated"),
  durationMs: fc.integer({ min: 15_000, max: 60_000 }),
  allowed: fc.boolean(),
});

const arbSegment = fc.record({
  blockId: arbBlockId,
  personaMatches: fc.boolean(),
  kind: fc.constantFrom("hand-off", "intro", "request-read", "station-ident"),
  durationMs: fc.integer({ min: 2_000, max: 60_000 }),
  audio: fc.constantFrom<"approved" | "missing" | "none">("approved", "missing", "none"),
  hasText: fc.boolean(),
});

/** A playlist entry of the legacy generators: it names one of the two legacy blocks. */
export type LegacyPlaylistEntry = PlaylistEntry & { blockId: LegacyBlockId };

/** Schedule inputs in the legacy two-block shape, as arbScheduleInputs builds them. */
export interface LegacyScheduleInputs extends ScheduleInputs {
  playlist: { entries: LegacyPlaylistEntry[] };
}

export interface GeneratedInputs {
  inputs: LegacyScheduleInputs;
  /** Playlist files the scheduler must exclude, by reason. */
  unapprovedFiles: string[];
}

export const arbScheduleInputs: fc.Arbitrary<GeneratedInputs> = fc
  .record({
    date: arbDate,
    seed: arbSeed,
    music: fc.array(arbMusic, { maxLength: 8 }),
    beds: fc.record({
      evening: fc.array(arbBed, { minLength: 0, maxLength: 3 }),
      "late-night": fc.array(arbBed, { minLength: 0, maxLength: 3 }),
    }),
    segments: fc.array(arbSegment, { maxLength: 8 }),
    window: fc.record({ startHhMm: arbHhMm, endHhMm: arbHhMm }).filter((w) => w.startHhMm !== w.endHhMm),
    allowDj: fc.record({ evening: fc.boolean(), "late-night": fc.boolean() }),
    minGap: fc.option(fc.integer({ min: 0, max: 3 }), { nil: undefined }),
    overrun: fc.option(fc.integer({ min: 30_000, max: 900_000 }), { nil: undefined }),
    carry: fc.oneof(
      { arbitrary: fc.constant(undefined), weight: 2 },
      {
        arbitrary: fc.record({
          before: fc.integer({ min: 1, max: 400_000 }),
          after: fc.integer({ min: 1, max: 600_000 }),
          block: arbBlockId,
        }),
        weight: 1,
      },
    ),
  })
  .map((g) => {
    const assets: LicenseRow[] = [];
    const entries: LegacyPlaylistEntry[] = [];
    const unapprovedFiles: string[] = [];

    g.music.forEach((m, i) => {
      const file = `public/audio/music/t${i}-${m.status}.mp3`;
      entries.push({ file, blockId: m.blockId, durationMs: m.durationMs, ...(m.weight ? { rotationWeight: m.weight } : {}) });
      if (m.status !== "approved") unapprovedFiles.push(file);
      if (m.status === "approved") assets.push(row(file, "music", "CC0-1.0", true, `Track ${i}`));
      if (m.status === "disallowed") assets.push(row(file, "music", "CC0-1.0", false, `Track ${i}`));
      if (m.status === "non-cc0") assets.push(row(file, "music", "CC-BY-4.0", true, `Track ${i}`));
      if (m.status === "wrong-kind") assets.push(row(file, "ident", "CC0-1.0", true, `Track ${i}`));
    });

    // Every block gets at least one approved ident so the dead-air guarantee is reachable.
    const bedsFor = (blockId: LegacyBlockId): BedEntry[] => {
      const list: BedEntry[] = [];
      const safe = `public/audio/idents/${blockId}-safe.wav`;
      assets.push(row(safe, "ident", "generated", true, `${blockId} ident`));
      list.push({ file: safe, durationMs: 30_000 });
      g.beds[blockId].forEach((b, i) => {
        const file = `public/audio/${b.kind === "ident" ? "idents" : "beds"}/${blockId}-${i}.wav`;
        assets.push(row(file, b.kind, b.license, b.allowed, `${blockId} bed ${i}`));
        list.push({ file, durationMs: b.durationMs });
      });
      return list;
    };

    const segments: SegmentRow[] = g.segments.map((s, i) => {
      const assetFile = s.audio === "none" ? "" : `public/audio/dj/seg-${i}.wav`;
      if (s.audio === "approved") assets.push(row(assetFile, "dj", "generated", true, `Segment ${i}`));
      return {
        segmentId: `seg-${i}`,
        personaId: s.personaMatches ? PERSONA[s.blockId] : "stranger",
        kind: s.kind,
        assetFile,
        text: s.hasText ? `Godwoken Air, segment ${i}.` : "",
        durationMs: s.durationMs,
        blockId: s.blockId,
      };
    });

    const rules = (blockId: LegacyBlockId) => ({
      allowDjSlots: g.allowDj[blockId],
      ...(g.minGap !== undefined ? { minTrackGapForDj: g.minGap } : {}),
    });
    const blockConfig: BlockConfig = {
      blocks: [
        { blockId: "evening", personaId: PERSONA.evening, beds: bedsFor("evening"), playlistRules: rules("evening") },
        {
          blockId: "late-night",
          personaId: PERSONA["late-night"],
          window: g.window,
          beds: bedsFor("late-night"),
          playlistRules: rules("late-night"),
        },
      ],
      ...(g.overrun !== undefined ? { lateNightOverrunMs: g.overrun } : {}),
    };

    let carryOverItem: ScheduleItem | undefined;
    if (g.carry) {
      const midnight = midnightUtc(g.date);
      const startMs = midnight - g.carry.before;
      const durationMs = g.carry.before + g.carry.after;
      carryOverItem = {
        id: "carry",
        type: "music",
        assetFile: "public/audio/music/carry.mp3",
        startMs,
        durationMs,
        endMs: startMs + durationMs,
        blockId: g.carry.block,
        personaId: PERSONA[g.carry.block],
      };
    }

    const inputs: LegacyScheduleInputs = {
      scheduleDate: g.date,
      seed: g.seed,
      playlist: { entries },
      manifest: { version: 1, assets },
      segments: { segments },
      blockConfig,
      ...(carryOverItem ? { carryOverItem } : {}),
    };
    return { inputs, unapprovedFiles };
  });

/** Station times inside the schedule span, biased toward exact item boundaries (Req 2.4). */
export function arbStationTime(schedule: Schedule): fc.Arbitrary<number> {
  const first = schedule.items[0];
  const last = schedule.items[schedule.items.length - 1];
  if (!first || !last) return fc.constant(0);
  const boundary = fc.integer({ min: 0, max: schedule.items.length - 1 }).map((i) => schedule.items[i]!.startMs);
  const inside = fc.integer({ min: first.startMs, max: last.endMs - 1 });
  return fc.oneof(boundary, inside);
}

export function assetFiles(schedule: Schedule): string[] {
  return [...new Set(schedule.items.flatMap((it) => (it.assetFile ? [it.assetFile] : [])))];
}

/** Subsets of the schedule's asset paths, including the empty and the all-assets set (Req 6.6). */
export function arbUnavailableSet(schedule: Schedule): fc.Arbitrary<ReadonlySet<string>> {
  const all = assetFiles(schedule);
  return fc
    .oneof(fc.constant<string[]>([]), fc.constant(all), fc.subarray(all))
    .map((files) => new Set(files) as ReadonlySet<string>);
}
