// Procedural audio (station-template Tier 1; Req 10.2, 10.6): beds and stingers as note data. The pure recipe builder
// turns a preset of music.procedural into a ProceduralRecipe; the browser ports render it with Web Audio, so a station
// ships no media file for them.

/** One sounding partial of a note. */
export interface ProceduralEvent {
  startMs: number;
  /** Until the release starts. */
  durationMs: number;
  frequencyHz: number;
  waveform: "sine" | "triangle";
  detuneCents?: number;
  gain: { peak: number; attackMs: number; decayMs: number; sustain: number; releaseMs: number };
}

export interface ProceduralRecipe {
  /** "procedural:<presetId>", the asset key the schedule and the licence manifest name. */
  key: string;
  /** Exact length; a bed's durationMs equals it. */
  totalMs: number;
  master: { gain: number; lowpassHz?: number };
  /** Sorted by startMs. Every event ends, release included, by totalMs. */
  events: ProceduralEvent[];
}
