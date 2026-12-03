// Segment_Plan (Req 3.3, 3.4, 5.2 to 5.5; station-template Req 6.1 to 6.5). Deterministic given inputs and seed.
import type { SegmentTypeConfig, StationLine, StationLinesFile } from "../config/schema";
import type { LicenseIndex } from "../licenses/types";
import { handOffBlockIds } from "../scheduler/block-grid";
import { placementIn } from "../scheduler/placement";
import { createRng, type Rng } from "../scheduler/prng";
import type { BlockConfig, BlockDefinition, BlockId, Playlist } from "../scheduler/types";
import { catalogTracks, mentionsFor } from "./catalog";
import type { Persona, PlannedKind, SegmentPlanItem, StationPlanItem } from "./types";

/** The parts of a generated track (content/music/tracks.json) a track intro needs (generated-music Req 4). */
export interface IntroTrack {
  trackId: string;
  file: string;
  blockId: BlockId;
  title: string;
  mood: string;
  tempoBpm: number;
  instruments: readonly string[];
}

/** "<personaId>-intro-<trackId>", e.g. evening-host-intro-gen-evening-01. */
export function trackIntroIdFor(personaId: string, trackId: string): string {
  return `${personaId}-intro-${trackId}`;
}

export const PLAN_COUNTS: Readonly<Record<PlannedKind, number>> = {
  intro: 2,
  "back-announce": 2,
  "station-ident": 2,
  "hand-off": 1,
};

const KIND_ORDER: readonly PlannedKind[] = ["intro", "back-announce", "station-ident", "hand-off"];
/** Segments planned per block for a generated (`llm`) kind of the station's own. */
const STATION_KIND_COUNT = 2;
/** Style rules carried into each prompt. */
const STYLE_RULES_PER_ITEM = 3;

const isBaseKind = (kind: string): kind is PlannedKind => (KIND_ORDER as readonly string[]).includes(kind);

/** "<personaId>-<kind>-NN" with NN the 1-based index, two digits (Req 5.5). */
export function segmentIdFor(personaId: string, kind: string, index: number): string {
  return `${personaId}-${kind}-${String(index).padStart(2, "0")}`;
}

/**
 * The Fallback_Lines a persona reads for a kind. A station's own generated kind has none of its own, so it takes the
 * station-ident lines, which every persona has and which fit any moment.
 */
export function fallbackLinesFor(persona: Persona, kind: string): readonly string[] {
  return persona.fallbackLines[isBaseKind(kind) ? kind : "station-ident"] ?? [];
}

/** The lines that may air: those the owner checked, with both verifiedBy and verifiedOn (station-template Req 14.6, 15.3). */
export function verifiedLines(file: StationLinesFile): StationLine[] {
  return file.lines.filter((line) => line.verifiedBy !== undefined && line.verifiedOn !== undefined);
}

function pickStyleRules(rng: Rng, persona: Persona): number[] {
  const pool = persona.styleRules.map((_, i) => i);
  const picked: number[] = [];
  while (pool.length && picked.length < STYLE_RULES_PER_ITEM) picked.push(pool.splice(rng.pickIndex(pool.length), 1)[0]!);
  return picked.sort((a, b) => a - b);
}

/** What the base pipeline plans from: every station has it, and alone it plans the base kinds. */
export interface BasePlanInput {
  personas: readonly Persona[];
  blockConfig: BlockConfig;
  playlist: Playlist;
  licenses: LicenseIndex;
  seed: string;
  /** Generated tracks; each approved catalog track gets one intro after the generic items. */
  tracks?: readonly IntroTrack[];
  segmentTypes?: undefined;
}

/** A plan over the station's own Segment_Types (station-template Req 6.1). */
export interface StationPlanInput extends Omit<BasePlanInput, "segmentTypes"> {
  segmentTypes: readonly SegmentTypeConfig[];
  /** The parsed lines files, keyed by the path segmentTypes[].linesFile names. */
  lines?: ReadonlyMap<string, StationLinesFile>;
}

/**
 * Without segment types: for each Block_Config block (in order) whose persona file exists and agrees with the block,
 * plan PLAN_COUNTS segments per base kind. `hand-off` only for blocks that open with one: handOffIn blocks of a grid,
 * the legacy `late-night` block (Req 3.4, 5.2). Allowed_Mentions are empty for every pre-generated kind but a track
 * intro (design decision 5).
 *
 * With the station's segment types: plan every block a persona hosts, and in it only the kinds the scheduler can air
 * there (scheduler/placement.ts; station-template Req 6.1 to 6.3). A `lines` kind gives one segment per owner-verified
 * line of its file, read as written or inside the persona's {line} template (Req 6.4, 14.6, 15.3). The station's own
 * kinds draw from a random stream of their own, so declaring one never changes the base items.
 */
export function buildSegmentPlan(input: BasePlanInput): SegmentPlanItem[];
export function buildSegmentPlan(input: BasePlanInput | StationPlanInput): StationPlanItem[];
export function buildSegmentPlan(input: BasePlanInput | StationPlanInput): StationPlanItem[] {
  const rng = createRng("plan", input.seed);
  const stationRng = createRng("plan-station-kinds", input.seed);
  const { segmentTypes } = input;
  const config: BlockConfig = segmentTypes ? { ...input.blockConfig, segmentTypes } : input.blockConfig;
  const linesFiles = input.segmentTypes ? input.lines : undefined;
  const handOffs = handOffBlockIds(input.blockConfig);
  const typeOf = new Map((segmentTypes ?? []).map((t) => [t.kind, t] as const));
  const stationKinds = (segmentTypes ?? []).map((t) => t.kind).filter((kind) => !isBaseKind(kind) && kind !== "request-read");

  const items: StationPlanItem[] = [];
  const lastIndex = new Map<string, number>();
  /** 1-based within (persona, kind), so a persona's segment ids stay unique over every block it hosts. */
  const nextIndex = (personaId: string, kind: string): number => {
    const key = JSON.stringify([personaId, kind]);
    const index = (lastIndex.get(key) ?? 0) + 1;
    lastIndex.set(key, index);
    return index;
  };
  const hostOf = (block: BlockDefinition): Persona | undefined => {
    const persona = input.personas.find((p) => p.personaId === block.personaId);
    // The base pipeline gives each persona one block, the one its file names.
    return persona && (segmentTypes || persona.blockId === block.blockId) ? persona : undefined;
  };

  const planGenerated = (draw: Rng, persona: Persona, blockId: BlockId, kind: string, count: number) => {
    for (let n = 0; n < count; n++) {
      const index = nextIndex(persona.personaId, kind);
      items.push({
        segmentId: segmentIdFor(persona.personaId, kind, index),
        personaId: persona.personaId,
        blockId,
        kind,
        index,
        allowedMentions: [],
        fallbackIndex: draw.pickIndex(fallbackLinesFor(persona, kind).length),
        styleRuleIndexes: pickStyleRules(draw, persona),
      });
    }
  };
  const planLines = (persona: Persona, blockId: BlockId, kind: string, linesFile: string | undefined) => {
    const file = linesFile === undefined ? undefined : linesFiles?.get(linesFile);
    if (linesFile === undefined || !file) return;
    const templates = persona.lineTemplates?.[kind] ?? [];
    for (const line of verifiedLines(file)) {
      const index = nextIndex(persona.personaId, kind);
      const template = templates.length ? templates[(index - 1) % templates.length] : undefined;
      items.push({
        segmentId: segmentIdFor(persona.personaId, kind, index),
        personaId: persona.personaId,
        blockId,
        kind,
        index,
        allowedMentions: [],
        fallbackIndex: 0,
        styleRuleIndexes: [],
        line: { id: line.id, linesFile, text: line.text, ...(template !== undefined ? { template } : {}) },
      });
    }
  };

  // The generic items, block by block.
  const planned = new Set<BlockId>();
  const hosts = new Map<BlockId, Persona>();
  for (const block of input.blockConfig.blocks) {
    const persona = hostOf(block);
    if (!persona || planned.has(block.blockId)) continue;
    planned.add(block.blockId);
    const place = placementIn(config, block);
    if (place("intro")?.between) hosts.set(block.blockId, persona);
    for (const kind of [...KIND_ORDER, ...stationKinds]) {
      if (place(kind) === undefined || (kind === "hand-off" && !handOffs.has(block.blockId))) continue;
      const type = typeOf.get(kind);
      if (type?.source === "lines") planLines(persona, block.blockId, kind, type.linesFile);
      else if (isBaseKind(kind)) planGenerated(rng, persona, block.blockId, kind, PLAN_COUNTS[kind]);
      else planGenerated(stationRng, persona, block.blockId, kind, STATION_KIND_COUNT);
    }
  }

  // Track intros (generated-music Req 4.1, 4.2): appended, so generic items keep their ids, order and draws.
  const catalog = new Map<BlockId, ReturnType<typeof catalogTracks>>();
  const sorted = [...(input.tracks ?? [])].sort((a, b) => (a.trackId < b.trackId ? -1 : a.trackId > b.trackId ? 1 : 0));
  const seen = new Set<string>();
  for (const t of sorted) {
    const persona = hosts.get(t.blockId);
    if (!persona || seen.has(t.file)) continue;
    if (!catalog.has(t.blockId)) catalog.set(t.blockId, catalogTracks(t.blockId, input.playlist, input.licenses));
    const track = catalog.get(t.blockId)!.find((c) => c.file === t.file);
    if (!track || track.title.trim() === "") continue;
    seen.add(t.file);
    items.push({
      segmentId: trackIntroIdFor(persona.personaId, t.trackId),
      personaId: persona.personaId,
      blockId: t.blockId,
      kind: "intro",
      index: nextIndex(persona.personaId, "intro"),
      allowedMentions: mentionsFor([track]),
      fallbackIndex: rng.pickIndex(fallbackLinesFor(persona, "intro").length),
      styleRuleIndexes: pickStyleRules(rng, persona),
      trackFile: t.file,
      trackNote: `"${track.title}" by ${track.artist}: ${t.mood}, about ${t.tempoBpm} BPM, with ${t.instruments.join(", ")}`,
    });
  }
  return items;
}
