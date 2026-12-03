// DJ data types. Broadcast-engine types are imported, never redefined.
import type { BlockId, SegmentRow } from "../scheduler/types";
import type { LlmProviderName } from "../providers/llm/types";
import type { TtsProviderName } from "../providers/tts/types";

export type { BlockId };

export type SegmentKind = "intro" | "back-announce" | "request-read" | "hand-off" | "station-ident";
export type PlannedKind = Exclude<SegmentKind, "request-read">;
export type VoiceProvider = Exclude<TtsProviderName, "mock">;

export interface Persona {
  personaId: string;
  blockId: BlockId;
  /** Fictional name. */
  displayName: string;
  tone: string;
  /** Non-empty. */
  styleRules: string[];
  /** Integer in MIN_WORDS_FOR_SEGMENT..MAX_WORDS_FOR_SEGMENT (Req 1.6, decision 6). */
  maxWords: number;
  /** Each required kind has at least one line (Req 1.2). */
  fallbackLines: Partial<Record<PlannedKind, string[]>>;
  requestRead: {
    /** Each contains {name} {title} {artist} {dedication}. */
    withDedication: string[];
    /** Each contains {name} {title} {artist}. */
    withoutDedication: string[];
    closingLine: string;
  };
  /** Voice id per TtsProvider in use. */
  voices: Partial<Record<VoiceProvider, string>>;
  /**
   * Per segment kind that reads owner-verified lines (a `lines` segment type, such as tip or history-note): templates
   * that wrap the line, each with one {line} placeholder. Absent for a kind: the line is read as written
   * (station-template Req 6.4).
   */
  lineTemplates?: Readonly<Record<string, readonly string[]>>;
}

export interface BannedTermsFile {
  terms: string[];
  /** JS regex sources, flag "i". */
  patterns: string[];
}

export interface ContentRules {
  voiceRules: string;
  bannedTerms: string[];
  bannedPatterns: RegExp[];
  /**
   * The station's name (identity.name of its config): the station the copy prompt names, and the one quoted phrase
   * copy may hold besides the Allowed_Mentions (Req 4.4; station-template Req 2.1). Absent, no quoted phrase but a
   * mention passes.
   */
  stationName?: string;
}

export interface VoiceEntry {
  provider: VoiceProvider;
  voiceId: string;
  licenseName: string;
  /** Model card or license page. */
  licenseUrl: string;
  publicUseAllowed: boolean;
  /** Req 6.6: not a clone of a real, identifiable person. */
  synthetic: true;
  notes?: string;
}

export interface VoiceRegistry {
  voices: VoiceEntry[];
}

/** A Catalog_Track: an approved CC0 music row whose file is in the block's playlist. */
export interface CatalogTrack {
  file: string;
  blockId: BlockId;
  title: string;
  artist: string;
}

/**
 * One planned segment. `K` is PlannedKind for the base pipeline; a plan built from a station's segment types
 * (station-template Req 6.1, 6.3) holds that station's own kinds too, such as "tip" or "history-note".
 */
export interface SegmentPlanItem<K extends string = PlannedKind> {
  segmentId: string;
  personaId: string;
  blockId: BlockId;
  kind: K;
  /** 1-based index within (persona, kind). */
  index: number;
  allowedMentions: string[];
  fallbackIndex: number;
  styleRuleIndexes: number[];
  /** Track intro: the generated music file this intro leads into (generated-music Req 4). */
  trackFile?: string;
  /** Track intro: what the track is, for the prompt (title, mood, tempo, instruments). */
  trackNote?: string;
  /**
   * A kind whose segment type reads lines (source "lines"): the owner-verified line it reads verbatim, at most inside
   * a persona template. The Segment_Generator calls no LlmProvider for it (station-template Req 6.4, 14.6, 15.3).
   */
  line?: PlannedLine;
}

/** The owner-verified line a `lines` plan item reads. */
export interface PlannedLine {
  /** The line's id in its lines file. */
  id: string;
  /** Content-relative path of the lines file, as segmentTypes[].linesFile names it. */
  linesFile: string;
  /** The line as written. */
  text: string;
  /** The persona template that wraps the line, with its {line} placeholder; absent: the line alone. */
  template?: string;
}

/** A planned item of any kind the station declares. */
export type StationPlanItem = SegmentPlanItem<string>;

export interface CopyPrompt {
  persona: Pick<Persona, "personaId" | "displayName" | "tone" | "styleRules">;
  /** A SegmentKind, or a station kind whose segment type is generated (source "llm"). */
  kind: SegmentKind | (string & {});
  allowedMentions: string[];
  maxWords: number;
  contentRules: string;
  /** Track intro: description of the song that plays right after this copy. */
  trackNote?: string;
  /** The station the host is on air for (ContentRules.stationName); the mock LLM names it too. */
  stationName?: string;
}

/** Who wrote a segment's copy: an LLM, the persona's Fallback_Line, or (`lines`) the station's verified line. */
export type CopySource = LlmProviderName | "fallback" | "lines";

export interface DjSegmentGenerator {
  llm: CopySource;
  tts: TtsProviderName | "none";
}

export interface DjSegmentRow extends SegmentRow {
  mentions?: string[];
  generator?: DjSegmentGenerator;
}

export interface DjSegmentManifest {
  segments: DjSegmentRow[];
}

export interface SegmentScript {
  segmentId: string;
  personaId: string;
  blockId: BlockId;
  /** A SegmentKind, or one of the station's own kinds. */
  kind: SegmentKind | (string & {});
  text: string;
  mentions: string[];
  provider: CopySource;
  /** Track intros only. */
  trackFile?: string;
  /** `lines` kinds only: the verified line the text reads, for the owner's review. */
  line?: { id: string; linesFile: string };
}

export type ViolationCode = "empty" | "too-long" | "unknown-mention" | "mention-not-in-text" | "banned-term" | "disallowed-format";

export type ReportCode =
  | "llm-timeout"
  | "llm-rate-limited"
  | "llm-error"
  | ViolationCode
  | "voice-not-allowed"
  | "tts-timeout"
  | "tts-error"
  | "tts-unmeasurable"
  | "length-retry"
  | "too-short"
  | "out-of-bounds";

export interface ReportEntry {
  segmentId: string;
  llm: CopySource;
  /** `rejected`: a `lines` segment whose verified line failed the Copy_Validator; it is omitted, never rewritten. */
  validation: "accepted" | "fallback" | "rejected";
  tts: "audio" | "text-only" | "failed" | "skipped";
  outcome: "written" | "omitted";
  durationMs?: number;
  codes: { code: ReportCode; detail?: string }[];
}

export interface GenerationReport {
  seed: string;
  providers: { llm: LlmProviderName; tts: TtsProviderName };
  segments: ReportEntry[];
  counts: { withAudio: number; textOnly: number; omitted: number; failures: number };
}

/** A listener request accepted to air by the requests feature. */
export interface RequestRecord {
  requestId: string;
  /** Already moderated. */
  displayName: string;
  /** Moderated, may be empty. */
  dedication: string;
  /** Playlist / license manifest path. */
  trackFile: string;
}

export interface RequestRead {
  requestId: string;
  segmentId: string;
  personaId: string;
  blockId: BlockId;
  kind: "request-read";
  text: string;
  mentions: string[];
  durationMs: number;
}
