// Tune files (station-template design, "Procedural audio"; Req 10.2, 14.5): a public-domain melody as note data, which a
// `tune` preset of music.procedural plays. Pure: the loader hands in parsed JSON.
import type { TuneFile } from "./schema";

export type TuneFileResult = { ok: true; tune: TuneFile } | { ok: false; errors: string[] };

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const isText = (x: unknown): x is string => typeof x === "string" && x.trim() !== "";
const isMidi = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 127;
const isBeats = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x > 0;

/** Validate a tune file. Never throws; each error names its field inside the file, such as `melody[3]`. */
export function parseTuneFile(json: unknown): TuneFileResult {
  if (!isObj(json)) return { ok: false, errors: ["must be a JSON object"] };
  const errors: string[] = [];
  for (const key of ["id", "title", "source", "referenceUrl"]) if (!isText(json[key])) errors.push(`${key}: must be a non-empty string`);
  if (!Number.isInteger(json.firstPublished)) errors.push("firstPublished: must be the year the tune was first published");
  const { melody, harmony } = json;
  if (!Array.isArray(melody) || melody.length === 0) errors.push("melody: must be a non-empty list of [midi, beats]");
  else {
    melody.forEach((note: unknown, i) => {
      if (!Array.isArray(note) || note.length !== 2 || !(note[0] === null || isMidi(note[0])) || !isBeats(note[1])) {
        errors.push(`melody[${i}]: must be [midi, beats], with a midi note from 0 to 127 or null for a rest, and beats above 0`);
      }
    });
  }
  if (harmony !== undefined) {
    if (!Array.isArray(harmony)) errors.push("harmony: must be a list of chords");
    else {
      harmony.forEach((chord: unknown, i) => {
        const ok = isObj(chord) && typeof chord.atBeat === "number" && chord.atBeat >= 0 && Array.isArray(chord.midi) && chord.midi.length > 0 && chord.midi.every(isMidi);
        if (!ok) errors.push(`harmony[${i}]: must be { atBeat, midi }, with a beat from 0 and a non-empty list of midi notes`);
      });
    }
  }
  return errors.length ? { ok: false, errors } : { ok: true, tune: json as unknown as TuneFile };
}
