// fast-check generators for the station-template block-grid properties (Property 3, 4, 6) and the multi-block runs of
// the broadcast-engine properties p05 to p18 (station-template task 8.11). A case starts from a valid Station_Config
// (arbStationConfig: 1 to 8 blocks with unique UTC starts) and builds Schedule_Inputs consistent with its grid:
// playlist entries, beds and DJ segments per block, each segment with its block's persona (or a stranger's), and a
// manifest generated with them. The beds the config names are replaced by generated beds that have licence rows, so
// the closed world can approve them. gridOracle answers "which block is on air" from the starts alone, independent of
// the engine's normalizeBlocks.
import fc from "fast-check";
import { blockGridOf } from "../../config/block-grid";
import type { StationConfig, ValidStationConfig } from "../../config/schema";
import { arbStationConfig } from "../../config/testing/arbitraries";
import { validateStationConfig } from "../../config/validate";
import type { LicenseRow } from "../../licenses/types";
import type { BedEntry, BlockConfig, BlockDefinition, PlaylistEntry, ScheduleInputs, ScheduleItem, SegmentRow } from "../types";
import { arbDate, arbSeed, type MusicStatus } from "./arbitraries";
import { DAY } from "./helpers";

/** A config from arbStationConfig, through the validator (Property 1 proves they all pass). */
export function validConfig(config: StationConfig): ValidStationConfig {
  const result = validateStationConfig(config);
  if (!result.ok) throw new Error(`arbStationConfig built an invalid config:\n${result.errors.map((e) => e.message).join("\n")}`);
  return result.config;
}

export const arbValidConfig: fc.Arbitrary<ValidStationConfig> = arbStationConfig.map(validConfig);

const minutesOf = (hhmm: string) => (Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))) * 60_000;
const tod = (ms: number) => ((ms % DAY) + DAY) % DAY;

export interface GridOracle {
  /** Block ids in start order. */
  readonly order: readonly string[];
  /** The block on air at an instant: the latest start at or before its time of day, else the latest start (wrap). */
  blockAt(ms: number): string;
  /** The occurrence of that block containing the instant; a one-block grid has no boundary at all. */
  occurrence(ms: number): { blockId: string; startMs: number; endMs: number };
}

/** "Which block is on air" from the starts alone (Req 5.1). */
export function gridOracle(blocks: readonly { blockId: string; start: string }[]): GridOracle {
  const sorted = blocks.map((b) => ({ id: b.blockId, s: minutesOf(b.start) })).sort((a, b) => a.s - b.s);
  const occurrence = (ms: number) => {
    if (sorted.length === 1) return { blockId: sorted[0]!.id, startMs: -Infinity, endMs: Infinity };
    const t = tod(ms);
    const day = ms - t;
    let i = -1;
    for (let k = 0; k < sorted.length; k++) if (sorted[k]!.s <= t) i = k;
    const last = sorted.length - 1;
    const startMs = i >= 0 ? day + sorted[i]!.s : day - DAY + sorted[last]!.s;
    const k = i >= 0 ? i : last;
    const endMs = k < last ? startMs - sorted[k]!.s + sorted[k + 1]!.s : startMs - sorted[last]!.s + DAY + sorted[0]!.s;
    return { blockId: sorted[k]!.id, startMs, endMs };
  };
  return { order: sorted.map((b) => b.id), blockAt: (ms) => occurrence(ms).blockId, occurrence };
}

const row = (file: string, kind: LicenseRow["kind"], license: string, allowed: boolean, title: string): LicenseRow => ({
  file,
  kind,
  title,
  artist: `Artist of ${title}`,
  license,
  sourceUrl: "https://example.org/cc0",
  dateAdded: "2026-12-01",
  allowed,
  ...(license === "generated" ? { generator: "test-tone" } : {}),
});

export interface GridCase {
  config: ValidStationConfig;
  /** blockConfig is the config's Block_Grid (adapter output) with generated beds; the engine normalises it. */
  inputs: ScheduleInputs;
  /** Playlist files the scheduler must exclude. */
  unapprovedFiles: string[];
  /** blockId → personaId of the grid. */
  persona: ReadonlyMap<string, string>;
  oracle: GridOracle;
}

/** A Station_Config's grid with Schedule_Inputs consistent with it, an optional carry-over included. */
export const arbGridCase: fc.Arbitrary<GridCase> = arbValidConfig.chain((config) => {
  const n = config.blocks.length;
  const index = fc.integer({ min: 0, max: n - 1 });
  return fc
    .record({
      config: fc.constant(config),
      date: arbDate,
      seed: arbSeed,
      // Per block: up to four playlist entries, most of them approved.
      music: fc.array(
        fc.array(
          fc.record({
            status: fc.constantFrom<MusicStatus>("approved", "approved", "approved", "approved", "missing", "disallowed", "non-cc0", "wrong-kind"),
            durationMs: fc.integer({ min: 60_000, max: 360_000 }),
            weight: fc.option(fc.integer({ min: 1, max: 5 }), { nil: undefined }),
          }),
          { maxLength: 4 },
        ),
        { minLength: n, maxLength: n },
      ),
      // The first block always has an approved ident, so some legal fill exists and dead air stays bounded.
      safeIdent: fc.array(fc.boolean(), { minLength: n, maxLength: n }).map((xs) => xs.map((x, i) => x || i === 0)),
      beds: fc.array(
        fc.array(
          fc.record({
            kind: fc.constantFrom<"ident" | "sfx">("ident", "sfx"),
            license: fc.constantFrom("CC0-1.0", "generated"),
            durationMs: fc.integer({ min: 15_000, max: 60_000 }),
            allowed: fc.boolean(),
          }),
          { maxLength: 2 },
        ),
        { minLength: n, maxLength: n },
      ),
      // Per block: up to four DJ segments, some invalid (another persona, out of bounds, no audio and no text).
      segments: fc.array(
        fc.array(
          fc.record({
            personaMatches: fc.oneof({ arbitrary: fc.constant(true), weight: 3 }, { arbitrary: fc.constant(false), weight: 1 }),
            kind: fc.constantFrom("hand-off", "intro", "request-read", "station-ident", "back-announce"),
            durationMs: fc.integer({ min: 2_000, max: 60_000 }),
            audio: fc.constantFrom<"approved" | "missing" | "none">("approved", "missing", "none"),
            hasText: fc.boolean(),
          }),
          { maxLength: 4 },
        ),
        { minLength: n, maxLength: n },
      ),
      carry: fc.oneof(
        { arbitrary: fc.constant(undefined), weight: 2 },
        { arbitrary: fc.record({ before: fc.integer({ min: 1, max: 400_000 }), after: fc.integer({ min: 1, max: 600_000 }), block: index }), weight: 1 },
      ),
    })
    .map((g): GridCase => {
      const grid = blockGridOf(g.config);
      const ids = grid.blocks.map((b) => b.blockId);
      const persona = new Map(grid.blocks.map((b) => [b.blockId, b.personaId] as const));
      const assets: LicenseRow[] = [];
      const entries: PlaylistEntry[] = [];
      const unapprovedFiles: string[] = [];

      g.music.forEach((list, k) =>
        list.forEach((m, j) => {
          const i = `${k}-${j}`;
          const file = `public/audio/music/g${i}-${m.status}.mp3`;
          entries.push({ file, blockId: ids[k]!, durationMs: m.durationMs, ...(m.weight ? { rotationWeight: m.weight } : {}) });
          if (m.status !== "approved") unapprovedFiles.push(file);
          if (m.status === "approved") assets.push(row(file, "music", "CC0-1.0", true, `Track ${i}`));
          if (m.status === "disallowed") assets.push(row(file, "music", "CC0-1.0", false, `Track ${i}`));
          if (m.status === "non-cc0") assets.push(row(file, "music", "CC-BY-4.0", true, `Track ${i}`));
          if (m.status === "wrong-kind") assets.push(row(file, "ident", "CC0-1.0", true, `Track ${i}`));
        }),
      );

      const bedsFor = (k: number): BedEntry[] => {
        const id = ids[k]!;
        const list: BedEntry[] = [];
        if (g.safeIdent[k]) {
          const safe = `public/audio/idents/${id}-safe.wav`;
          assets.push(row(safe, "ident", "generated", true, `${id} ident`));
          list.push({ file: safe, durationMs: 30_000 });
        }
        g.beds[k]!.forEach((b, i) => {
          const file = `public/audio/${b.kind === "ident" ? "idents" : "beds"}/${id}-${i}.wav`;
          assets.push(row(file, b.kind, b.license, b.allowed, `${id} bed ${i}`));
          list.push({ file, durationMs: b.durationMs });
        });
        return list;
      };

      const segments: SegmentRow[] = g.segments.flatMap((list, k) =>
        list.map((s, j) => {
          const i = `${k}-${j}`;
          const assetFile = s.audio === "none" ? "" : `public/audio/dj/gseg-${i}.wav`;
          if (s.audio === "approved") assets.push(row(assetFile, "dj", "generated", true, `Segment ${i}`));
          const blockId = ids[k]!;
          return {
            segmentId: `gseg-${i}`,
            personaId: s.personaMatches ? persona.get(blockId)! : "stranger",
            kind: s.kind,
            assetFile,
            text: s.hasText ? `Station segment ${i}.` : "",
            durationMs: s.durationMs,
            blockId,
          };
        }),
      );

      const blockConfig: BlockConfig = { blocks: grid.blocks.map((b, k): BlockDefinition => ({ ...b, beds: bedsFor(k) })) };

      let carryOverItem: ScheduleItem | undefined;
      if (g.carry) {
        const midnight = Date.parse(`${g.date}T00:00:00Z`);
        const startMs = midnight - g.carry.before;
        const durationMs = g.carry.before + g.carry.after;
        const blockId = ids[g.carry.block]!;
        carryOverItem = { id: "carry", type: "music", assetFile: "public/audio/music/carry.mp3", startMs, durationMs, endMs: startMs + durationMs, blockId, personaId: persona.get(blockId)! };
      }

      return {
        config: g.config,
        inputs: {
          scheduleDate: g.date,
          seed: g.seed,
          playlist: { entries },
          manifest: { version: 1, assets },
          segments: { segments },
          blockConfig,
          ...(carryOverItem ? { carryOverItem } : {}),
        },
        unapprovedFiles,
        persona,
        oracle: gridOracle(grid.blocks),
      };
    });
});

/** Longest approved CC0 music entry of a block, read from the inputs (the scheduler's own overrun default). */
export function longestApprovedTrack(inputs: ScheduleInputs, blockId: string): number {
  const approved = new Set(inputs.manifest.assets.filter((r) => r.kind === "music" && r.allowed && r.license === "CC0-1.0").map((r) => r.file));
  return inputs.playlist.entries.filter((e) => e.blockId === blockId && approved.has(e.file)).reduce((m, e) => Math.max(m, e.durationMs), 0);
}

/** How long a block's last item may run past its occurrence: its overrunMs, else its longest approved track. */
export function overrunBoundOf(c: GridCase, blockId: string): number {
  const def = c.config.blocks.find((b) => b.id === blockId);
  return def?.overrunMs ?? longestApprovedTrack(c.inputs, blockId);
}
