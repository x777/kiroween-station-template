// Segment_Plan (Req 3.3, 3.4, 5.2 to 5.5). Deterministic given inputs and seed.
import type { LicenseIndex } from "@/lib/licenses/types";
import { createRng } from "@/lib/scheduler/prng";
import type { BlockConfig, Playlist } from "@/lib/scheduler/types";
import type { Persona, PlannedKind, SegmentKind, SegmentPlanItem } from "./types";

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
 * plan PLAN_COUNTS segments per kind. `hand-off` only for `late-night` (Req 3.4, 5.2).
 * Allowed_Mentions are empty for every pre-generated kind (design decision 5); the playlist and
 * licenses stay in the signature so named segments can be enabled later from catalogTracks.
 */
export function buildSegmentPlan(input: {
  personas: readonly Persona[];
  blockConfig: BlockConfig;
  playlist: Playlist;
  licenses: LicenseIndex;
  seed: string;
}): SegmentPlanItem[] {
  const rng = createRng("plan", input.seed);
  const items: SegmentPlanItem[] = [];
  const planned = new Set<string>();
  for (const block of input.blockConfig.blocks) {
    const persona = input.personas.find((p) => p.personaId === block.personaId);
    if (!persona || persona.blockId !== block.blockId || planned.has(persona.personaId)) continue;
    planned.add(persona.personaId);
    for (const kind of KIND_ORDER) {
      if (kind === "hand-off" && block.blockId !== "late-night") continue;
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
  return items;
}
