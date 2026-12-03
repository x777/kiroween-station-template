// Segment placement (station-template task 9.17; Req 6.2, 6.3): where the DJ items of each segment kind may air in a
// block. With the station's segment types (BlockConfig.segmentTypes), a kind airs in a block only when the station
// declares it, its placement names the block (or names no blocks) and the block runs it (a Block_Grid block lists it
// in segmentKinds); then atBlockStart lets it open a block occurrence, betweenTracks lets it fill a DJ slot between
// two music items, and minTrackGap asks for that many music items between two segments of the kind. A hand-off only
// ever opens a block. Without segment types the base engine's rules hold, so a legacy block config schedules exactly
// as before (station-template Property 5): the hand-off opens its block, an intro opens a block with DJ slots, and
// every other kind fills slots between music items. The Segment_Plan reads the same placement, so it plans only what
// the scheduler can air. Pure.
import type { BlockConfig, BlockDefinition } from "./types";

/** How a block may place the DJ items of one segment kind. */
export interface KindPlacement {
  /** The kind may open an occurrence of the block. */
  opens: boolean;
  /** The kind may fill a DJ slot between two music items of the block. */
  between: boolean;
  /** Music items that must play between two segments of the kind; 0 for none. */
  minTrackGap: number;
}

/** The placement of each kind in one block; undefined for a kind that never airs there. */
export type BlockPlacement = (kind: string) => KindPlacement | undefined;

const HAND_OFF = "hand-off";
const INTRO = "intro";

const BASE_HAND_OFF: KindPlacement = Object.freeze({ opens: true, between: false, minTrackGap: 0 });
const BASE_INTRO: KindPlacement = Object.freeze({ opens: true, between: true, minTrackGap: 0 });
const BASE_OTHER: KindPlacement = Object.freeze({ opens: false, between: true, minTrackGap: 0 });

/**
 * The base engine's placement, for a block config without segment types: a hand-off opens its block, an intro opens
 * a block or fills a slot, every other kind fills slots between music items, and no kind has a gap of its own.
 */
export function basePlacement(kind: string): KindPlacement {
  return kind === HAND_OFF ? BASE_HAND_OFF : kind === INTRO ? BASE_INTRO : BASE_OTHER;
}

const gapOf = (n: unknown): number => (Number.isInteger(n) && (n as number) > 0 ? (n as number) : 0);

/**
 * How `block` places each kind under `config`. With segment types: a kind airs only when it is declared (the first
 * declaration of a kind holds), its placement names the block or names no blocks, the block lists it when the block
 * lists any segmentKinds, and its placement lets it open the block or fill a slot. Without segment types:
 * basePlacement for every kind.
 */
export function placementIn(config: BlockConfig, block: BlockDefinition): BlockPlacement {
  const types = config?.segmentTypes;
  if (!Array.isArray(types)) return basePlacement;
  const runs = Array.isArray(block?.segmentKinds) ? new Set(block.segmentKinds) : undefined;
  const byKind = new Map<string, KindPlacement | undefined>();
  for (const type of types) {
    if (!type || typeof type.kind !== "string" || byKind.has(type.kind)) continue;
    const p = type.placement ?? {};
    const named = Array.isArray(p.blocks) ? p.blocks.includes(block?.blockId) : true;
    const opens = p.atBlockStart === true;
    const between = p.betweenTracks === true && type.kind !== HAND_OFF;
    const airs = named && (runs === undefined || runs.has(type.kind)) && (opens || between);
    byKind.set(type.kind, airs ? { opens, between, minTrackGap: gapOf(p.minTrackGap) } : undefined);
  }
  return (kind) => byKind.get(kind);
}
