import type { EpochMs } from "../clock/types";
import type { LicenseIndex, LicenseManifest } from "../licenses/types";

export type { EpochMs };

export type ItemType = "music" | "dj" | "ident" | "bed" | "silence";
/**
 * A Program_Block id of the station's Block_Grid (station-template Req 5). The Config_Validator guarantees unique ids
 * and full-day coverage, so the engine takes any id the grid names.
 */
export type BlockId = string;
/**
 * The two blocks of the legacy block-config.json shape that parseBlockConfig reads: an `evening` block and a
 * `late-night` block whose window evening complements. Kept for the legacy fixture and its tests, and for the music
 * pipeline, which plans tracks for these two blocks until station-template task 9.9 takes the briefs from the config.
 */
export type LegacyBlockId = "evening" | "late-night";

export interface ScheduleItem {
  id: string;
  type: ItemType;
  /** Absent for `silence`, and for `dj` slots that only have stored text. */
  assetFile?: string;
  startMs: EpochMs;
  /** Positive integer (Req 3.6). */
  durationMs: number;
  /** startMs + durationMs. */
  endMs: EpochMs;
  /** Set on every item (Req 8.1). */
  blockId: BlockId;
  /** Persona of the block that contains startMs. */
  personaId?: string;
  /** Music items: copied only from the license manifest row (Req 4.6). */
  title?: string;
  artist?: string;
  /** DJ items: Segment_Manifest segment id (Req 9.1). */
  segmentId?: string;
  /** DJ items: stored segment text for speech fallback (Req 6.7). */
  speechText?: string;
  /** DJ items only: the music file the very next item plays; set for track intros (generated-music Req 5). */
  introFor?: string;
}

export interface Schedule {
  /** YYYY-MM-DD UTC. */
  date: string;
  seed: string | number;
  items: ScheduleItem[];
}

export interface BlockOccurrence {
  blockId: BlockId;
  personaId: string;
  startMs: EpochMs;
  endMs: EpochMs;
}

export interface PlaylistEntry {
  file: string;
  blockId: BlockId;
  durationMs: number;
  rotationWeight?: number;
}

export interface Playlist {
  entries: PlaylistEntry[];
}

export interface SegmentRow {
  segmentId: string;
  personaId: string;
  kind: "hand-off" | "intro" | "request-read" | "station-ident" | "back-announce" | string;
  /** Audio file; may be empty when only text exists yet. */
  assetFile: string;
  /** Stored text for speech fallback. */
  text: string;
  /** Measured duration. */
  durationMs: number;
  blockId: BlockId;
  /** Track intro: the music file this segment leads straight into (generated-music Req 4, 5). */
  trackFile?: string;
}

export interface SegmentManifest {
  segments: SegmentRow[];
}

export interface TimeWindow {
  /** "HH:MM" UTC. */
  startHhMm: string;
  /** "HH:MM" UTC; earlier than start means the window crosses midnight. */
  endHhMm: string;
}

/** An ident or bed asset with its measured duration. */
export interface BedEntry {
  file: string;
  durationMs: number;
}

export interface BlockDefinition {
  blockId: BlockId;
  personaId: string;
  /** Legacy shape: present for late-night; evening is the complement. */
  window?: TimeWindow;
  /**
   * Block_Grid shape: "HH:MM" UTC. A block runs from its start to the next block's start, and the latest start wraps
   * past midnight to the first (station-template Req 5.1). A config in which any block has a start is a grid.
   */
  start?: string;
  /** The block opens with a hand-off segment (the legacy late-night block always does). */
  handOffIn?: boolean;
  /** How long the block's last item may run past the block end; absent: the block's longest approved track. */
  overrunMs?: number;
  /** Ident / bed assets used as fill and fallback. */
  beds: BedEntry[];
  playlistRules: {
    /** Music tracks that must play between two mid-block DJ slots (default 2). */
    minTrackGapForDj?: number;
    allowDjSlots: boolean;
  };
}

export interface BlockConfig {
  blocks: BlockDefinition[];
  /** Legacy shape: the late-night overrun. Defaults to LATE_NIGHT_OVERRUN_MS. */
  lateNightOverrunMs?: number;
}

export interface ScheduleInputs {
  scheduleDate: string;
  seed: string | number;
  playlist: Playlist;
  manifest: LicenseManifest;
  segments: SegmentManifest;
  blockConfig: BlockConfig;
  /** Previous day's last item when it overran midnight (Req 2.5, 3.3). */
  carryOverItem?: ScheduleItem;
}

export interface BuildResult {
  schedule: Schedule;
  /** Playlist file paths dropped by the license closed world (Req 4.3, 4.4). */
  excluded: string[];
  /** Req 8.2. */
  blockOccurrences: BlockOccurrence[];
}

export type PlaybackStatus = "ok" | "fallback" | "speech-fallback" | "no-legal-audio" | "error";

export interface NowPlaying {
  item: ScheduleItem;
  offsetMs: number;
  blockId: BlockId;
  personaId?: string;
  status: PlaybackStatus;
  speechText?: string;
  errorCode?: string;
}

export interface ResolveContext {
  licenses: LicenseIndex;
  blockConfig: BlockConfig;
}
