// Catalog check (Req 2). Delegates to catalogTracks, so the CC0-only music rule is inherited.
import { catalogTracks } from "@station/core/lib/dj/catalog";
import type { LicenseIndex } from "@station/core/lib/licenses/types";
import type { BlockId, Playlist } from "@station/core/lib/scheduler/types";

export interface RequestableTrack {
  file: string;
  title: string;
  artist: string;
  /** First block (evening, then late-night) whose playlist holds the track. */
  blockId: BlockId;
}

const BLOCKS: readonly BlockId[] = ["evening", "late-night"];

/** Union of Catalog_Tracks over every block, de-duplicated by file, sorted by file (Req 2.4). */
export function requestableTracks(playlist: Playlist, licenses: LicenseIndex): RequestableTrack[] {
  const byFile = new Map<string, RequestableTrack>();
  for (const blockId of BLOCKS) {
    for (const t of catalogTracks(blockId, playlist, licenses)) {
      if (!byFile.has(t.file)) byFile.set(t.file, { file: t.file, title: t.title, artist: t.artist, blockId });
    }
  }
  return [...byFile.values()].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
}

/** True iff file is a Catalog_Track of at least one block (Req 2.1 to 2.3). */
export function isRequestable(file: unknown, playlist: Playlist, licenses: LicenseIndex): boolean {
  if (typeof file !== "string" || file === "") return false;
  return BLOCKS.some((b) => catalogTracks(b, playlist, licenses).some((t) => t.file === file));
}
