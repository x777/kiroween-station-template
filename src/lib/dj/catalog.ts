// Catalog_Tracks and Allowed_Mentions (Req 3.2).
import type { LicenseIndex } from "@/lib/licenses/types";
import type { BlockId, Playlist } from "@/lib/scheduler/types";
import type { CatalogTrack } from "./types";

/** Playlist entries of the block whose license row is approved CC0 music, de-duplicated by file. */
export function catalogTracks(blockId: BlockId, playlist: Playlist, licenses: LicenseIndex): CatalogTrack[] {
  const out: CatalogTrack[] = [];
  const seen = new Set<string>();
  for (const e of Array.isArray(playlist?.entries) ? playlist.entries : []) {
    if (!e || e.blockId !== blockId || typeof e.file !== "string" || seen.has(e.file)) continue;
    if (!licenses.isApproved(e.file, "music")) continue;
    const row = licenses.row(e.file)!;
    seen.add(e.file);
    out.push({ file: e.file, blockId, title: String(row.title ?? ""), artist: String(row.artist ?? "") });
  }
  return out;
}

/** Title and artist strings of the tracks, de-duplicated and sorted; empty strings removed. */
export function mentionsFor(tracks: readonly CatalogTrack[]): string[] {
  const set = new Set<string>();
  for (const t of tracks) for (const s of [t.title, t.artist]) if (typeof s === "string" && s.trim() !== "") set.add(s);
  return [...set].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}
