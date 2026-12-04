// Request_Read_Composer (Req 11). Template-based, deterministic, no LLM or TTS call.
import type { LicenseIndex } from "../licenses/types";
import { blockAt, resolveBlockIntervals, utcDateOf } from "../scheduler/blocks";
import { hashSeed } from "../scheduler/prng";
import type { BlockConfig, Playlist } from "../scheduler/types";
import { catalogTracks } from "./catalog";
import { DJ_SEGMENT_MAX_MS, DJ_SEGMENT_MIN_MS, MAX_WORDS_FOR_SEGMENT } from "./constants";
import { validateScript } from "./copy-validator";
import type { ContentRules, Persona, RequestRead, RequestRecord } from "./types";
import { estimateDurationMs } from "./words";

export type RequestReadError = "track-not-in-catalog" | "too-long" | "copy-rejected" | "no-persona";
export type RequestReadResult = { ok: true; read: RequestRead } | { ok: false; error: RequestReadError };

/** Listener text: no double quotes or angle brackets, whitespace collapsed. */
export function sanitizeListenerText(s: string): string {
  return String(s ?? "")
    .replace(/["\u201C\u201D<>]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Dedication as a request read inserts it: sanitized, without the sentence punctuation and spaces at its end, because
 * the persona templates put their own full stop after {dedication}. "Love you." and "Love you" read the same.
 */
export function dedicationForRead(s: string): string {
  return sanitizeListenerText(s).replace(/[\s.,;:!?\u2026]+$/u, "");
}

/** Fill placeholders in one pass so inserted text is never re-scanned for placeholders. */
export function fillTemplate(template: string, values: Record<"name" | "dedication" | "title" | "artist", string>): string {
  return template
    .replace(/\{(name|dedication|title|artist)\}/g, (_, k: keyof typeof values) => values[k])
    .replace(/\s+/g, " ")
    .trim();
}

export function composeRequestRead(input: {
  request: RequestRecord;
  slotStartMs: number;
  personas: readonly Persona[];
  blockConfig: BlockConfig;
  playlist: Playlist;
  licenses: LicenseIndex;
  rules: ContentRules;
}): RequestReadResult {
  const { request, slotStartMs } = input;
  const blockId = blockAt(slotStartMs, resolveBlockIntervals(utcDateOf(slotStartMs), input.blockConfig));
  const personaId = input.blockConfig.blocks.find((b) => b.blockId === blockId)?.personaId;
  const persona = personaId ? input.personas.find((p) => p.personaId === personaId) : undefined;
  if (!persona) return { ok: false, error: "no-persona" };

  const track = catalogTracks(blockId, input.playlist, input.licenses).find((t) => t.file === request.trackFile);
  if (!track) return { ok: false, error: "track-not-in-catalog" };

  const name = sanitizeListenerText(request.displayName);
  const dedication = dedicationForRead(request.dedication);
  const pick = (list: readonly string[]) => list[hashSeed(request.requestId) % list.length]!;
  const values = { name, dedication, title: `"${track.title}"`, artist: track.artist };

  let text = dedication ? fillTemplate(pick(persona.requestRead.withDedication), values) : "";
  if (!text || estimateDurationMs(text) > DJ_SEGMENT_MAX_MS) {
    text = fillTemplate(pick(persona.requestRead.withoutDedication), { ...values, dedication: "" });
  }
  if (estimateDurationMs(text) > DJ_SEGMENT_MAX_MS) return { ok: false, error: "too-long" };
  if (estimateDurationMs(text) < DJ_SEGMENT_MIN_MS) text = `${text} ${persona.requestRead.closingLine}`.trim();
  const durationMs = estimateDurationMs(text);
  if (durationMs > DJ_SEGMENT_MAX_MS) return { ok: false, error: "too-long" };
  if (durationMs < DJ_SEGMENT_MIN_MS) return { ok: false, error: "copy-rejected" };

  const allowed = [track.title, track.artist].filter((s) => s !== "");
  const mentions = allowed.filter((m, i) => text.includes(m) && allowed.indexOf(m) === i);
  const v = validateScript(text, mentions, { allowedMentions: allowed, maxWords: MAX_WORDS_FOR_SEGMENT }, input.rules);
  if (!v.ok) return { ok: false, error: "copy-rejected" };

  return {
    ok: true,
    read: {
      requestId: request.requestId,
      segmentId: `request-${request.requestId}`,
      personaId: persona.personaId,
      blockId,
      kind: "request-read",
      text: v.script.text,
      mentions,
      durationMs: estimateDurationMs(v.script.text),
    },
  };
}
