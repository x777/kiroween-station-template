// Config_Validator (station-template design, "Config_Validator"; Req 4.1, 4.2, 4.4, 4.5, 5.1, 5.2, 9.2, 10.5, 11.2).
// Hand-written, pure and total: no network, file-system or provider access, no runtime dependency, and it never
// throws. It returns the typed config, or every problem it found; each message starts with the Field_Path and says
// the problem in plain English. The checks run in the design order:
//   1 shape, types and unknown fields   2 identity    3 dial      4 grid           5 persona references
//   6 theme references                 7 segment kinds  8 contrast  9 request limits  10 music  11 ComfyUI url
//   12 copy lengths
// A section that is missing or has the wrong type is reported once, and the checks that need it skip it.
import { DJ_SEGMENT_MAX_MS, DJ_SEGMENT_MIN_MS, MAX_WORDS_FOR_SEGMENT, MIN_WORDS_FOR_SEGMENT } from "../dj/constants";
import { INSTRUMENTS_MAX, MAX_TRACKS_PER_BLOCK } from "../music/constants";
import { GUIDE_STEP_MAX, HAUNTED_MESSAGE_MAX } from "../radio/constants";
import { GUIDE_ORDER } from "../radio/guide";
import { HAUNTED_CODES } from "../radio/notices";
import { contrastRatio } from "../radio/palette";
import { configError } from "./errors";
import type {
  BedConfig,
  BlockGridEntry,
  ConfigError,
  DialConfig,
  GuideCopy,
  MusicBriefConfig,
  MusicConfig,
  NoticeCopy,
  PaletteTokens,
  PersonaConfig,
  PersonaVoiceConfig,
  ProceduralVoice,
  RequestLimitsConfig,
  RequestRulesConfig,
  SegmentPlacement,
  SegmentTypeConfig,
  SiteCopy,
  SkinConfig,
  SkinEffect,
  StationConfig,
  StationIdentity,
  TitleWords,
  ValidStationConfig,
} from "./schema";

export type ConfigValidation = { ok: true; config: ValidStationConfig } | { ok: false; errors: ConfigError[] };

type Obj = Record<string, unknown>;

/** The field names of a schema type; `Record<keyof T, true>` makes the compiler reject a missing or extra name. */
const fieldsOf = <T>(shape: Record<keyof T, true>): readonly string[] => Object.keys(shape);

const TOP_KEYS = fieldsOf<StationConfig>({
  identity: true, dial: true, seed: true, blocks: true, personas: true, segmentTypes: true,
  music: true, skin: true, site: true, requests: true, contentDir: true,
});
const IDENTITY_KEYS = fieldsOf<StationIdentity>({ name: true, callSign: true, tagline: true, era: true, theme: true });
const DIAL_KEYS = fieldsOf<DialConfig>({ band: true, min: true, max: true, step: true, page: true, station: true, lockOnHalfWidth: true });
const BLOCK_KEYS = fieldsOf<BlockGridEntry>({
  id: true, name: true, personaId: true, start: true, themeName: true, showLabel: true, handOffIn: true,
  overrunMs: true, beds: true, playlistRules: true, segmentKinds: true, requestCadence: true,
});
const BED_KEYS = fieldsOf<BedConfig>({ file: true, durationMs: true });
const PLAYLIST_RULE_KEYS = fieldsOf<BlockGridEntry["playlistRules"]>({ allowDjSlots: true, minTrackGapForDj: true });
const PERSONA_KEYS = fieldsOf<PersonaConfig>({ id: true, displayName: true, character: true, promptStyle: true, voice: true, linesFile: true });
const PROMPT_STYLE_KEYS = fieldsOf<PersonaConfig["promptStyle"]>({ styleRules: true, maxWords: true });
const VOICE_KEYS = fieldsOf<PersonaVoiceConfig>({ piper: true, cloudflare: true, kokoro: true, speechSynthesis: true });
const SPEECH_KEYS = fieldsOf<NonNullable<PersonaVoiceConfig["speechSynthesis"]>>({ rate: true, pitch: true });
const SEGMENT_TYPE_KEYS = fieldsOf<SegmentTypeConfig>({ kind: true, source: true, linesFile: true, placement: true });
const PLACEMENT_KEYS = fieldsOf<SegmentPlacement>({ blocks: true, atBlockStart: true, betweenTracks: true, minTrackGap: true });
const MUSIC_KEYS = fieldsOf<MusicConfig>({ tier: true, houseBand: true, creditText: true, briefs: true, procedural: true, comfyui: true });
const BRIEF_KEYS = fieldsOf<MusicBriefConfig>({
  style: true, bpm: true, moods: true, instruments: true, titleWords: true, fallbackSuffix: true, count: true,
});
const TITLE_WORD_KEYS = fieldsOf<TitleWords>({ adjectives: true, nouns: true, patterns: true });
const PROCEDURAL_LISTS = fieldsOf<NonNullable<MusicConfig["procedural"]>>({ beds: true, stingers: true });
const PRESET_KEYS = {
  tune: ["id", "style", "tuneFile", "voice", "bpm", "level"],
  loop: ["id", "style", "chords", "beatsPerChord", "bpm", "durationMs", "voice", "level"],
  stinger: ["id", "style", "notes", "noteMs", "voice", "level"],
} as const;
const ANY_PRESET_KEYS = [...new Set(Object.values(PRESET_KEYS).flat())];
const PRESET_STYLES = ["tune", "loop", "stinger"] as const;
const VOICES: readonly ProceduralVoice[] = ["organ", "parlor-piano", "chime", "lofi-keys", "soft-synth"];
const COMFYUI_KEYS = fieldsOf<NonNullable<MusicConfig["comfyui"]>>({ url: true, installPath: true });
const SKIN_KEYS = fieldsOf<SkinConfig>({ themes: true, fonts: true, effects: true, copy: true });
const PALETTE_KEYS = fieldsOf<PaletteTokens>({
  background: true, surface: true, text: true, mutedText: true, accent: true, outline: true, lampOn: true, lampOff: true,
}) as readonly (keyof PaletteTokens)[];
const FONT_KEYS = fieldsOf<SkinConfig["fonts"]>({ display: true, type: true });
const EFFECT_KEYS = fieldsOf<Record<SkinEffect, boolean>>({ tubeGlow: true, crackle: true, grain: true, cursorBlink: true, scanlines: true });
const COPY_KEYS = fieldsOf<SkinConfig["copy"]>({ notices: true, guide: true, labels: true });
const NOTICE_KEYS = fieldsOf<NoticeCopy>({ opening: true, plain: true });
const GUIDE_KEYS = fieldsOf<GuideCopy>({ name: true, steps: true });
const GUIDE_STEP_KEYS = fieldsOf<GuideCopy["steps"][number]>({ id: true, text: true });
const SITE_KEYS = fieldsOf<SiteCopy>({ title: true, description: true, footer: true, disclaimer: true });
const REQUEST_KEYS = fieldsOf<RequestRulesConfig>({ limits: true, moderationFile: true, cadence: true });
const LIMIT_KEYS = fieldsOf<RequestLimitsConfig>({
  displayNameMax: true, dedicationMax: true, ttlMs: true, airLeadMs: true,
  perListener: true, perNetwork: true, windowMs: true, queueCapacity: true,
});

/** Text and muted text need 4.5:1 on the background and the surface; the accent and the outline need 3:1 (Req 9.2). */
const CONTRAST_PAIRS: readonly (readonly [keyof PaletteTokens, number])[] = [
  ["text", 4.5],
  ["mutedText", 4.5],
  ["accent", 3],
  ["outline", 3],
];

/** Ids of blocks, personas, themes, segment kinds and presets: lowercase words joined by hyphens. */
const ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** 00:00 to 23:59, two digits each, the form the scheduler's parseHhMm reads. */
const HHMM_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const PATH_KEY_RE = /^[A-Za-z_$][\w$-]*$/;
const LOOPBACK_V4 = /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;

const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
/** An own value only, so inherited names such as "constructor" never count as fields. */
const get = (o: Obj, key: string): unknown => (Object.prototype.hasOwnProperty.call(o, key) ? o[key] : undefined);
const isText = (x: unknown): x is string => typeof x === "string" && x.trim() !== "";
const quote = (s: string) => JSON.stringify(s);

/** The Field_Path of `key` under `parent`: `blocks[2]`, `skin.themes.late-night`, `music.briefs["a b"]`. */
export function fieldPath(parent: string, key: string | number): string {
  if (typeof key === "number") return `${parent}[${key}]`;
  if (PATH_KEY_RE.test(key)) return parent ? `${parent}.${key}` : key;
  return `${parent}[${quote(key)}]`;
}

/** A short description of any value for a message; it never calls the value's own methods. */
export function describeValue(x: unknown): string {
  if (typeof x === "string") return quote(x.length > 48 ? `${x.slice(0, 45)}...` : x);
  if (typeof x === "number" || typeof x === "boolean" || typeof x === "bigint") return String(x);
  if (x === null) return "null";
  if (x === undefined) return "nothing";
  if (Array.isArray(x)) return "a list";
  if (typeof x === "object") return "an object";
  return `a ${typeof x}`;
}

/**
 * The rule of the ComfyUI provider's parseLocalUrl: an http or https server on this machine (localhost, 127.x.x.x or
 * ::1) with no credentials. A bare host such as "127.0.0.1:8188" counts as http (Req 10.5, 11.2).
 */
export function isLoopbackUrl(text: string): boolean {
  let u: URL;
  try {
    u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`);
  } catch {
    return false;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return false;
  const host = u.hostname.toLowerCase();
  const v4 = LOOPBACK_V4.test(host) && host.split(".").every((part) => Number(part) <= 255);
  return (host === "localhost" || host === "[::1]" || v4) && !u.username && !u.password;
}

class Problems {
  readonly errors: ConfigError[] = [];
  add(path: string, problem: string): void {
    this.errors.push(configError(path, problem));
  }
}

// ---------- Field readers: each reports what is wrong and returns undefined, so later checks skip the field ----------

type Member = { path: string; value: unknown };

/** `o[key]` with its Field_Path; reports a required member that is missing. */
function member(p: Problems, o: Obj, parent: string, key: string, optional = false): Member | undefined {
  const path = fieldPath(parent, key);
  const value = get(o, key);
  if (value !== undefined) return { path, value };
  if (!optional) p.add(path, "is required.");
  return undefined;
}

function asObject(p: Problems, value: unknown, path: string): Obj | undefined {
  if (isObj(value)) return value;
  p.add(path, value === undefined ? "is required." : `must be an object, got ${describeValue(value)}.`);
  return undefined;
}

function objectAt(p: Problems, o: Obj, parent: string, key: string, optional = false): { path: string; obj: Obj } | undefined {
  const m = member(p, o, parent, key, optional);
  if (!m) return undefined;
  const obj = asObject(p, m.value, m.path);
  return obj ? { path: m.path, obj } : undefined;
}

function listAt(
  p: Problems,
  o: Obj,
  parent: string,
  key: string,
  opts: { optional?: boolean; emptyProblem?: string } = {},
): { path: string; items: readonly unknown[] } | undefined {
  const m = member(p, o, parent, key, opts.optional);
  if (!m) return undefined;
  if (!Array.isArray(m.value)) {
    p.add(m.path, `must be a list, got ${describeValue(m.value)}.`);
    return undefined;
  }
  if (opts.emptyProblem !== undefined && m.value.length === 0) {
    p.add(m.path, opts.emptyProblem);
    return undefined;
  }
  return { path: m.path, items: m.value };
}

function textAt(p: Problems, o: Obj, parent: string, key: string, optional = false): string | undefined {
  const m = member(p, o, parent, key, optional);
  if (!m) return undefined;
  if (isText(m.value)) return m.value;
  p.add(m.path, `must be a non-empty string, got ${describeValue(m.value)}.`);
  return undefined;
}

/** A non-empty list of non-empty strings (or any length when no emptyProblem is given), with each item's path. */
function textListAt(p: Problems, o: Obj, parent: string, key: string, opts: { optional?: boolean; emptyProblem?: string } = {}) {
  const list = listAt(p, o, parent, key, opts);
  if (!list) return undefined;
  const out: { path: string; value: string }[] = [];
  for (let i = 0; i < list.items.length; i++) {
    const path = fieldPath(list.path, i);
    const value = list.items[i];
    if (isText(value)) out.push({ path, value });
    else p.add(path, `must be a non-empty string, got ${describeValue(value)}.`);
  }
  return out;
}

function idAt(p: Problems, o: Obj, parent: string, key: string, example: string): string | undefined {
  const id = textAt(p, o, parent, key);
  if (id === undefined) return undefined;
  if (ID_RE.test(id)) return id;
  p.add(fieldPath(parent, key), `${quote(id)} must be a lowercase id of letters, digits and hyphens, such as ${quote(example)}.`);
  return undefined;
}

/** A content-relative file path: not absolute and never above the content folder. */
function contentPathAt(p: Problems, o: Obj, parent: string, key: string, example: string, optional = false): string | undefined {
  const value = textAt(p, o, parent, key, optional);
  if (value === undefined) return undefined;
  if (/^(?:[a-z]:)?[\\/]/i.test(value) || value.split(/[\\/]/).includes("..")) {
    p.add(fieldPath(parent, key), `${quote(value)} must be a relative path that stays inside its folder, such as ${quote(example)}.`);
    return undefined;
  }
  return value;
}

function intValue(p: Problems, value: unknown, path: string, opts: { min?: number; max?: number } = {}): number | undefined {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    p.add(path, `must be a whole number, got ${describeValue(value)}.`);
    return undefined;
  }
  if (opts.min !== undefined && value < opts.min) {
    p.add(path, opts.min === 1 ? `must be a positive whole number, got ${value}.` : `must be ${opts.min} or more, got ${value}.`);
    return undefined;
  }
  if (opts.max !== undefined && value > opts.max) {
    p.add(path, `must be ${opts.max} or less, got ${value}.`);
    return undefined;
  }
  return value;
}

function intAt(p: Problems, o: Obj, parent: string, key: string, opts: { optional?: boolean; min?: number; max?: number } = {}) {
  const m = member(p, o, parent, key, opts.optional);
  return m ? intValue(p, m.value, m.path, opts) : undefined;
}

/** A finite number, above `above` (exclusive) or from `min` (inclusive), up to `max`. */
function numAt(p: Problems, o: Obj, parent: string, key: string, opts: { optional?: boolean; above?: number; min?: number; max?: number }) {
  const m = member(p, o, parent, key, opts.optional);
  if (!m) return undefined;
  const v = m.value;
  if (typeof v !== "number" || !Number.isFinite(v)) {
    p.add(m.path, `must be a number, got ${describeValue(v)}.`);
    return undefined;
  }
  const low = opts.above !== undefined ? v <= opts.above : opts.min !== undefined && v < opts.min;
  if (low || (opts.max !== undefined && v > opts.max)) {
    const range =
      opts.above !== undefined
        ? `above ${opts.above}${opts.max !== undefined ? ` and at most ${opts.max}` : ""}`
        : opts.max !== undefined
          ? `from ${opts.min ?? 0} to ${opts.max}`
          : `${opts.min} or more`;
    p.add(m.path, `must be ${range}, got ${v}.`);
    return undefined;
  }
  return v;
}

function boolAt(p: Problems, o: Obj, parent: string, key: string, optional = false): boolean | undefined {
  const m = member(p, o, parent, key, optional);
  if (!m) return undefined;
  if (typeof m.value === "boolean") return m.value;
  p.add(m.path, `must be true or false, got ${describeValue(m.value)}.`);
  return undefined;
}

function oneOfAt<T extends string>(p: Problems, o: Obj, parent: string, key: string, allowed: readonly T[], optional = false): T | undefined {
  const m = member(p, o, parent, key, optional);
  if (!m) return undefined;
  if (typeof m.value === "string" && (allowed as readonly string[]).includes(m.value)) return m.value as T;
  const choices = allowed.length === 2 ? `${quote(allowed[0]!)} or ${quote(allowed[1]!)}` : `one of ${allowed.map(quote).join(", ")}`;
  p.add(m.path, `must be ${choices}, got ${describeValue(m.value)}.`);
  return undefined;
}

/** Reports every field of `o` that its section does not define (typos would otherwise be ignored silently). */
function knownKeys(p: Problems, o: Obj, path: string, allowed: readonly string[], what: string): void {
  for (const key of Object.keys(o)) {
    if (!allowed.includes(key)) p.add(fieldPath(path, key), `is not a field of ${what}; use ${allowed.join(", ")}.`);
  }
}

// ---------- Sections ----------

interface BlockView {
  path: string;
  id?: string;
  personaId?: string;
  themeName?: string;
  kinds: { path: string; value: string }[];
}

interface GridView {
  blocks: BlockView[];
  /** The block ids, or undefined when `blocks` itself is unusable (then references to blocks are not checked). */
  ids?: Set<string>;
}

/** 1. The fields with no later check: seed, contentDir and site. */
function checkTopLevel(p: Problems, raw: Obj): void {
  knownKeys(p, raw, "", TOP_KEYS, "a Station_Config");
  textAt(p, raw, "", "seed");
  contentPathAt(p, raw, "", "contentDir", "content");
  const site = objectAt(p, raw, "", "site");
  if (site) {
    knownKeys(p, site.obj, site.path, SITE_KEYS, "site");
    textAt(p, site.obj, site.path, "title");
    textAt(p, site.obj, site.path, "description");
    textAt(p, site.obj, site.path, "footer", true);
    textAt(p, site.obj, site.path, "disclaimer", true);
  }
}

/** 2. Identity strings. Returns the default theme for check 6. */
function checkIdentity(p: Problems, raw: Obj): Member | undefined {
  const identity = objectAt(p, raw, "", "identity");
  if (!identity) return undefined;
  knownKeys(p, identity.obj, identity.path, IDENTITY_KEYS, "identity");
  for (const key of ["name", "callSign", "tagline", "era"]) textAt(p, identity.obj, identity.path, key);
  const theme = textAt(p, identity.obj, identity.path, "theme");
  return theme === undefined ? undefined : { path: fieldPath(identity.path, "theme"), value: theme };
}

/** 3. Dial integers and ordering: the station lies inside the band and every position is reachable by step. */
function checkDial(p: Problems, raw: Obj): void {
  const dial = objectAt(p, raw, "", "dial");
  if (!dial) return;
  const d = dial.obj;
  const at = (key: string) => fieldPath(dial.path, key);
  knownKeys(p, d, dial.path, DIAL_KEYS, "dial");
  oneOfAt(p, d, dial.path, "band", ["AM", "FM"]);
  const min = intAt(p, d, dial.path, "min");
  const max = intAt(p, d, dial.path, "max");
  const step = intAt(p, d, dial.path, "step", { min: 1 });
  const page = intAt(p, d, dial.path, "page", { optional: true, min: 1 });
  const station = intAt(p, d, dial.path, "station");
  intAt(p, d, dial.path, "lockOnHalfWidth", { min: 0 });

  const band = min !== undefined && max !== undefined && min < max;
  if (min !== undefined && max !== undefined && !band) p.add(at("max"), `${max} must be greater than dial.min ${min}.`);
  if (band && station !== undefined) {
    if (station < min || station > max) p.add(at("station"), `${station} is outside the band [${min}, ${max}].`);
    else if (station === min || station === max) p.add(at("station"), `${station} sits on the edge of the band [${min}, ${max}]; put the station inside it.`);
  }
  if (step !== undefined && min !== undefined) {
    if (station !== undefined && station > min && (station - min) % step !== 0) {
      p.add(at("step"), `station ${station} is not reachable from min ${min} by step ${step} (${station} − ${min} = ${station - min} is not divisible by ${step}).`);
    }
    if (band && (max - min) % step !== 0) {
      p.add(at("step"), `max ${max} is not reachable from min ${min} by step ${step} (${max} − ${min} = ${max - min} is not divisible by ${step}).`);
    }
  }
  if (step !== undefined && page !== undefined && page % step !== 0) p.add(at("page"), `${page} is not a multiple of dial.step ${step}.`);
}

/**
 * 4. The Block_Grid: at least one block, unique ids, valid and unique HH:MM starts. Sorted unique starts, each block
 * ending at the next start and the latest wrapping to the first, tile the day with no gap or overlap by construction,
 * so unique valid starts are the coverage check (Req 5.1, 5.2).
 */
function checkGrid(p: Problems, raw: Obj): GridView {
  const list = listAt(p, raw, "", "blocks", { emptyProblem: "needs at least one block; the blocks tile the 24-hour UTC day." });
  if (!list) return { blocks: [] };
  const view: GridView = { blocks: [], ids: new Set() };
  const firstId = new Map<string, number>();
  const firstStart = new Map<string, number>();
  for (let i = 0; i < list.items.length; i++) {
    const path = fieldPath(list.path, i);
    const block: BlockView = { path, kinds: [] };
    view.blocks.push(block);
    const b = asObject(p, list.items[i], path);
    if (!b) continue;
    knownKeys(p, b, path, BLOCK_KEYS, "a block");

    const id = idAt(p, b, path, "id", "evening-show");
    if (id !== undefined) {
      const first = firstId.get(id);
      if (first !== undefined) p.add(fieldPath(path, "id"), `${quote(id)} duplicates blocks[${first}].id; each block needs a unique id.`);
      else firstId.set(id, i);
      view.ids!.add(id);
      block.id = id;
    }
    textAt(p, b, path, "name");
    block.personaId = textAt(p, b, path, "personaId");

    const start = member(p, b, path, "start");
    if (start) {
      if (typeof start.value !== "string") p.add(start.path, `must be an HH:MM UTC time such as "23:00", got ${describeValue(start.value)}.`);
      else if (!HHMM_RE.test(start.value)) p.add(start.path, `${quote(start.value)} is not a valid HH:MM UTC time.`);
      else {
        const first = firstStart.get(start.value);
        if (first !== undefined) p.add(start.path, `${quote(start.value)} duplicates blocks[${first}].start; each block needs a unique start.`);
        else firstStart.set(start.value, i);
      }
    }

    block.themeName = textAt(p, b, path, "themeName");
    textAt(p, b, path, "showLabel", true);
    boolAt(p, b, path, "handOffIn", true);
    intAt(p, b, path, "overrunMs", { optional: true, min: 0 });

    const beds = listAt(p, b, path, "beds");
    for (let j = 0; beds && j < beds.items.length; j++) {
      const bedPath = fieldPath(beds.path, j);
      const bed = asObject(p, beds.items[j], bedPath);
      if (!bed) continue;
      knownKeys(p, bed, bedPath, BED_KEYS, "a bed");
      textAt(p, bed, bedPath, "file");
      intAt(p, bed, bedPath, "durationMs", { min: 1 });
    }

    const rules = objectAt(p, b, path, "playlistRules");
    if (rules) {
      knownKeys(p, rules.obj, rules.path, PLAYLIST_RULE_KEYS, "playlistRules");
      boolAt(p, rules.obj, rules.path, "allowDjSlots");
      intAt(p, rules.obj, rules.path, "minTrackGapForDj", { optional: true, min: 0 });
    }

    const seen = new Set<string>();
    for (const kind of textListAt(p, b, path, "segmentKinds") ?? []) {
      if (seen.has(kind.value)) p.add(kind.path, `${quote(kind.value)} is listed twice.`);
      else {
        seen.add(kind.value);
        block.kinds.push(kind);
      }
    }
    intAt(p, b, path, "requestCadence", { optional: true, min: 1 });
  }
  return view;
}

/** 5. Personas: unique ids, prompt style and voice, then every block's personaId. */
function checkPersonas(p: Problems, raw: Obj, grid: GridView): void {
  const list = listAt(p, raw, "", "personas", { emptyProblem: "needs at least one persona to host the blocks." });
  if (!list) return;
  const ids = new Map<string, number>();
  for (let i = 0; i < list.items.length; i++) {
    const path = fieldPath(list.path, i);
    const persona = asObject(p, list.items[i], path);
    if (!persona) continue;
    knownKeys(p, persona, path, PERSONA_KEYS, "a persona");
    const id = idAt(p, persona, path, "id", "evening-host");
    if (id !== undefined) {
      const first = ids.get(id);
      if (first !== undefined) p.add(fieldPath(path, "id"), `${quote(id)} duplicates personas[${first}].id; each persona needs a unique id.`);
      else ids.set(id, i);
    }
    textAt(p, persona, path, "displayName");
    textAt(p, persona, path, "character");

    const style = objectAt(p, persona, path, "promptStyle");
    if (style) {
      knownKeys(p, style.obj, style.path, PROMPT_STYLE_KEYS, "promptStyle");
      textListAt(p, style.obj, style.path, "styleRules", { emptyProblem: "needs at least one style rule." });
      const maxWords = member(p, style.obj, style.path, "maxWords");
      if (maxWords) {
        const n = intValue(p, maxWords.value, maxWords.path);
        if (n !== undefined && (n < MIN_WORDS_FOR_SEGMENT || n > MAX_WORDS_FOR_SEGMENT)) {
          p.add(
            maxWords.path,
            `must be ${MIN_WORDS_FOR_SEGMENT} to ${MAX_WORDS_FOR_SEGMENT} words, so a segment lasts ${DJ_SEGMENT_MIN_MS} to ${DJ_SEGMENT_MAX_MS} ms; got ${n}.`,
          );
        }
      }
    }

    const voice = objectAt(p, persona, path, "voice");
    if (voice) {
      knownKeys(p, voice.obj, voice.path, VOICE_KEYS, "a persona voice");
      textAt(p, voice.obj, voice.path, "piper", true);
      textAt(p, voice.obj, voice.path, "cloudflare", true);
      textAt(p, voice.obj, voice.path, "kokoro", true);
      const speech = objectAt(p, voice.obj, voice.path, "speechSynthesis", true);
      if (speech) {
        knownKeys(p, speech.obj, speech.path, SPEECH_KEYS, "speechSynthesis");
        numAt(p, speech.obj, speech.path, "rate", { optional: true, min: 0.1, max: 10 });
        numAt(p, speech.obj, speech.path, "pitch", { optional: true, min: 0, max: 2 });
      }
    }
    contentPathAt(p, persona, path, "linesFile", "personas/evening-host.lines.json");
  }
  for (const block of grid.blocks) {
    if (block.personaId !== undefined && !ids.has(block.personaId)) {
      p.add(fieldPath(block.path, "personaId"), `${quote(block.personaId)} is not defined in personas.`);
    }
  }
}

/** 6. Themes: names, the eight #rrggbb tokens, then identity.theme and every block's themeName. */
function checkThemes(p: Problems, skin: Obj | undefined, defaultTheme: Member | undefined, grid: GridView): Map<string, PaletteTokens> {
  const palettes = new Map<string, PaletteTokens>();
  if (!skin) return palettes;
  const themes = objectAt(p, skin, "skin", "themes");
  if (!themes) return palettes;
  const names = Object.keys(themes.obj);
  if (names.length === 0) p.add(themes.path, "needs at least one theme.");
  for (const name of names) {
    const path = fieldPath(themes.path, name);
    if (!ID_RE.test(name)) p.add(path, `${quote(name)} must be a lowercase id of letters, digits and hyphens, such as "evening".`);
    const theme = asObject(p, get(themes.obj, name), path);
    if (!theme) continue;
    knownKeys(p, theme, path, PALETTE_KEYS, "a palette");
    const tokens: Partial<PaletteTokens> = {};
    for (const token of PALETTE_KEYS) {
      const m = member(p, theme, path, token);
      if (!m) continue;
      if (typeof m.value === "string" && HEX_RE.test(m.value)) tokens[token] = m.value;
      else p.add(m.path, `must be a #rrggbb colour, got ${describeValue(m.value)}.`);
    }
    if (PALETTE_KEYS.every((token) => tokens[token] !== undefined)) palettes.set(name, tokens as PaletteTokens);
  }
  const known = new Set(names);
  if (defaultTheme && !known.has(defaultTheme.value as string)) {
    p.add(defaultTheme.path, `${quote(defaultTheme.value as string)} is not a theme in skin.themes.`);
  }
  for (const block of grid.blocks) {
    if (block.themeName !== undefined && !known.has(block.themeName)) {
      p.add(fieldPath(block.path, "themeName"), `${quote(block.themeName)} is not a theme in skin.themes.`);
    }
  }
  return palettes;
}

/**
 * 7. Segment kinds: unique declared kinds, a lines file for every `lines` kind, placements that name grid blocks, and
 * every block's segmentKinds declared. Base kinds are recognised and station kinds are allowed (Req 6.3, 6.4).
 */
function checkSegmentKinds(p: Problems, raw: Obj, grid: GridView): void {
  const list = listAt(p, raw, "", "segmentTypes");
  if (!list) return;
  const kinds = new Map<string, number>();
  for (let i = 0; i < list.items.length; i++) {
    const path = fieldPath(list.path, i);
    const type = asObject(p, list.items[i], path);
    if (!type) continue;
    knownKeys(p, type, path, SEGMENT_TYPE_KEYS, "a segment type");
    const kind = idAt(p, type, path, "kind", "history-note");
    if (kind !== undefined) {
      const first = kinds.get(kind);
      if (first !== undefined) p.add(fieldPath(path, "kind"), `${quote(kind)} duplicates segmentTypes[${first}].kind; declare each kind once.`);
      else kinds.set(kind, i);
    }
    const source = oneOfAt(p, type, path, "source", ["llm", "lines"]);
    const linesFile = contentPathAt(p, type, path, "linesFile", "dj/lines/history-notes.json", true);
    if (source === "lines" && linesFile === undefined && get(type, "linesFile") === undefined) {
      p.add(fieldPath(path, "linesFile"), `is required for a "lines" kind; name the lines file it reads, such as "dj/lines/history-notes.json".`);
    }
    const placement = objectAt(p, type, path, "placement");
    if (placement) {
      knownKeys(p, placement.obj, placement.path, PLACEMENT_KEYS, "placement");
      for (const block of textListAt(p, placement.obj, placement.path, "blocks", { optional: true }) ?? []) {
        if (grid.ids && !grid.ids.has(block.value)) p.add(block.path, `${quote(block.value)} is not a block in the grid.`);
      }
      boolAt(p, placement.obj, placement.path, "atBlockStart", true);
      boolAt(p, placement.obj, placement.path, "betweenTracks", true);
      intAt(p, placement.obj, placement.path, "minTrackGap", { optional: true, min: 0 });
    }
  }
  for (const block of grid.blocks) {
    for (const kind of block.kinds) {
      if (!kinds.has(kind.value)) p.add(kind.path, `${quote(kind.value)} is not declared in segmentTypes.`);
    }
  }
}

/** 8. WCAG contrast of every complete theme, with the existing contrastRatio (Req 9.2). */
function checkContrast(p: Problems, palettes: ReadonlyMap<string, PaletteTokens>): void {
  for (const [name, theme] of palettes) {
    for (const [fg, minimum] of CONTRAST_PAIRS) {
      for (const bg of ["background", "surface"] as const) {
        const ratio = contrastRatio(theme[fg], theme[bg]);
        if (ratio < minimum) {
          const shown = (Math.floor(ratio * 10) / 10).toFixed(1);
          p.add(fieldPath("skin.themes", name), `${fg} ${theme[fg]} on ${bg} ${theme[bg]} has contrast ${shown}:1, below the ${minimum}:1 minimum.`);
        }
      }
    }
  }
}

/** 9. Request limits: every limit given is a positive whole number; omitted limits take the core defaults. */
function checkRequests(p: Problems, raw: Obj): void {
  const requests = objectAt(p, raw, "", "requests");
  if (!requests) return;
  knownKeys(p, requests.obj, requests.path, REQUEST_KEYS, "requests");
  const limits = objectAt(p, requests.obj, requests.path, "limits", true);
  if (limits) {
    knownKeys(p, limits.obj, limits.path, LIMIT_KEYS, "requests.limits");
    for (const key of LIMIT_KEYS) intAt(p, limits.obj, limits.path, key, { optional: true, min: 1 });
  }
  contentPathAt(p, requests.obj, requests.path, "moderationFile", "requests/moderation.json");
  intAt(p, requests.obj, requests.path, "cadence", { optional: true, min: 1 });
}

function checkBrief(p: Problems, brief: Obj, path: string): void {
  knownKeys(p, brief, path, BRIEF_KEYS, "a music brief");
  textAt(p, brief, path, "style");
  const bpm = member(p, brief, path, "bpm");
  if (bpm) {
    const v = bpm.value;
    if (!Array.isArray(v) || v.length !== 2 || !v.every((n) => typeof n === "number" && Number.isInteger(n) && n >= 1)) {
      p.add(bpm.path, `must be [low, high] beats per minute as two positive whole numbers, such as [70, 100]; got ${describeValue(v)}.`);
    } else if ((v[0] as number) > (v[1] as number)) {
      p.add(bpm.path, `[${v[0]}, ${v[1]}] is not a tempo range; the low tempo must not exceed the high one.`);
    }
  }
  textListAt(p, brief, path, "moods", { emptyProblem: "needs at least one mood." });
  const sets = listAt(p, brief, path, "instruments", { emptyProblem: "needs at least one instrument set." });
  for (let i = 0; sets && i < sets.items.length; i++) {
    const setPath = fieldPath(sets.path, i);
    const set = sets.items[i];
    if (!Array.isArray(set)) {
      p.add(setPath, `must be a list of instruments, got ${describeValue(set)}.`);
      continue;
    }
    if (set.length < 1 || set.length > INSTRUMENTS_MAX) p.add(setPath, `holds ${set.length} instruments; a set has 1 to ${INSTRUMENTS_MAX}.`);
    for (let j = 0; j < set.length; j++) {
      if (!isText(set[j])) p.add(fieldPath(setPath, j), `must be a non-empty string, got ${describeValue(set[j])}.`);
    }
  }
  const words = objectAt(p, brief, path, "titleWords");
  if (words) {
    knownKeys(p, words.obj, words.path, TITLE_WORD_KEYS, "titleWords");
    textListAt(p, words.obj, words.path, "adjectives", { emptyProblem: "needs at least one adjective." });
    textListAt(p, words.obj, words.path, "nouns", { emptyProblem: "needs at least one noun." });
    for (const pattern of textListAt(p, words.obj, words.path, "patterns", { emptyProblem: "needs at least one pattern." }) ?? []) {
      if (!pattern.value.includes("{A}") && !pattern.value.includes("{N}")) p.add(pattern.path, `${quote(pattern.value)} uses neither {A} nor {N}.`);
    }
  }
  textAt(p, brief, path, "fallbackSuffix");
  intAt(p, brief, path, "count", { optional: true, min: 0, max: MAX_TRACKS_PER_BLOCK });
}

/** MIDI note numbers 0 to 127, at least one. */
function checkNotes(p: Problems, value: unknown, path: string): void {
  if (!Array.isArray(value) || value.length === 0) {
    p.add(path, `must be a non-empty list of MIDI notes, got ${describeValue(value)}.`);
    return;
  }
  for (let i = 0; i < value.length; i++) {
    const n = value[i];
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > 127) p.add(fieldPath(path, i), `must be a MIDI note from 0 to 127, got ${describeValue(n)}.`);
  }
}

function checkProcedural(p: Problems, procedural: { path: string; obj: Obj }): void {
  knownKeys(p, procedural.obj, procedural.path, PROCEDURAL_LISTS, "music.procedural");
  const firstId = new Map<string, string>();
  for (const key of PROCEDURAL_LISTS) {
    const list = listAt(p, procedural.obj, procedural.path, key);
    for (let i = 0; list && i < list.items.length; i++) {
      const path = fieldPath(list.path, i);
      const preset = asObject(p, list.items[i], path);
      if (!preset) continue;
      const style = oneOfAt(p, preset, path, "style", PRESET_STYLES);
      knownKeys(p, preset, path, style ? PRESET_KEYS[style] : ANY_PRESET_KEYS, style ? `a ${style} preset` : "a procedural preset");
      const id = idAt(p, preset, path, "id", "chime-stinger");
      if (id !== undefined) {
        const first = firstId.get(id);
        if (first !== undefined) p.add(fieldPath(path, "id"), `${quote(id)} duplicates ${first}; each preset needs a unique id.`);
        else firstId.set(id, fieldPath(path, "id"));
      }
      oneOfAt(p, preset, path, "voice", VOICES);
      numAt(p, preset, path, "level", { above: 0, max: 1 });
      if (style === "tune") {
        contentPathAt(p, preset, path, "tuneFile", "music/procedural/old-hundredth.json");
        numAt(p, preset, path, "bpm", { above: 0 });
      } else if (style === "loop") {
        const chords = listAt(p, preset, path, "chords", { emptyProblem: "needs at least one chord." });
        for (let j = 0; chords && j < chords.items.length; j++) checkNotes(p, chords.items[j], fieldPath(chords.path, j));
        intAt(p, preset, path, "beatsPerChord", { min: 1 });
        numAt(p, preset, path, "bpm", { above: 0 });
        intAt(p, preset, path, "durationMs", { min: 1 });
      } else if (style === "stinger") {
        const notes = member(p, preset, path, "notes");
        if (notes) checkNotes(p, notes.value, notes.path);
        intAt(p, preset, path, "noteMs", { min: 1 });
      }
    }
  }
}

/** 10. Music: tier, credit text with {model}, briefs keyed by grid blocks, presets. 11. A loopback ComfyUI url. */
function checkMusic(p: Problems, raw: Obj, grid: GridView): void {
  const music = objectAt(p, raw, "", "music");
  if (!music) return;
  knownKeys(p, music.obj, music.path, MUSIC_KEYS, "music");
  oneOfAt(p, music.obj, music.path, "tier", ["bundled", "generated"], true);
  textAt(p, music.obj, music.path, "houseBand");
  const credit = textAt(p, music.obj, music.path, "creditText");
  if (credit !== undefined && !credit.includes("{model}")) {
    p.add(fieldPath(music.path, "creditText"), "must contain {model}, where the credit line names the music model.");
  }
  const briefs = objectAt(p, music.obj, music.path, "briefs");
  for (const key of briefs ? Object.keys(briefs.obj) : []) {
    const path = fieldPath(briefs!.path, key);
    if (grid.ids && !grid.ids.has(key)) p.add(path, `${quote(key)} is not a block in the grid.`);
    const brief = asObject(p, get(briefs!.obj, key), path);
    if (brief) checkBrief(p, brief, path);
  }
  const procedural = objectAt(p, music.obj, music.path, "procedural", true);
  if (procedural) checkProcedural(p, procedural);

  const comfyui = objectAt(p, music.obj, music.path, "comfyui", true);
  if (comfyui) {
    knownKeys(p, comfyui.obj, comfyui.path, COMFYUI_KEYS, "music.comfyui");
    const url = textAt(p, comfyui.obj, comfyui.path, "url", true);
    if (url !== undefined && !isLoopbackUrl(url)) {
      p.add(fieldPath(comfyui.path, "url"), `${quote(url)} must point at this machine (localhost, 127.x.x.x or ::1).`);
    }
    const installPath = member(p, comfyui.obj, comfyui.path, "installPath", true);
    if (installPath && typeof installPath.value !== "string") {
      p.add(installPath.path, `must be a string (empty in a committed config), got ${describeValue(installPath.value)}.`);
    }
  }
}

/** 12. The rest of the skin: fonts, effects and copy, with the notice and guide length limits. */
function checkSkinCopy(p: Problems, skin: Obj | undefined): void {
  if (!skin) return;
  const fonts = objectAt(p, skin, "skin", "fonts");
  if (fonts) {
    knownKeys(p, fonts.obj, fonts.path, FONT_KEYS, "skin.fonts");
    textAt(p, fonts.obj, fonts.path, "display");
    textAt(p, fonts.obj, fonts.path, "type");
  }
  const effects = objectAt(p, skin, "skin", "effects");
  if (effects) {
    knownKeys(p, effects.obj, effects.path, EFFECT_KEYS, "skin.effects");
    for (const key of EFFECT_KEYS) boolAt(p, effects.obj, effects.path, key, true);
  }
  const copy = objectAt(p, skin, "skin", "copy");
  if (!copy) return;
  knownKeys(p, copy.obj, copy.path, COPY_KEYS, "skin.copy");

  const notices = objectAt(p, copy.obj, copy.path, "notices");
  if (notices) {
    for (const key of Object.keys(notices.obj)) {
      if (!(HAUNTED_CODES as readonly string[]).includes(key)) p.add(fieldPath(notices.path, key), `is not a failure code; use ${HAUNTED_CODES.join(", ")}.`);
    }
    for (const code of HAUNTED_CODES) {
      const notice = objectAt(p, notices.obj, notices.path, code);
      if (!notice) continue;
      knownKeys(p, notice.obj, notice.path, NOTICE_KEYS, "a notice");
      const opening = textAt(p, notice.obj, notice.path, "opening");
      const plain = textAt(p, notice.obj, notice.path, "plain");
      const length = opening !== undefined && plain !== undefined ? opening.length + 1 + plain.length : 0;
      if (length > HAUNTED_MESSAGE_MAX) {
        p.add(notice.path, `is ${length} characters with its opening; keep opening and plain to ${HAUNTED_MESSAGE_MAX} together.`);
      }
    }
  }

  const guide = objectAt(p, copy.obj, copy.path, "guide");
  if (guide) {
    knownKeys(p, guide.obj, guide.path, GUIDE_KEYS, "skin.copy.guide");
    textAt(p, guide.obj, guide.path, "name");
    const steps = listAt(p, guide.obj, guide.path, "steps");
    const firstStep = new Map<string, number>();
    for (let i = 0; steps && i < steps.items.length; i++) {
      const path = fieldPath(steps.path, i);
      const step = asObject(p, steps.items[i], path);
      if (!step) continue;
      knownKeys(p, step, path, GUIDE_STEP_KEYS, "a guide step");
      const id = oneOfAt(p, step, path, "id", GUIDE_ORDER);
      if (id !== undefined) {
        const first = firstStep.get(id);
        if (first !== undefined) p.add(fieldPath(path, "id"), `${quote(id)} duplicates ${steps.path}[${first}].id; each step appears once.`);
        else firstStep.set(id, i);
      }
      const text = textAt(p, step, path, "text");
      if (text !== undefined && text.length > GUIDE_STEP_MAX) {
        p.add(fieldPath(path, "text"), `is ${text.length} characters; keep a guide step to ${GUIDE_STEP_MAX}.`);
      }
    }
    for (const id of steps ? GUIDE_ORDER : []) {
      if (!firstStep.has(id)) p.add(steps!.path, `needs a ${quote(id)} step.`);
    }
  }

  const labels = objectAt(p, copy.obj, copy.path, "labels");
  for (const key of labels ? Object.keys(labels.obj) : []) {
    const value = get(labels!.obj, key);
    if (!isText(value)) p.add(fieldPath(labels!.path, key), `must be a non-empty string, got ${describeValue(value)}.`);
  }
}

/**
 * Check a Station_Config. Returns exactly one of the typed config (no problem found) or a non-empty error list, and
 * never throws (Req 4.4): every message starts with the Field_Path of the field it names.
 */
export function validateStationConfig(raw: unknown): ConfigValidation {
  const p = new Problems();
  if (!isObj(raw)) {
    p.add("config", `must be an object, the argument of defineStation; got ${describeValue(raw)}.`);
    return { ok: false, errors: p.errors };
  }
  checkTopLevel(p, raw); // 1
  const defaultTheme = checkIdentity(p, raw); // 2
  checkDial(p, raw); // 3
  const grid = checkGrid(p, raw); // 4
  checkPersonas(p, raw, grid); // 5
  const skin = objectAt(p, raw, "", "skin");
  if (skin) knownKeys(p, skin.obj, skin.path, SKIN_KEYS, "skin");
  const palettes = checkThemes(p, skin?.obj, defaultTheme, grid); // 6
  checkSegmentKinds(p, raw, grid); // 7
  checkContrast(p, palettes); // 8
  checkRequests(p, raw); // 9
  checkMusic(p, raw, grid); // 10 and 11
  checkSkinCopy(p, skin?.obj); // 12
  return p.errors.length > 0 ? { ok: false, errors: p.errors } : { ok: true, config: raw as unknown as ValidStationConfig };
}
