// Block_Grid adapter (station-template design, "Block_Grid → BlockConfig adapter"; Req 3.4, 5.1). It maps the
// config's blocks[] onto the scheduler's block input, one GridBlock per block in config order, carrying everything the
// engine reads per block. A block has only its `start` here: normalizeBlocks sorts the starts and turns each into the
// window [start, next start), the latest wrapping past midnight (normalizedGridOf, which createStation hands to the
// scheduler). The grid also carries the kind and placement of every segment type, so the scheduler airs each DJ item
// only where its kind may air (task 9.17; Req 6.2).
import type { BlockThemes } from "../radio/theme";
import { normalizeBlocks, type NormalizedBlockConfig } from "../scheduler/block-grid";
import type { BedEntry, SegmentKindRule } from "../scheduler/types";
import type { ValidStationConfig } from "./schema";

/** One Program_Block as the scheduler takes it from a Block_Grid. */
export interface GridBlock {
  blockId: string;
  /** Show name, for the now-playing text. */
  name: string;
  /** "HH:MM" UTC; the block ends at the next block's start. */
  start: string;
  personaId: string;
  themeName: string;
  showLabel?: string;
  /** The block opens with a hand-off segment (false when the config leaves it out). */
  handOffIn: boolean;
  /** How long the block's last item may run past its end; absent takes the engine's default. */
  overrunMs?: number;
  beds: BedEntry[];
  playlistRules: { allowDjSlots: boolean; minTrackGapForDj?: number };
  segmentKinds: string[];
  requestCadence?: number;
}

export interface BlockGrid {
  blocks: GridBlock[];
  /** Each declared segment kind with its placement (segmentTypes[].kind and .placement), in config order. */
  segmentTypes: SegmentKindRule[];
}

/** The validated config's blocks as the scheduler's block input. Pure; copies every list, so callers may not alias. */
export function blockGridOf(config: ValidStationConfig): BlockGrid {
  return {
    blocks: config.blocks.map((b): GridBlock => {
      const rules: GridBlock["playlistRules"] = { allowDjSlots: b.playlistRules.allowDjSlots };
      if (b.playlistRules.minTrackGapForDj !== undefined) rules.minTrackGapForDj = b.playlistRules.minTrackGapForDj;
      return {
        blockId: b.id,
        name: b.name,
        start: b.start,
        personaId: b.personaId,
        themeName: b.themeName,
        ...(b.showLabel !== undefined ? { showLabel: b.showLabel } : {}),
        handOffIn: b.handOffIn === true,
        ...(b.overrunMs !== undefined ? { overrunMs: b.overrunMs } : {}),
        beds: b.beds.map((bed) => ({ file: bed.file, durationMs: bed.durationMs })),
        playlistRules: rules,
        segmentKinds: [...b.segmentKinds],
        ...(b.requestCadence !== undefined ? { requestCadence: b.requestCadence } : {}),
      };
    }),
    segmentTypes: config.segmentTypes.map(({ kind, placement }): SegmentKindRule => ({
      kind,
      placement: { ...placement, ...(placement.blocks !== undefined ? { blocks: [...placement.blocks] } : {}) },
    })),
  };
}

/**
 * The validated config's grid as the scheduler runs it: the adapter output through normalizeBlocks, so every block
 * carries its window [start, next start) next to the fields above, and the grid its segment types (station-template
 * tasks 8.7 and 9.17; Req 3.4, 5.3, 6.2).
 */
export function normalizedGridOf(config: ValidStationConfig): NormalizedBlockConfig {
  return normalizeBlocks(blockGridOf(config));
}

/** Each block's theme, with the station's default theme for everything else (Req 9.1). */
export function blockThemesOf(config: ValidStationConfig): BlockThemes {
  return { byBlock: Object.fromEntries(config.blocks.map((b) => [b.id, b.themeName])), initial: config.identity.theme };
}
