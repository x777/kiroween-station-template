// Segment_Plan (Req 3.3, 3.4, 5.2 to 5.5). Deterministic given inputs and seed.
import type { LicenseIndex } from "../licenses/types";
import { handOffBlockIds } from "../scheduler/block-grid";
import { createRng } from "../scheduler/prng";
import type { BlockConfig, BlockId, Playlist } from "../scheduler/types";
import { catalogTracks, mentionsFor } from "./catalog";
import type { Persona, PlannedKind, SegmentKind, SegmentPlanItem } from "./types";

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
/** Style rules carried into each prompt. */
const STYLE_RULES_PER_ITEM = 3;

/** "<personaId>-<kind>-NN" with NN the 1-based index, two digits (Req 5.5). */
export function segmentIdFor(personaId: string, kind: SegmentKind, index: number): string {
  return `${personaId}-${kind}-${String(index).padStart(2, "0")}`;
}

/**
 * For each Block_Config block (in order) whose persona file exists and agrees with the block,
 * plan PLAN_COUNTS segments per kind. `hand-off` only for blocks that open with one: handOffIn
 * blocks of a grid, the legacy `late-night` block (Req 3.4, 5.2; station-template Req 6.2).
 * Allowed_Mentions are empty for every pre-generated kind (design decision 5); the playlist and
 * licenses stay in the signature so named segments can be enabled later from catalogTracks.
 */
export function buildSegmentPlan(input: {
  personas: readonly Persona[];
  blockConfig: BlockConfig;
  playlist: Playlist;
  licenses: LicenseIndex;
  seed: string;
  /** Generated tracks; each approved catalog track gets one intro after the generic items. */
  tracks?: readonly IntroTrack[];
}): SegmentPlanItem[] {
  const rng = createRng("plan", input.seed);
  const items: SegmentPlanItem[] = [];
  const planned = new Set<string>();
  const handOffs = handOffBlockIds(input.blockConfig);
  for (const block of input.blockConfig.blocks) {
    const persona = input.personas.find((p) => p.personaId === block.personaId);
    if (!persona || persona.blockId !== block.blockId || planned.has(persona.personaId)) continue;
    planned.add(persona.personaId);
    for (const kind of KIND_ORDER) {
      if (kind === "hand-off" && !handOffs.has(block.blockId)) continue;
      for (let index = 1; index <= PLAN_COUNTS[kind]; index++) {
        const lines = persona.fallbackLines[kind] ?? [];
        const fallbackIndex = rng.pickIndex(lines.length);
        const pool = persona.styleRules.map((_, i) => i);
        const styleRuleIndexes: number[] = [];
        while (pool.length && styleRuleIndexes.length < STYLE_RULES_PER_ITEM) {
          styleRuleIndexes.push(pool.splice(rng.pickIndex(pool.length), 1)[0]!);
        }
        styleRuleIndexes.sort((a, b) => a - b);
        items.push({
          segmentId: segmentIdFor(persona.personaId, kind, index),
          personaId: persona.personaId,
          blockId: block.blockId,
          kind,
          index,
          allowedMentions: [],
          fallbackIndex,
          styleRuleIndexes,
        });
      }
    }
  }

  // Track intros (generated-music Req 4.1, 4.2): appended, so generic items keep their ids, order and draws.
  const planners = new Map<BlockId, Persona>();
  for (const block of input.blockConfig.blocks) {
    const persona = input.personas.find((p) => p.personaId === block.personaId);
    if (persona && persona.blockId === block.blockId && !planners.has(block.blockId)) planners.set(block.blockId, persona);
  }
  const catalog = new Map<BlockId, ReturnType<typeof catalogTracks>>();
  const sorted = [...(input.tracks ?? [])].sort((a, b) => (a.trackId < b.trackId ? -1 : a.trackId > b.trackId ? 1 : 0));
  const seen = new Set<string>();
  const nextIndex = new Map<string, number>();
  for (const t of sorted) {
    const persona = planners.get(t.blockId);
    if (!persona || seen.has(t.file)) continue;
    if (!catalog.has(t.blockId)) catalog.set(t.blockId, catalogTracks(t.blockId, input.playlist, input.licenses));
    const track = catalog.get(t.blockId)!.find((c) => c.file === t.file);
    if (!track || track.title.trim() === "") continue;
    seen.add(t.file);
    const index = (nextIndex.get(persona.personaId) ?? PLAN_COUNTS.intro) + 1;
    nextIndex.set(persona.personaId, index);
    const lines = persona.fallbackLines.intro ?? [];
    const fallbackIndex = rng.pickIndex(lines.length);
    const pool = persona.styleRules.map((_, i) => i);
    const styleRuleIndexes: number[] = [];
    while (pool.length && styleRuleIndexes.length < STYLE_RULES_PER_ITEM) {
      styleRuleIndexes.push(pool.splice(rng.pickIndex(pool.length), 1)[0]!);
    }
    styleRuleIndexes.sort((a, b) => a - b);
    items.push({
      segmentId: trackIntroIdFor(persona.personaId, t.trackId),
      personaId: persona.personaId,
      blockId: t.blockId,
      kind: "intro",
      index,
      allowedMentions: mentionsFor([track]),
      fallbackIndex,
      styleRuleIndexes,
      trackFile: t.file,
      trackNote: `"${track.title}" by ${track.artist}: ${t.mood}, about ${t.tempoBpm} BPM, with ${t.instruments.join(", ")}`,
    });
  }
  return items;
}
