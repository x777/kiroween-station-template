import type { LicenseIndex } from "../licenses/types";
import { LEGACY_BLOCK_IDS } from "./block-grid";
import type { BlockId, Playlist } from "./types";

export interface ApprovedTrack {
  file: string;
  blockId: BlockId;
  durationMs: number;
  weight: number;
  /** From the license manifest only (Req 4.6). */
  title: string;
  artist: string;
}

/**
 * Split playlist entries into approved CC0 music and excluded file paths (Req 4.3, 4.4).
 * An entry is excluded when its file has no manifest row, the row is not allowed, is not
 * `kind: music`, is not CC0-1.0, or the entry itself is malformed, which includes naming a block
 * outside `blockIds` (the grid's blocks; the legacy evening and late-night blocks by default).
 */
export function partitionPlaylist(
  playlist: Playlist,
  licenses: LicenseIndex,
  blockIds: readonly BlockId[] = LEGACY_BLOCK_IDS,
): { approved: ApprovedTrack[]; excluded: string[] } {
  const approved: ApprovedTrack[] = [];
  const excluded: string[] = [];
  const entries = Array.isArray(playlist?.entries) ? playlist.entries : [];
  for (const e of entries) {
    const file = typeof e?.file === "string" ? e.file : "";
    const ok =
      file !== "" &&
      licenses.isApproved(file, "music") &&
      blockIds.includes(e.blockId) &&
      Number.isInteger(e.durationMs) &&
      e.durationMs > 0;
    if (!ok) {
      if (file !== "" && !excluded.includes(file)) excluded.push(file);
      continue;
    }
    const row = licenses.row(file)!;
    approved.push({
      file,
      blockId: e.blockId,
      durationMs: e.durationMs,
      weight: typeof e.rotationWeight === "number" && e.rotationWeight > 0 ? e.rotationWeight : 1,
      title: row.title,
      artist: row.artist,
    });
  }
  return { approved, excluded };
}
