// Config_Schema (station-template design, "Station_Config" and "Data Models"; Req 3.1 to 3.11). Types only. A
// station author writes one StationConfig through defineStation; the pure validateStationConfig checks what a type
// cannot express (grid coverage, references, contrast, copy lengths) and returns a ValidStationConfig. Long prose
// (persona lines, request templates, tips, history notes, moderation) stays in the station's content folder and is
// named here by its content-relative path.

/** AM positions are kHz; FM positions are tenths of a MHz, so stepping stays exact in integers (Req 3.2). */
export type DialBand = "AM" | "FM";

/** Identity shown to listeners and used in copy (Req 3.1). */
export interface StationIdentity {
  name: string;
  /** Fictional; checked against real call signs before launch. */
  callSign: string;
  tagline: string;
  /** Era label, for example "1930s American AM". */
  era: string;
  /** The default theme; must be a key of skin.themes. */
  theme: string;
}

/** Dial band and positions as integers in the band unit (Req 3.2). */
export interface DialConfig {
  band: DialBand;
  min: number;
  max: number;
  /** Fine step (arrow keys). */
  step: number;
  /** Coarse step (Page Up and Page Down), a multiple of step. Station-neutral: the core has a default. */
  page?: number;
  /** The station's own frequency, strictly inside the band and reachable from min by step. */
  station: number;
  /** Lock-on range around the station. */
  lockOnHalfWidth: number;
}

/** An ident or bed asset of a block, with its measured length. */
export interface BedConfig {
  /** A public/audio path, or "procedural:<presetId>" for a Tier 1 Web Audio bed. */
  file: string;
  durationMs: number;
}

/**
 * One Program_Block of the Block_Grid (Req 3.4, 5). A block runs from its `start` to the next block's start; the block
 * with the latest start wraps past midnight to the first block's start, so unique valid starts tile the UTC day.
 */
export interface BlockGridEntry {
  id: string;
  /** Show name, for example "Evening show". */
  name: string;
  /** Must be the id of one of personas. */
  personaId: string;
  /** "HH:MM" UTC. */
  start: string;
  /** Must be a key of skin.themes. */
  themeName: string;
  /** Visible show label; "{persona}" stands for the persona's display name. */
  showLabel?: string;
  /** The block opens with a hand-off segment. */
  handOffIn?: boolean;
  /** How long the block's last item may run past the block end. Station-neutral: the core has a default. */
  overrunMs?: number;
  beds: BedConfig[];
  playlistRules: {
    allowDjSlots: boolean;
    /** Music tracks between two mid-block DJ slots (the core default is 2). */
    minTrackGapForDj?: number;
  };
  /** Segment kinds this block uses; each must be declared in segmentTypes. */
  segmentKinds: string[];
  /** Request reads per block occurrence; overrides requests.cadence. */
  requestCadence?: number;
}

export interface PersonaVoiceConfig {
  /** Piper voice id, for example "en_US-ljspeech-high". */
  piper?: string;
  /** Kokoro voice, optionally with a speed, for example "am_michael" or "am_michael@0.92". */
  kokoro?: string;
  /** Workers AI voice, for example "en". */
  cloudflare?: string;
  /** Hints for the browser speechSynthesis fallback. */
  speechSynthesis?: { rate?: number; pitch?: number };
}

/** A host (Req 3.5, 7). Its fallback lines and request-read templates live in the lines file. */
export interface PersonaConfig {
  id: string;
  /** Fictional name. */
  displayName: string;
  /** Tone and description used in prompts. */
  character: string;
  promptStyle: { styleRules: string[]; maxWords: number };
  voice: PersonaVoiceConfig;
  /** Content-relative path of personas/<id>.lines.json: fallbackLines and requestRead. */
  linesFile: string;
}

/** The kinds every station's DJ pipeline knows; a station may declare more, such as tip or history-note. */
export type BaseSegmentKind = "intro" | "back-announce" | "station-ident" | "hand-off" | "request-read";

/**
 * Where a segment kind may air (Req 6.2). The scheduler places a DJ item of the kind only where its placement allows,
 * and the Segment_Plan plans the kind only for blocks where it can air.
 */
export interface SegmentPlacement {
  /** Block ids where this kind may air (default: every block that lists it in segmentKinds). */
  blocks?: string[];
  /**
   * The kind may open a block occurrence: a hand-off opens a block with handOffIn; any other kind, such as an intro,
   * opens a block that has DJ slots and no hand-off.
   */
  atBlockStart?: boolean;
  /** The kind may fill a mid-block DJ slot between two music items (never a hand-off). */
  betweenTracks?: boolean;
  /** Music tracks required between two segments of this kind. */
  minTrackGap?: number;
}

/**
 * A Segment_Type (Req 3.6, 6): generated at build time (`llm`) or read verbatim from owner-verified lines (`lines`).
 * A `request-read` is composed from the persona's request templates when a request airs, whatever its source.
 */
export interface SegmentTypeConfig {
  kind: string;
  source: "llm" | "lines";
  /** Content-relative path of a StationLinesFile; required when source is "lines". */
  linesFile?: string;
  placement: SegmentPlacement;
}

/** The template-brief title bank: patterns use {A} for an adjective and {N} for a noun. */
export interface TitleWords {
  adjectives: string[];
  nouns: string[];
  patterns: string[];
}

/** The music brief of one block (Req 3.7). */
export interface MusicBriefConfig {
  style: string;
  /** [low, high] tempo range in beats per minute. */
  bpm: readonly [number, number];
  moods: string[];
  /** Instrument sets; a template brief uses one set of 1 to 5 instruments. */
  instruments: string[][];
  titleWords: TitleWords;
  /** Suffix of the last-resort title "<adjectives[0]> <nouns[0]> <fallbackSuffix>". */
  fallbackSuffix: string;
  /** Tracks to plan for this block. Station-neutral: the core has a default. */
  count?: number;
}

/** Tier 1 bundled tracks plus browser beds (the default), or Tier 2 tracks rendered on a local ComfyUI. */
export type MusicTier = "bundled" | "generated";

export type ProceduralVoice = "organ" | "parlor-piano" | "chime" | "lofi-keys" | "soft-synth";

/** A Tier 1 Web Audio preset of music.procedural; it adds no media file. */
export type ProceduralPreset =
  | { id: string; style: "tune"; tuneFile: string; voice: ProceduralVoice; bpm: number; level: number }
  | { id: string; style: "loop"; chords: number[][]; beatsPerChord: number; bpm: number; durationMs: number; voice: ProceduralVoice; level: number }
  | { id: string; style: "stinger"; notes: number[]; noteMs: number; voice: ProceduralVoice; level: number };

export interface MusicConfig {
  /** Omitted means "bundled" (Req 10.8). */
  tier?: MusicTier;
  /** Fictional artist credited on generated tracks. */
  houseBand: string;
  /** On-air disclosure of generated music; "{model}" stands for the model names (Req 12.4). */
  creditText: string;
  /** Keyed by block id. */
  briefs: Record<string, MusicBriefConfig>;
  procedural?: { beds: ProceduralPreset[]; stingers: ProceduralPreset[] };
  /** A ComfyUI on this machine only; committed configs leave installPath empty. */
  comfyui?: { url?: string; installPath?: string };
}

/** The eight colour tokens of a theme, each "#rrggbb". */
export interface PaletteTokens {
  background: string;
  surface: string;
  text: string;
  mutedText: string;
  accent: string;
  outline: string;
  lampOn: string;
  lampOff: string;
}

export type SkinEffect = "tubeGlow" | "crackle" | "grain" | "cursorBlink" | "scanlines";

/** A failure notice: an opening in the station's voice and a plain sentence saying what happened and what to do. */
export interface NoticeCopy {
  opening: string;
  plain: string;
}

export interface GuideCopy {
  name: string;
  steps: { id: string; text: string }[];
}

/** The UI theme (Req 3.8, 9). */
export interface SkinConfig {
  /** Keyed by theme name. */
  themes: Record<string, PaletteTokens>;
  /** CSS font stacks: system fonts, or font files under OFL or Apache-2.0. */
  fonts: { display: string; type: string };
  effects: Partial<Record<SkinEffect, boolean>>;
  copy: {
    /** Keyed by failure code; every code needs its notice. */
    notices: Record<string, NoticeCopy>;
    guide: GuideCopy;
    /** Control labels, for example backHome, send and dialUnit. */
    labels: Record<string, string>;
  };
}

/** Visible English strings of the app shell (Req 3.9). */
export interface SiteCopy {
  /** Layout metadata title. */
  title: string;
  /** Layout metadata description. */
  description: string;
  footer?: string;
  disclaimer?: string;
}

/** Request-line limits. Station-neutral: every omitted limit takes the core default. */
export interface RequestLimitsConfig {
  displayNameMax?: number;
  dedicationMax?: number;
  ttlMs?: number;
  airLeadMs?: number;
  perListener?: number;
  perNetwork?: number;
  windowMs?: number;
  queueCapacity?: number;
}

/** Request_Rules (Req 3.10, 8). */
export interface RequestRulesConfig {
  limits?: RequestLimitsConfig;
  /** Content-relative path of the moderation rules, for example "requests/moderation.json". */
  moderationFile: string;
  /** Default request reads per block occurrence (default: unbounded). */
  cadence?: number;
}

/** Every station-specific value the core reads (Req 2.3, 3). */
export interface StationConfig {
  identity: StationIdentity;
  dial: DialConfig;
  /** Scheduler seed: same date, seed and inputs give the same Schedule (Req 3.3). */
  seed: string;
  blocks: BlockGridEntry[];
  personas: PersonaConfig[];
  segmentTypes: SegmentTypeConfig[];
  music: MusicConfig;
  skin: SkinConfig;
  site: SiteCopy;
  requests: RequestRulesConfig;
  /** The station content folder, relative to the app root (Req 3.11). */
  contentDir: string;
}

declare const validStationConfig: unique symbol;

/** A StationConfig that passed validateStationConfig; only the validator hands one out. */
export type ValidStationConfig = StationConfig & { readonly [validStationConfig]: true };

/** One validation problem. `path` is the Field_Path; `message` starts with it and says the problem in plain English. */
export interface ConfigError {
  path: string;
  message: string;
}

/**
 * What apps/<app>/src/station.ts imports and hands to createStation: the raw JSON and text of the station's content
 * folder. The loader parses it with the existing parsers. `lines` and `tunes` are keyed by the content-relative path
 * the config names (linesFile, tuneFile); a missing key is a loader Field_Path error.
 */
export interface StationContent {
  /** personaId → the persona's lines file (fallbackLines, requestRead). */
  personaLines: Record<string, unknown>;
  /** personas/banned-terms.json */
  bannedTerms: unknown;
  /** personas/voices.json, the licence review per voice. */
  voices: unknown;
  /** The file requests.moderationFile names. */
  moderation: unknown;
  /** dj/voice-rules.md; scripts only (prompts), an app may omit it. */
  voiceRules?: string;
  /** schedule/playlist.json */
  playlist: unknown;
  /** The legacy schedule/block-config.json (windows and beds); grid stations list their beds in config.blocks. */
  blockConfig?: unknown;
  /** licenses.json */
  licenses: unknown;
  /** dj-segments/manifest.json */
  segments: unknown;
  /** music/tracks.json; absent means an empty catalog. */
  musicCatalog?: unknown;
  /** linesFile path → StationLinesFile (tips, shout-outs, history notes). */
  lines: Record<string, unknown>;
  /** tuneFile path → TuneFile (Tier 1 note data). */
  tunes?: Record<string, unknown>;
}

/** One owner-written line of a station lines file. It airs only with both verifiedBy and verifiedOn (Req 14.6, 15.3). */
export interface StationLine {
  /** Unique in the file; carried into the Segment_Plan. */
  id: string;
  /** Read verbatim, at most inside a persona "{line}" template. */
  text: string;
  /** The owner who checked the line. */
  verifiedBy?: string;
  /** YYYY-MM-DD. */
  verifiedOn?: string;
  /** Where the fact was checked. */
  sourceUrl?: string;
}

/** The file a segmentTypes[].linesFile names: tips, shout-outs, history notes. */
export interface StationLinesFile {
  lines: StationLine[];
}

/** content/music/procedural/<tune>.json: a public-domain melody as note data (Tier 1). */
export interface TuneFile {
  id: string;
  title: string;
  firstPublished: number;
  source: string;
  referenceUrl: string;
  /** [midi, beats]; a null midi is a rest. Transcribed from a public-domain printing. */
  melody: [midi: number | null, beats: number][];
  /** The station's own chords. */
  harmony?: { atBeat: number; midi: number[] }[];
}
