// Catalog check (Req 2). Delegates to catalogTracks, so the CC0-only music rule is inherited.
import { catalogTracks } from "../dj/catalog";
import type { LicenseIndex } from "../licenses/types";
import { LEGACY_BLOCK_IDS } from "../scheduler/block-grid";
import type { BlockId, Playlist } from "../scheduler/types";

export interface RequestableTrack {
  file: string;
  title: string;
  artist: string;
  /** First block (evening, late-night, then the grid's other blocks as the playlist names them) that holds the track. */
  blockId: BlockId;
}

/**
 * The blocks a playlist can offer tracks from: the legacy evening and late-night blocks first, as the two-block request
 * line read them, then every other block of the station's grid in the order the playlist first names it.
 */
function catalogBlocks(playlist: Playlist): BlockId[] {
  const out: BlockId[] = [...LEGACY_BLOCK_IDS];
  for (const e of Array.isArray(playlist?.entries) ? playlist.entries : []) {
    const id = e?.blockId;
    if (typeof id === "string" && id !== "" && !out.includes(id)) out.push(id);
  }
  return out;
}

/** Union of Catalog_Tracks over every block, de-duplicated by file, sorted by file (Req 2.4). */
export function requestableTracks(playlist: Playlist, licenses: LicenseIndex): RequestableTrack[] {
  const byFile = new Map<string, RequestableTrack>();
  for (const blockId of catalogBlocks(playlist)) {
    for (const t of catalogTracks(blockId, playlist, licenses)) {
      if (!byFile.has(t.file)) byFile.set(t.file, { file: t.file, title: t.title, artist: t.artist, blockId });
    }
  }
  return [...byFile.values()].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
}

/** True iff file is a Catalog_Track of at least one block (Req 2.1 to 2.3). */
export function isRequestable(file: unknown, playlist: Playlist, licenses: LicenseIndex): boolean {
  if (typeof file !== "string" || file === "") return false;
  return catalogBlocks(playlist).some((b) => catalogTracks(b, playlist, licenses).some((t) => t.file === file));
}
