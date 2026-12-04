// Catalog check (Req 2). Delegates to catalogTracks, so the CC0-only music rule is inherited.
import { catalogTracks } from "../dj/catalog";
import type { LicenseIndex } from "../licenses/types";
import { LEGACY_BLOCK_IDS } from "../scheduler/block-grid";
import { intervalAt, resolveBlockIntervals, utcDateOf } from "../scheduler/blocks";
import type { BlockConfig, BlockId, Playlist } from "../scheduler/types";

/** A block a track can air in. */
export interface TrackBlock {
  blockId: BlockId;
  /** The block's visible show label, when the station gives it one. */
  showLabel?: string;
}

/** Visible show label of each block, by block id. */
export type ShowLabels = Readonly<Record<string, string>>;

export interface RequestableTrack {
  file: string;
  title: string;
  artist: string;
  /** First block (evening, late-night, then the grid's other blocks as the playlist names them) that holds the track. */
  blockId: BlockId;
  /** Every block whose Air_Slots can take the track. */
  airsIn: TrackBlock[];
}

/** Playlist duration of a Catalog_Track in a block, or undefined when it is not one. */
export function catalogTrackDuration(file: string, blockId: BlockId, playlist: Playlist, licenses: LicenseIndex): number | undefined {
  if (!catalogTracks(blockId, playlist, licenses).some((t) => t.file === file)) return undefined;
  const entry = playlist.entries.find((e) => e && e.file === file && e.blockId === blockId);
  return entry && Number.isInteger(entry.durationMs) && entry.durationMs > 0 ? entry.durationMs : undefined;
}

/** The block on air at a station time, or undefined when the config puts none there. */
export function blockOnAir(stationTime: number, blockConfig: BlockConfig): BlockId | undefined {
  if (!Number.isFinite(stationTime)) return undefined;
  return intervalAt(stationTime, resolveBlockIntervals(utcDateOf(stationTime), blockConfig))?.blockId;
}

/**
 * The blocks whose Air_Slots can take a track: the Request_Selector only assigns a slot of a block in which the track
 * has a catalogTrackDuration, so a request sent during any other block waits for its own block and expires.
 */
export function blocksAiring(file: string, playlist: Playlist, licenses: LicenseIndex): BlockId[] {
  return catalogBlocks(playlist).filter((b) => catalogTrackDuration(file, b, playlist, licenses) !== undefined);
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

const trackBlock = (blockId: BlockId, showLabels: ShowLabels): TrackBlock =>
  Object.hasOwn(showLabels, blockId) ? { blockId, showLabel: showLabels[blockId]! } : { blockId };

/** Union of Catalog_Tracks over every block, de-duplicated by file, sorted by file (Req 2.4), with the blocks each airs in. */
export function requestableTracks(playlist: Playlist, licenses: LicenseIndex, showLabels: ShowLabels = {}): RequestableTrack[] {
  const byFile = new Map<string, RequestableTrack>();
  for (const blockId of catalogBlocks(playlist)) {
    for (const t of catalogTracks(blockId, playlist, licenses)) {
      if (byFile.has(t.file)) continue;
      const airsIn = blocksAiring(t.file, playlist, licenses).map((b) => trackBlock(b, showLabels));
      byFile.set(t.file, { file: t.file, title: t.title, artist: t.artist, blockId, airsIn });
    }
  }
  return [...byFile.values()].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
}

/** True iff file is a Catalog_Track of at least one block (Req 2.1 to 2.3). */
export function isRequestable(file: unknown, playlist: Playlist, licenses: LicenseIndex): boolean {
  if (typeof file !== "string" || file === "") return false;
  return catalogBlocks(playlist).some((b) => catalogTracks(b, playlist, licenses).some((t) => t.file === file));
}
