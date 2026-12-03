// Copy_Prompt construction (Req 3.1). Deterministic rendering to provider-neutral strings.
import { bannedSummary } from "./content-rules";
import { MIN_WORDS_FOR_SEGMENT } from "./constants";
import type { ContentRules, CopyPrompt, Persona, SegmentKind, SegmentPlanItem } from "./types";

/** What each base kind is for. A station's own kinds take purposeOf's generic sentence (station-template Req 6.1, 6.3). */
export const KIND_PURPOSE: Readonly<Record<string, string>> = {
  intro: "Open a stretch of music: greet the listener and set the mood before the next song.",
  "back-announce": "Come back on air after a song ends and gently lead into the next one.",
  "request-read": "Read a listener request on air and introduce the requested song.",
  "hand-off": "Take over the station as the late-night show begins after the evening host leaves.",
  "station-ident": "Say the station name and remind the listener where they are on the dial.",
} satisfies Record<SegmentKind, string>;

/** The purpose the prompt states for a kind: the base kind's own, else a sentence named after the station's kind. */
export function purposeOf(kind: string): string {
  return Object.hasOwn(KIND_PURPOSE, kind) ? KIND_PURPOSE[kind]! : `Deliver the station's ${kind.replace(/-/g, " ")} segment, then lead back into the music.`;
}

export function buildCopyPrompt(item: SegmentPlanItem<string>, persona: Persona, rules: ContentRules, maxWords: number): CopyPrompt {
  const selected = item.styleRuleIndexes.map((i) => persona.styleRules[i]).filter((r): r is string => typeof r === "string");
  return {
    persona: {
      personaId: persona.personaId,
      displayName: persona.displayName,
      tone: persona.tone,
      styleRules: selected.length ? selected : [...persona.styleRules],
    },
    kind: item.kind,
    allowedMentions: [...item.allowedMentions],
    maxWords,
    contentRules: `${rules.voiceRules}\n\n${bannedSummary(rules)}`,
    ...(item.trackNote ? { trackNote: item.trackNote } : {}),
    ...(rules.stationName !== undefined ? { stationName: rules.stationName } : {}),
  };
}

export function renderPrompt(prompt: CopyPrompt): { system: string; user: string } {
  const p = prompt.persona;
  const system = [
    prompt.stationName !== undefined ? `You are ${p.displayName}, a fictional radio host on ${prompt.stationName}.` : `You are ${p.displayName}, a fictional radio host.`,
    `Tone: ${p.tone}`,
    "Style rules:",
    ...p.styleRules.map((r) => `- ${r}`),
    "",
    "Content rules:",
    prompt.contentRules,
  ].join("\n");
  const mentions = prompt.allowedMentions.length
    ? `You may mention only these exact song titles and artists: ${JSON.stringify(prompt.allowedMentions)}.`
    : "Mention no song titles or artists.";
  // Ask for enough words to fill DJ_SEGMENT_MIN_MS (Req 3.1, 7.6); never more than maxWords.
  const minWords = Math.min(MIN_WORDS_FOR_SEGMENT, prompt.maxWords);
  const length =
    minWords < prompt.maxWords
      ? `Write at least ${minWords} and at most ${prompt.maxWords} words of spoken copy as plain text.`
      : `Write at most ${prompt.maxWords} words of spoken copy as plain text.`;
  const user = [
    `Segment kind: ${prompt.kind}. ${purposeOf(prompt.kind)}`,
    ...(prompt.trackNote ? [`This intro leads straight into the next song, which the station made itself. About it: ${prompt.trackNote}. Introduce it by name.`] : []),
    mentions,
    length,
    "Put any song title in double quotes. Use no other double quotes.",
    "No links, email addresses, markup, lists or stage directions. Reply with the spoken words only.",
  ].join("\n");
  return { system, user };
}
