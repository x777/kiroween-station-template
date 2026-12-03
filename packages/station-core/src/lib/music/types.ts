// Generated-music data types. Scheduler, licence and provider types are imported, never redefined.
import type { LlmProviderName } from "../providers/llm/types";
import type { BlockId, LegacyBlockId } from "../scheduler/types";

export type { BlockId, LegacyBlockId };

/**
 * One planned track: a stable id, its block and a seed derived from the run seed. Tracks are planned for the two legacy
 * blocks until station-template task 9.9 takes the briefs from the station config.
 */
export interface TrackSlot {
  /** "gen-<block>-NN". */
  trackId: string;
  blockId: LegacyBlockId;
  /** 1-based within the block. */
  index: number;
  /** Unsigned 32-bit seed passed to the music model. */
  seed: number;
}

/** What the LLM (or the template bank) decided the track is (Req 1). */
export interface TrackBrief {
  trackId: string;
  blockId: LegacyBlockId;
  /** Fictional, 1 to 6 words, unique within the catalog. */
  title: string;
  /** A few words, e.g. "calm and a little uncanny". */
  mood: string;
  tempoBpm: number;
  /** 1 to 5 short instrument names. */
  instruments: string[];
  source: LlmProviderName | "template";
}

/** A rendered, measured track as recorded in content/music/tracks.json (Req 3.3). */
export interface GeneratedTrack extends TrackBrief {
  /** public/audio/music/<trackId>.<ext> */
  file: string;
  artist: string;
  durationMs: number;
  seed: number;
  /** "<provider>:<model>", also written to the licence row. */
  generator: string;
  /** Exact text sent to the music model. */
  caption: string;
}

export interface MusicCatalog {
  version: 1;
  tracks: GeneratedTrack[];
}

export type BriefCode = "llm-unavailable" | "llm-failed" | "unparsable" | "bad-title" | "duplicate-title" | "banned-term" | "bad-mood" | "bad-tempo" | "bad-instruments";

export type RenderOutcome = "written" | "failed" | "unmeasurable" | "out-of-bounds";

export interface MusicReportEntry {
  trackId: string;
  blockId: BlockId;
  brief: LlmProviderName | "template";
  briefCodes: BriefCode[];
  render: RenderOutcome;
  durationMs?: number;
  detail?: string;
}

export interface MusicReport {
  seed: string;
  providers: { llm: LlmProviderName; music: string };
  tracks: MusicReportEntry[];
  counts: { written: number; failed: number; templateBriefs: number };
}
