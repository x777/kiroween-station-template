// The procedural recipe builder (station-template task 13.3; Req 10.2, 10.6). Pure and deterministic: the same preset,
// tune and seed give the same recipe, so every listener hears the same render. A loop fills exactly its duration, chord
// by chord from the first beat; a tune or stinger plays its notes once and ends with its last release.
import type { ProceduralPreset, ProceduralVoice, TuneFile } from "../config/schema";
import { createRng, hashSeed } from "../scheduler/prng";
import type { ProceduralEvent, ProceduralRecipe } from "./types";

const KEY_PREFIX = "procedural:";
export const proceduralKey = (presetId: string): string => `${KEY_PREFIX}${presetId}`;
export const isProceduralKey = (file: unknown): boolean => typeof file === "string" && file.startsWith(KEY_PREFIX);

/** Timing and loudness differ a little per note, as a player's would. */
const TIMING_JITTER_MS = 8;
const GAIN_JITTER = 0.1;
/** Partials outside this range are left out: nobody hears them. */
export const AUDIBLE_HZ = { min: 20, max: 18_000 } as const;

interface Voice {
  partials: readonly { ratio: number; gain: number; waveform: ProceduralEvent["waveform"]; detuneCents?: number }[];
  envelope: Omit<ProceduralEvent["gain"], "peak">;
  /** How long a struck note sounds before its release, however short its place in the music; 0 for a held voice. */
  ringMs: number;
  lowpassHz?: number;
}

const sine = (ratio: number, gain: number) => ({ ratio, gain, waveform: "sine" as const });
const triangle = (ratio: number, gain: number, detuneCents?: number) => ({ ratio, gain, waveform: "triangle" as const, ...(detuneCents !== undefined ? { detuneCents } : {}) });

const VOICES: Readonly<Record<ProceduralVoice, Voice>> = {
  organ: { partials: [sine(1, 1), sine(2, 0.5), sine(4, 0.25)], envelope: { attackMs: 20, decayMs: 0, sustain: 1, releaseMs: 120 }, ringMs: 0, lowpassHz: 3000 },
  "parlor-piano": { partials: [triangle(1, 1), sine(2, 0.3)], envelope: { attackMs: 5, decayMs: 1200, sustain: 0.2, releaseMs: 200 }, ringMs: 0, lowpassHz: 2500 },
  chime: { partials: [sine(1, 1), sine(2.76, 0.4), sine(5.4, 0.15)], envelope: { attackMs: 2, decayMs: 2000, sustain: 0, releaseMs: 200 }, ringMs: 2000 },
  "lofi-keys": { partials: [triangle(1, 1, -6), triangle(1, 1, 6)], envelope: { attackMs: 15, decayMs: 400, sustain: 0.6, releaseMs: 180 }, ringMs: 0, lowpassHz: 1200 },
  "soft-synth": { partials: [sine(1, 1), triangle(2, 0.2)], envelope: { attackMs: 10, decayMs: 300, sustain: 0.3, releaseMs: 220 }, ringMs: 1000, lowpassHz: 2000 },
};

/** A note in its place: where it starts, how long that place is, and its share of the loudness. */
interface Note {
  midi: number;
  startMs: number;
  slotMs: number;
  share: number;
}

const frequencyOf = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

const chordNotes = (midi: readonly number[], startMs: number, slotMs: number, share: number): Note[] =>
  midi.map((m) => ({ midi: m, startMs, slotMs, share: share / midi.length }));

function loopNotes(preset: Extract<ProceduralPreset, { style: "loop" }>, durationMs: number): Note[] {
  const chordMs = (preset.beatsPerChord * 60_000) / preset.bpm;
  const notes: Note[] = [];
  for (let k = 0; k * chordMs < durationMs; k++) {
    const start = k * chordMs;
    notes.push(...chordNotes(preset.chords[k % preset.chords.length]!, start, Math.min(chordMs, durationMs - start), 1));
  }
  return notes;
}

function tuneNotes(preset: Extract<ProceduralPreset, { style: "tune" }>, tune: TuneFile): Note[] {
  const beatMs = 60_000 / preset.bpm;
  const harmony = [...(tune.harmony ?? [])].sort((a, b) => a.atBeat - b.atBeat);
  // The melody leads: with a harmony under it, it takes 60 % of the loudness.
  const lead = harmony.length ? 0.6 : 1;
  const notes: Note[] = [];
  let beat = 0;
  for (const [midi, beats] of tune.melody) {
    if (midi !== null) notes.push({ midi, startMs: beat * beatMs, slotMs: beats * beatMs, share: lead });
    beat += beats;
  }
  harmony.forEach((chord, i) => {
    const end = Math.min(harmony[i + 1]?.atBeat ?? beat, beat);
    if (chord.atBeat < end) notes.push(...chordNotes(chord.midi, chord.atBeat * beatMs, (end - chord.atBeat) * beatMs, 1 - lead));
  });
  return notes;
}

const stingerNotes = (preset: Extract<ProceduralPreset, { style: "stinger" }>): Note[] =>
  preset.notes.map((midi, i) => ({ midi, startMs: i * preset.noteMs, slotMs: preset.noteMs, share: 1 / preset.notes.length }));

export interface RecipeInput {
  preset: ProceduralPreset;
  /** The note data a `tune` preset plays. */
  tune?: TuneFile;
  /** hashSeed(key) by default, so a preset always renders the same way. */
  seed?: number;
  /** Loops only: another length than the preset's own. */
  durationMs?: number;
}

/** Build a preset's recipe. Throws when a `tune` preset comes without its tune. */
export function buildRecipe({ preset, tune, seed, durationMs }: RecipeInput): ProceduralRecipe {
  const key = proceduralKey(preset.id);
  const voice = VOICES[preset.voice];
  const { releaseMs } = voice.envelope;
  let notes: Note[];
  let totalMs: number;
  if (preset.style === "loop") {
    totalMs = durationMs ?? preset.durationMs;
    notes = loopNotes(preset, totalMs);
  } else {
    if (preset.style === "tune" && !tune) throw new Error(`${key} needs its tune file ${preset.tuneFile}`);
    notes = preset.style === "tune" ? tuneNotes(preset, tune!) : stingerNotes(preset);
    // A beat is rarely a whole number of milliseconds; the 0.001 keeps its rounding from adding one.
    totalMs = Math.ceil(notes.reduce((end, n) => Math.max(end, n.startMs + Math.max(n.slotMs, voice.ringMs) + releaseMs), 0) - 0.001);
  }

  const rng = createRng("recipe", seed ?? hashSeed(key));
  const partialSum = voice.partials.reduce((sum, p) => sum + p.gain, 0);
  const events: ProceduralEvent[] = [];
  for (const note of notes) {
    const startMs = Math.max(0, Math.round(note.startMs + (rng.nextFloat() * 2 - 1) * TIMING_JITTER_MS));
    const loudness = 1 + (rng.nextFloat() * 2 - 1) * GAIN_JITTER;
    // A held note in a loop gives way to the next chord; every note ends, release included, inside the recipe.
    const until = preset.style === "loop" ? note.startMs + note.slotMs : totalMs;
    const ends = Math.min(note.startMs + Math.max(note.slotMs, voice.ringMs) + (preset.style === "loop" ? 0 : releaseMs), until, totalMs);
    const soundsMs = Math.floor(ends - releaseMs - startMs);
    if (soundsMs < 1) continue;
    for (const p of voice.partials) {
      const frequencyHz = frequencyOf(note.midi) * p.ratio;
      if (frequencyHz < AUDIBLE_HZ.min || frequencyHz > AUDIBLE_HZ.max) continue;
      events.push({
        startMs,
        durationMs: soundsMs,
        frequencyHz,
        waveform: p.waveform,
        ...(p.detuneCents !== undefined ? { detuneCents: p.detuneCents } : {}),
        gain: { peak: Math.min(1, (p.gain / partialSum) * note.share * loudness), ...voice.envelope },
      });
    }
  }
  events.sort((a, b) => a.startMs - b.startMs);
  return { key, totalMs, master: { gain: preset.level, ...(voice.lowpassHz !== undefined ? { lowpassHz: voice.lowpassHz } : {}) }, events };
}
