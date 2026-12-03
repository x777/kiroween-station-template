// Block_Grid adapter (station-template design, "Block_Grid → BlockConfig adapter"; Req 3.4, 5.1). It maps the
// config's blocks[] onto the scheduler's block input, one GridBlock per block in config order, carrying everything the
// engine reads per block. A block still has only its `start` here: normalizeBlocks (station-template task 8.2) sorts
// the starts and turns each into the window [start, next start), the latest wrapping past midnight.
import type { BedEntry } from "../scheduler/types";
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
  };
}
