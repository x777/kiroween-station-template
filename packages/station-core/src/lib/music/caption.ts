// What the music model is asked for (generated-music Req 2.2): always instrumental. The caption
// follows the structured format MiniMax-Music3 documents (Global Metadata, Vocal Details, Arrangement).
// The style is the track's block style, music.briefs.<block>.style of the station config (station-template task 9.9).
import type { TrackBrief } from "./types";

export const NO_VOCALS = "Instrumental only: no vocals, no singing, no spoken words.";

/** The caption for one brief, in its block's `style`. */
export function musicCaption(b: TrackBrief, style: string): string {
  return [
    `Global Metadata: ${style.charAt(0).toUpperCase()}${style.slice(1)}. ${b.tempoBpm} BPM. Mood: ${b.mood}.`,
    `Vocal Details: none. ${NO_VOCALS}`,
    `Arrangement: ${b.instruments.join(", ")}. Gentle dynamics, a clean radio-friendly mix, a soft intro and a calm ending.`,
  ].join("\n");
}

const MIDDLE = ["[Instrumental]", "[Solo]", "[Instrumental]", "[Bridge]"];

/**
 * Section tags only, so the model has a structure but no words to sing. About one section per
 * 15 seconds asked for, between 3 and 12 sections.
 */
export function instrumentalLyrics(durationSec: number): string {
  const n = Math.max(3, Math.min(12, Math.round((Number.isFinite(durationSec) ? durationSec : 0) / 15)));
  const lines = ["[Intro]"];
  for (let i = 0; i < n - 2; i++) lines.push(MIDDLE[i % MIDDLE.length]!);
  lines.push("[Outro]");
  return lines.join("\n");
}
