// Where the speech fallback starts reading when a listener joins mid-segment (Req 10.1).
import { countWords } from "./words";

/** Character indexes of sentence starts: 0 and every non-space after `.`, `!` or `?` plus whitespace. */
export function sentenceStarts(text: string): number[] {
  const starts = [0];
  const re = /[.!?]+\s+(?=\S)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) starts.push(m.index + m[0].length);
  return starts;
}

/** Index into text of the sentence start whose estimated start time is nearest offsetMs. Ties go earlier. */
export function speechStartAt(text: string, offsetMs: number, slotDurationMs: number): number {
  if (typeof text !== "string" || text === "" || !(offsetMs > 0)) return 0;
  const total = countWords(text);
  if (total === 0 || !(slotDurationMs > 0)) return 0;
  const perWord = slotDurationMs / total;
  let best = 0;
  let bestDist = Infinity;
  for (const at of sentenceStarts(text)) {
    const startMs = countWords(text.slice(0, at)) * perWord;
    const dist = Math.abs(startMs - offsetMs);
    if (dist < bestDist) {
      best = at;
      bestDist = dist;
    }
  }
  return best;
}
