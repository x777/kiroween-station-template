import { SPEECH_WORDS_PER_MINUTE } from "./constants";

const WORD_RE = /[\p{L}\p{N}]/u;

/** Tokens split on whitespace that contain at least one letter or digit. */
export function countWords(text: string): number {
  if (typeof text !== "string") return 0;
  let n = 0;
  for (const token of text.split(/\s+/)) if (token && WORD_RE.test(token)) n++;
  return n;
}

/** Same rule as estimateDurationMs for a word count. */
export function estimateDurationForWords(words: number): number {
  if (!(words > 0)) return 0;
  return Math.ceil((words * 60_000) / SPEECH_WORDS_PER_MINUTE);
}

/** ceil(countWords(text) * 60000 / SPEECH_WORDS_PER_MINUTE). 0 for empty text. */
export function estimateDurationMs(text: string): number {
  return estimateDurationForWords(countWords(text));
}
