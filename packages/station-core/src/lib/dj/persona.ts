// Persona_Loader (Req 1.2 to 1.6, design decision 6). Pure: callers pass parsed JSON.
import { handOffBlockIds, LEGACY_BLOCK_IDS } from "../scheduler/block-grid";
import type { BlockConfig, BlockId } from "../scheduler/types";
import type { TtsProviderName } from "../providers/tts/types";
import { DJ_SEGMENT_MAX_MS, DJ_SEGMENT_MIN_MS, MAX_WORDS_FOR_SEGMENT, MIN_WORDS_FOR_SEGMENT } from "./constants";
import type { Persona, PlannedKind, VoiceProvider } from "./types";
import { countWords, estimateDurationMs } from "./words";

export type PersonaErrorCode =
  | "missing-field"
  | "wrong-type"
  | "missing-persona"
  | "block-mismatch"
  | "max-words-too-long"
  | "max-words-too-short"
  | "fallback-out-of-bounds"
  | "missing-fallback-kind"
  | "missing-voice"
  | "invalid-template"
  | "request-read-too-short";

export interface PersonaLoadError {
  file: string;
  field?: string;
  code: PersonaErrorCode;
  message: string;
}

export type PersonaParseResult = { ok: true; persona: Persona } | { ok: false; errors: PersonaLoadError[] };

/** Fallback kinds every persona needs; `hand-off` is checked per block in checkPersonas. */
export const REQUIRED_FALLBACK_KINDS: readonly PlannedKind[] = ["intro", "back-announce", "station-ident"];
const ALL_PLANNED: readonly PlannedKind[] = ["intro", "back-announce", "station-ident", "hand-off"];
const PLACEHOLDERS_WITH = ["{name}", "{title}", "{artist}", "{dedication}"];
const PLACEHOLDERS_WITHOUT = ["{name}", "{title}", "{artist}"];

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === "object" && !Array.isArray(x);
const isNonEmptyString = (x: unknown): x is string => typeof x === "string" && x.trim() !== "";

/** Words of a template with every placeholder removed: the least a filled template can say. */
export function templateBaseWords(template: string): number {
  return countWords(template.replace(/\{(name|title|artist|dedication)\}/g, " "));
}

export function personaFileName(personaId: string): string {
  return `content/personas/${personaId}.json`;
}

/**
 * Validate one parsed persona JSON value. Never throws; returns every error found. `blockIds` are the blocks a
 * persona may host: the station grid's blocks (createStation passes them), the legacy evening and late-night by default.
 */
export function parsePersona(
  file: string,
  json: unknown,
  ttsProvidersInUse: readonly TtsProviderName[],
  blockIds: readonly BlockId[] = LEGACY_BLOCK_IDS,
): PersonaParseResult {
  const errors: PersonaLoadError[] = [];
  const err = (field: string | undefined, code: PersonaErrorCode, message: string) =>
    errors.push({ file, ...(field !== undefined ? { field } : {}), code, message: `${file}${field ? ` ${field}` : ""}: ${message}` });

  if (!isObj(json)) {
    err(undefined, "wrong-type", "persona file must be a JSON object");
    return { ok: false, errors };
  }
  const o = json;

  const requireString = (field: string) => {
    if (o[field] === undefined) err(field, "missing-field", "is required");
    else if (!isNonEmptyString(o[field])) err(field, "wrong-type", "must be a non-empty string");
  };
  requireString("personaId");
  requireString("displayName");
  requireString("tone");

  if (o.blockId === undefined) err("blockId", "missing-field", "is required");
  else if (!blockIds.includes(o.blockId as BlockId)) err("blockId", "wrong-type", `must be one of ${blockIds.join(", ")}`);

  if (o.styleRules === undefined) err("styleRules", "missing-field", "is required");
  else if (!Array.isArray(o.styleRules) || o.styleRules.length === 0 || !o.styleRules.every(isNonEmptyString)) {
    err("styleRules", "wrong-type", "must be a non-empty array of non-empty strings");
  }

  let maxWords: number | undefined;
  if (o.maxWords === undefined) err("maxWords", "missing-field", "is required");
  else if (!Number.isInteger(o.maxWords)) err("maxWords", "wrong-type", "must be an integer");
  else if ((o.maxWords as number) > MAX_WORDS_FOR_SEGMENT) {
    err("maxWords", "max-words-too-long", `must be at most ${MAX_WORDS_FOR_SEGMENT} (Estimated_Duration above ${DJ_SEGMENT_MAX_MS} ms)`);
  } else if ((o.maxWords as number) < MIN_WORDS_FOR_SEGMENT) {
    err("maxWords", "max-words-too-short", `must be at least ${MIN_WORDS_FOR_SEGMENT} (Estimated_Duration below ${DJ_SEGMENT_MIN_MS} ms)`);
  } else maxWords = o.maxWords as number;

  // Fallback lines.
  if (o.fallbackLines === undefined) err("fallbackLines", "missing-field", "is required");
  else if (!isObj(o.fallbackLines)) err("fallbackLines", "wrong-type", "must be an object of string arrays");
  else {
    const fl = o.fallbackLines;
    for (const kind of ALL_PLANNED) {
      const field = `fallbackLines.${kind}`;
      const lines = fl[kind];
      if (lines === undefined) {
        if (REQUIRED_FALLBACK_KINDS.includes(kind)) err(field, "missing-fallback-kind", "needs at least one line");
        continue;
      }
      if (!Array.isArray(lines) || !lines.every((l) => typeof l === "string")) {
        err(field, "wrong-type", "must be an array of strings");
        continue;
      }
      if (lines.length === 0) {
        if (REQUIRED_FALLBACK_KINDS.includes(kind)) err(field, "missing-fallback-kind", "needs at least one line");
        continue;
      }
      lines.forEach((line: string, i) => {
        const words = countWords(line);
        const ms = estimateDurationMs(line);
        if ((maxWords !== undefined && words > maxWords) || ms < DJ_SEGMENT_MIN_MS || ms > DJ_SEGMENT_MAX_MS) {
          err(`${field}[${i}]`, "fallback-out-of-bounds", `has ${words} words (${ms} ms); needs ${DJ_SEGMENT_MIN_MS}-${DJ_SEGMENT_MAX_MS} ms and at most maxWords`);
        }
      });
    }
  }

  // Request-read templates.
  if (o.requestRead === undefined) err("requestRead", "missing-field", "is required");
  else if (!isObj(o.requestRead)) err("requestRead", "wrong-type", "must be an object");
  else {
    const rr = o.requestRead;
    let closingWords = 0;
    if (rr.closingLine === undefined) err("requestRead.closingLine", "missing-field", "is required");
    else if (!isNonEmptyString(rr.closingLine)) err("requestRead.closingLine", "wrong-type", "must be a non-empty string");
    else closingWords = countWords(rr.closingLine);
    const closingOk = isNonEmptyString(rr.closingLine);
    for (const [key, needed] of [
      ["withDedication", PLACEHOLDERS_WITH],
      ["withoutDedication", PLACEHOLDERS_WITHOUT],
    ] as const) {
      const field = `requestRead.${key}`;
      const list = rr[key];
      if (list === undefined) {
        err(field, "missing-field", "is required");
        continue;
      }
      if (!Array.isArray(list) || list.length === 0 || !list.every(isNonEmptyString)) {
        err(field, "wrong-type", "must be a non-empty array of non-empty strings");
        continue;
      }
      list.forEach((t: string, i) => {
        const missing = needed.filter((p) => !t.includes(p));
        if (missing.length) err(`${field}[${i}]`, "invalid-template", `is missing ${missing.join(", ")}`);
        if (key === "withoutDedication" && t.includes("{dedication}")) err(`${field}[${i}]`, "invalid-template", "must not use {dedication}");
        if (closingOk && templateBaseWords(t) + closingWords < MIN_WORDS_FOR_SEGMENT) {
          err(`${field}[${i}]`, "request-read-too-short", `plus the closing line is under ${MIN_WORDS_FOR_SEGMENT} words`);
        }
      });
    }
  }

  // Templates that wrap an owner-verified line, per kind that reads lines (station-template Req 6.4). Optional.
  const lineTemplates: Record<string, string[]> = {};
  if (o.lineTemplates !== undefined) {
    if (!isObj(o.lineTemplates)) err("lineTemplates", "wrong-type", "must be an object of string arrays, keyed by segment kind");
    else {
      for (const [kind, list] of Object.entries(o.lineTemplates)) {
        const field = `lineTemplates.${kind}`;
        if (!Array.isArray(list) || list.length === 0 || !list.every(isNonEmptyString)) {
          err(field, "wrong-type", "must be a non-empty array of non-empty strings");
          continue;
        }
        list.forEach((t: string, i) => {
          if (t.split("{line}").length !== 2) err(`${field}[${i}]`, "invalid-template", "must contain {line} exactly once");
        });
        lineTemplates[kind] = [...(list as string[])];
      }
    }
  }

  // Voices.
  if (o.voices === undefined) err("voices", "missing-field", "is required");
  else if (!isObj(o.voices)) err("voices", "wrong-type", "must be an object");
  else {
    for (const [k, v] of Object.entries(o.voices)) {
      if (typeof v !== "string") err(`voices.${k}`, "wrong-type", "must be a string");
    }
    for (const p of ttsProvidersInUse) {
      if (p === "mock") continue;
      if (!isNonEmptyString(o.voices[p])) err(`voices.${p}`, "missing-voice", `needs a voice id for TTS provider "${p}"`);
    }
  }

  if (errors.length) return { ok: false, errors };

  const fl = o.fallbackLines as Obj;
  const fallbackLines: Persona["fallbackLines"] = {};
  for (const kind of ALL_PLANNED) if (Array.isArray(fl[kind])) fallbackLines[kind] = [...(fl[kind] as string[])];
  const rr = o.requestRead as Obj;
  const voices: Persona["voices"] = {};
  for (const [k, v] of Object.entries(o.voices as Obj)) if (k === "cloudflare" || k === "piper" || k === "kokoro") voices[k as VoiceProvider] = v as string;
  return {
    ok: true,
    persona: {
      personaId: o.personaId as string,
      blockId: o.blockId as BlockId,
      displayName: o.displayName as string,
      tone: o.tone as string,
      styleRules: [...(o.styleRules as string[])],
      maxWords: o.maxWords as number,
      fallbackLines,
      requestRead: {
        withDedication: [...(rr.withDedication as string[])],
        withoutDedication: [...(rr.withoutDedication as string[])],
        closingLine: rr.closingLine as string,
      },
      voices,
      ...(o.lineTemplates !== undefined ? { lineTemplates } : {}),
    },
  };
}

/**
 * Cross-check personas against Block_Config (Req 1.4, 1.5). Returns all errors:
 * `missing-persona` for each block whose persona has no file, `block-mismatch` for each persona
 * whose blockId is not the block Block_Config assigns to its id, and `missing-fallback-kind`
 * for the persona of each block that opens with a hand-off (handOffIn, or the legacy `late-night`
 * block) when it has no `hand-off` line (station-template Req 7.1).
 */
export function checkPersonas(personas: readonly Persona[], blockConfig: BlockConfig): PersonaLoadError[] {
  const errors: PersonaLoadError[] = [];
  const blocks = Array.isArray(blockConfig?.blocks) ? blockConfig.blocks : [];
  const reported = new Set<string>();
  for (const b of blocks) {
    if (personas.some((p) => p.personaId === b.personaId)) continue;
    if (reported.has(b.personaId)) continue;
    reported.add(b.personaId);
    const file = personaFileName(b.personaId);
    errors.push({ file, field: "personaId", code: "missing-persona", message: `${file}: no persona file for block "${b.blockId}" (persona "${b.personaId}")` });
  }
  for (const p of personas) {
    const assigned = blocks.filter((b) => b.personaId === p.personaId);
    if (assigned.length && !assigned.some((b) => b.blockId === p.blockId)) {
      const file = personaFileName(p.personaId);
      errors.push({
        file,
        field: "blockId",
        code: "block-mismatch",
        message: `${file} blockId: is "${p.blockId}" but Block_Config assigns "${p.personaId}" to "${assigned.map((b) => b.blockId).join(", ")}"`,
      });
    }
  }
  const needed = new Set<string>();
  for (const id of handOffBlockIds(blockConfig)) {
    const block = blocks.find((b) => b.blockId === id);
    if (!block || needed.has(block.personaId)) continue;
    needed.add(block.personaId);
    const persona = personas.find((p) => p.personaId === block.personaId);
    if (persona && !(persona.fallbackLines["hand-off"]?.length)) {
      const file = personaFileName(persona.personaId);
      errors.push({ file, field: "fallbackLines.hand-off", code: "missing-fallback-kind", message: `${file} fallbackLines.hand-off: the ${id} persona needs a hand-off line` });
    }
  }
  return errors;
}
