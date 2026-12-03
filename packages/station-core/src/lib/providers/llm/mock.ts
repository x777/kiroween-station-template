// Mock_LlmProvider (Req 2.5, 2.6): deterministic copy computed only from the prompt, no network.
import { MIN_WORDS_FOR_SEGMENT } from "../../dj/constants";
import { renderPrompt } from "../../dj/copy-prompt";
import type { CopyPrompt, SegmentKind } from "../../dj/types";
import { countWords } from "../../dj/words";
import { createRng, hashSeed } from "../../scheduler/prng";
import type { LlmProvider, LlmResult } from "./types";

/** Brand-free phrase bank: no quote characters, URLs, markup, digits or Banned_Terms (unit-tested). */
export const PHRASE_BANK: Readonly<Record<SegmentKind | "filler", readonly string[]>> = {
  intro: [
    "Welcome in, and settle close to the speaker.",
    "The lamp is on and the room is quiet.",
    "Let the next stretch of music carry you for a while.",
    "Stay with me, there is more music waiting.",
  ],
  "back-announce": [
    "That last song is still drifting around the room.",
    "Let it settle for a moment before the next one.",
    "Another song is already warming up on the dial.",
    "Thank you for staying with me through that one.",
  ],
  "request-read": [
    "A request came in on the line.",
    "Thank you for writing to the station.",
    "This next song is for you.",
  ],
  "hand-off": [
    "The evening host has stepped away from the desk.",
    "The late show begins now, softly.",
    "Keep the lamp low and listen with me.",
    "The night program takes the dial from here.",
  ],
  "station-ident": [
    "You found the station that talks back.",
    "Stay close to the dial.",
    "The signal is warm and steady.",
    "Thank you for tuning in.",
  ],
  filler: ["Stay close.", "Listen.", "Still here.", "More music soon.", "Right here with you."],
};

/** The phrases for a kind. A station's own kind takes the station-ident phrases, which fit any moment. */
const phrasesFor = (kind: string): readonly string[] =>
  Object.hasOwn(PHRASE_BANK, kind) ? PHRASE_BANK[kind as SegmentKind] : PHRASE_BANK["station-ident"];

/** The mock's opening sentence: the station the prompt names (station-template Req 2.1), or a neutral one. */
const stationSentence = (prompt: CopyPrompt) => (prompt.stationName ? `This is ${prompt.stationName}.` : "This is the station.");
/** Mock copy is between MIN_WORDS_FOR_SEGMENT and this many words above it. */
const TARGET_SPREAD_WORDS = 16;

export class MockLlmProvider implements LlmProvider {
  readonly name = "mock" as const;
  readonly network = false;

  async generate(prompt: CopyPrompt): Promise<LlmResult> {
    return { ok: true, text: mockCopy(prompt) };
  }
}

/** The mock's copy for a prompt. Exposed for tests. */
export function mockCopy(prompt: CopyPrompt): string {
  const max = Math.floor(prompt.maxWords);
  const words = (parts: readonly string[]) => countWords(parts.join(" "));
  const opening = stationSentence(prompt);

  if (max < MIN_WORDS_FOR_SEGMENT) {
    // Shortest text that fits; the generator then omits it as below the minimum.
    if (max >= countWords(opening)) return opening;
    return max >= 1 ? "Listen." : "";
  }

  const rendered = renderPrompt(prompt);
  const rng = createRng(prompt.kind, hashSeed(`${rendered.system}\n${rendered.user}`));
  // Say less: aim a little above the minimum, never above maxWords.
  const ceiling = Math.min(max, MIN_WORDS_FOR_SEGMENT + TARGET_SPREAD_WORDS);
  const target = MIN_WORDS_FOR_SEGMENT + rng.pickIndex(ceiling - MIN_WORDS_FOR_SEGMENT + 1);
  const parts: string[] = [opening];
  const fits = (s: string) => words([...parts, s]) <= target;

  for (const m of prompt.allowedMentions) {
    const s = `Coming up, "${m}".`;
    if (fits(s)) parts.push(s);
  }
  const bank = phrasesFor(prompt.kind);
  const order = bank.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = rng.pickIndex(i + 1);
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  for (const i of order) if (fits(bank[i]!)) parts.push(bank[i]!);
  // Top up with short fillers, each at most once, longest first.
  const fillers = [...PHRASE_BANK.filler].sort((a, b) => countWords(b) - countWords(a));
  for (const f of fillers) if (words(parts) < target && fits(f)) parts.push(f);
  return parts.join(" ");
}
