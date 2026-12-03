// createStation (station-template design, "defineStation / createStation" and "Cross-file checks"; Req 3.11, 4.3,
// 7.1). The loader: it runs validateStationConfig first, then the checks that need the content files (persona and
// segment lines files present and parsable, playlist block ids in the grid, the moderation file present and parsable),
// parses the content with the existing parsers and returns the station context. A problem throws one
// StationConfigError listing every Field_Path problem, so an invalid station stops the dev server, the build and the
// scripts before they produce output. Pure: each app imports its own files and hands them in; the core reads none.
import { buildContentRules, parseBannedTerms } from "../dj/content-rules";
import { checkPersonas, parsePersona, personaFileName, type PersonaLoadError } from "../dj/persona";
import type { ContentRules, Persona } from "../dj/types";
import { indexManifest } from "../licenses/index-manifest";
import { CSS_VARS } from "../radio/palette";
import type { ProgramContext } from "../radio/program";
import { loadModerationRules, type ModerationRules } from "../requests/moderation";
import type { RequestContent } from "../requests/server/handlers";
import { parseHhMm } from "../scheduler/blocks";
import { parseBlockConfig, parseLicenseManifest, parsePlaylist, parseSegmentManifest } from "../scheduler/load-inputs";
import type { BlockConfig, BlockDefinition, BlockId } from "../scheduler/types";
import { blockGridOf, type BlockGrid } from "./block-grid";
import { configError, StationConfigError } from "./errors";
import { parseStationLines } from "./lines-file";
import type { ConfigError, PaletteTokens, PersonaConfig, SkinConfig, StationConfig, StationContent, ValidStationConfig } from "./schema";
import { describeValue, fieldPath, validateStationConfig } from "./validate";

/** The skin as the UI reads it: palettes, their CSS custom properties, fonts, effects and copy. */
export interface ResolvedSkin {
  themes: Readonly<Record<string, PaletteTokens>>;
  /** Per theme, the `--radio-*` custom properties a station's skin.css declares under [data-theme="<name>"]. */
  cssVars: Readonly<Record<string, Readonly<Record<string, string>>>>;
  fonts: SkinConfig["fonts"];
  effects: SkinConfig["effects"];
  copy: SkinConfig["copy"];
}

/** Everything the app, the radio and the Request_API read about one station. */
export interface Station {
  config: ValidStationConfig;
  /** Base schedule inputs, the request overlay and the resolver context: what every client computes the air from. */
  program: ProgramContext;
  personas: Persona[];
  /** personaId → fictional display name. */
  personaNames: Readonly<Record<string, string>>;
  rules: ContentRules;
  skin: ResolvedSkin;
  /** The content the Request_API route handlers read. */
  requests: RequestContent;
}

type Obj = Record<string, unknown>;

const LEGACY_BLOCK_IDS: readonly BlockId[] = ["evening", "late-night"];

const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
const get = (o: unknown, key: string): unknown => (isObj(o) && Object.prototype.hasOwnProperty.call(o, key) ? o[key] : undefined);
const quote = (s: string) => JSON.stringify(s);
const sentence = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);

/**
 * The persona JSON that parsePersona validates, merged from the config (displayName, character as tone, promptStyle,
 * voice) and the persona's lines file (fallbackLines, requestRead). parsePersona, checkPersonas and buildCopyPrompt
 * stay unchanged, so the DJ core never learns that a station keeps its persona in two places.
 */
export function personaJson(persona: PersonaConfig, lines: unknown, blockId: string): Record<string, unknown> {
  const voices: Record<string, string> = {};
  if (persona.voice.piper !== undefined) voices.piper = persona.voice.piper;
  if (persona.voice.cloudflare !== undefined) voices.cloudflare = persona.voice.cloudflare;
  return {
    personaId: persona.id,
    blockId,
    displayName: persona.displayName,
    tone: persona.character,
    styleRules: [...persona.promptStyle.styleRules],
    maxWords: persona.promptStyle.maxWords,
    fallbackLines: get(lines, "fallbackLines"),
    requestRead: get(lines, "requestRead"),
    voices,
  };
}

/** A parser's "<where>: <why>" error as a Field_Path into the content, such as `content.playlist.entries[3]`. */
function contentError(err: unknown, label: string, path: string): ConfigError {
  const message = err instanceof Error ? err.message : String(err);
  const at = message.indexOf(": ");
  if (at > 0 && message.startsWith(label)) return configError(`${path}${message.slice(label.length, at)}`, sentence(message.slice(at + 2)));
  return configError(path, sentence(message));
}

function parseContent<T>(errors: ConfigError[], parse: () => T, label: string, path: string): T | undefined {
  try {
    return parse();
  } catch (err) {
    errors.push(contentError(err, label, path));
    return undefined;
  }
}

/**
 * The grid as today's two-block engine runs it: an "evening" block, plus an optional "late-night" block whose window
 * is [its start, the next start); evening is the complement. Station-template task 8.7 replaces this with
 * normalizeBlocks, which runs any grid. A grid this engine cannot run is reported, never guessed.
 */
function legacyBlockConfigOf(grid: BlockGrid): { config: BlockConfig } | { error: ConfigError } {
  const ids = grid.blocks.map((b) => b.blockId);
  if (!ids.includes("evening") || ids.some((id) => !(LEGACY_BLOCK_IDS as readonly string[]).includes(id))) {
    return {
      error: configError("blocks", `this scheduler runs an "evening" block and an optional "late-night" block, and this grid has ${ids.map(quote).join(", ")}.`),
    };
  }
  const byStart = [...grid.blocks].sort((a, b) => parseHhMm(a.start) - parseHhMm(b.start));
  const blocks = grid.blocks.map((b): BlockDefinition => {
    const def: BlockDefinition = {
      blockId: b.blockId as BlockId,
      personaId: b.personaId,
      beds: b.beds.map((bed) => ({ ...bed })),
      playlistRules: { ...b.playlistRules },
    };
    if (b.blockId === "late-night") {
      const next = byStart[(byStart.indexOf(b) + 1) % byStart.length]!;
      def.window = { startHhMm: b.start, endHhMm: next.start };
    }
    return def;
  });
  const late = grid.blocks.find((b) => b.blockId === "late-night");
  return { config: { blocks, ...(late?.overrunMs !== undefined ? { lateNightOverrunMs: late.overrunMs } : {}) } };
}

const PERSONA_CONFIG_FIELDS: Readonly<Record<string, string>> = {
  personaId: "id",
  displayName: "displayName",
  tone: "character",
  styleRules: "promptStyle.styleRules",
  maxWords: "promptStyle.maxWords",
  voices: "voice",
};

/** A Persona_Loader error as a Field_Path: config fields map onto personas[i], the rest onto the lines file. */
function personaError(e: PersonaLoadError, index: number, linesFile: string): ConfigError {
  const base = fieldPath("personas", index);
  const prefix = `${e.file}${e.field ? ` ${e.field}` : ""}: `;
  const detail = e.message.startsWith(prefix) ? e.message.slice(prefix.length) : e.message;
  const field = e.field ?? "";
  const top = /^[^.[]*/.exec(field)?.[0] ?? "";
  const configField = PERSONA_CONFIG_FIELDS[top];
  if (configField !== undefined) return configError(`${base}.${configField}${field.slice(top.length)}`, sentence(detail));
  return configError(`${base}.linesFile`, sentence(`${linesFile}${field ? ` ${field}` : ""}: ${detail}`));
}

/** The personas of the config merged with their lines files, checked against the block config the schedule runs. */
function loadPersonas(config: ValidStationConfig, content: StationContent, blockConfig: BlockConfig, errors: ConfigError[]): Persona[] | undefined {
  if (!isObj(content.personaLines)) {
    errors.push(configError("content.personaLines", `must map each persona id to its lines file, got ${describeValue(content.personaLines)}.`));
    return undefined;
  }
  const personas: Persona[] = [];
  let failed = false;
  config.personas.forEach((persona, i) => {
    const lines = get(content.personaLines, persona.id);
    const block = blockConfig.blocks.find((b) => b.personaId === persona.id);
    if (lines === undefined) {
      errors.push(configError(`${fieldPath("personas", i)}.linesFile`, `${quote(persona.linesFile)} is missing from the station content (personaLines[${quote(persona.id)}]).`));
    } else if (!isObj(lines)) {
      errors.push(configError(`${fieldPath("personas", i)}.linesFile`, `${persona.linesFile} must be a JSON object with fallbackLines and requestRead, got ${describeValue(lines)}.`));
    } else if (!block) {
      errors.push(configError(`${fieldPath("personas", i)}.id`, `${quote(persona.id)} hosts no block of the schedule; give it a block or remove it.`));
    } else {
      const parsed = parsePersona(persona.linesFile, personaJson(persona, lines, block.blockId), []);
      if (parsed.ok) {
        personas.push(parsed.persona);
        return;
      }
      errors.push(...parsed.errors.map((e) => personaError(e, i, persona.linesFile)));
    }
    failed = true;
  });
  if (failed) return undefined;
  // Block rules that span personas, such as the hand-off line the late-night persona needs (Req 7.1).
  const indexByFile = new Map(config.personas.map((p, i) => [personaFileName(p.id), i] as const));
  for (const e of checkPersonas(personas, blockConfig)) {
    const i = indexByFile.get(e.file);
    errors.push(i === undefined ? configError("blocks", sentence(e.message)) : personaError(e, i, config.personas[i]!.linesFile));
  }
  return personas;
}

/** Each `lines` segment kind's file is in the content and parses (Req 6.4). */
function checkLinesFiles(config: ValidStationConfig, content: StationContent, errors: ConfigError[]): void {
  config.segmentTypes.forEach((type, i) => {
    if (type.source !== "lines" || type.linesFile === undefined) return;
    const path = `${fieldPath("segmentTypes", i)}.linesFile`;
    const json = get(content.lines, type.linesFile);
    if (json === undefined) {
      errors.push(configError(path, `${quote(type.linesFile)} is missing from the station content.`));
      return;
    }
    const parsed = parseStationLines(json);
    if (!parsed.ok) for (const e of parsed.errors) errors.push(configError(path, sentence(`${type.linesFile} ${e}`)));
  });
}

/** Playlist entries name blocks of the grid (checked on the raw JSON, before the parser). */
function checkPlaylistBlocks(playlist: unknown, gridIds: ReadonlySet<string>, errors: ConfigError[]): boolean {
  const entries = get(playlist, "entries");
  if (!Array.isArray(entries)) return true;
  let ok = true;
  const known = [...gridIds].map(quote).join(", ");
  entries.forEach((entry, i) => {
    const id = get(entry, "blockId");
    if (typeof id === "string" && !gridIds.has(id)) {
      errors.push(configError(`content.playlist.entries[${i}].blockId`, `${quote(id)} is not a block in the grid (${known}).`));
      ok = false;
    }
  });
  return ok;
}

function loadModeration(config: ValidStationConfig, content: StationContent, errors: ConfigError[]): ModerationRules | undefined {
  const file = config.requests.moderationFile;
  if (content.moderation === undefined) {
    errors.push(configError("requests.moderationFile", `${quote(file)} is missing from the station content.`));
    return undefined;
  }
  try {
    return loadModerationRules(content.moderation, content.bannedTerms);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const detail = message.replace(/^moderation\.?/, "");
    errors.push(configError("requests.moderationFile", sentence(`${file}${detail.startsWith(":") ? "" : " "}${detail}`)));
    return undefined;
  }
}

function resolveSkin(skin: SkinConfig): ResolvedSkin {
  const cssVars: Record<string, Record<string, string>> = {};
  for (const [name, palette] of Object.entries(skin.themes)) {
    cssVars[name] = Object.fromEntries((Object.keys(CSS_VARS) as (keyof PaletteTokens)[]).map((token) => [CSS_VARS[token], palette[token]]));
  }
  return { themes: skin.themes, cssVars, fonts: skin.fonts, effects: skin.effects, copy: skin.copy };
}

/**
 * Validate the config, check and parse the content, and return the station. Throws a StationConfigError with every
 * Field_Path problem: the validator's list when the config is invalid, else every cross-file problem.
 */
export function createStation(input: { config: StationConfig; content: StationContent }): Station {
  const validation = validateStationConfig(input.config);
  if (!validation.ok) throw new StationConfigError(validation.errors);
  const config = validation.config;
  const { content } = input;
  const errors: ConfigError[] = [];

  const grid = blockGridOf(config);
  let blockConfig: BlockConfig | undefined;
  if (content.blockConfig !== undefined) {
    blockConfig = parseContent(errors, () => parseBlockConfig(content.blockConfig), "blockConfig", "content.blockConfig");
  } else {
    const legacy = legacyBlockConfigOf(grid);
    if ("error" in legacy) errors.push(legacy.error);
    else blockConfig = legacy.config;
  }

  const personas = blockConfig ? loadPersonas(config, content, blockConfig, errors) : undefined;
  checkLinesFiles(config, content, errors);

  const banned = parseBannedTerms(content.bannedTerms);
  if (!banned.ok) for (const e of banned.errors) errors.push(contentError(new Error(e), "banned-terms", "content.bannedTerms"));
  const moderation = banned.ok ? loadModeration(config, content, errors) : undefined;

  const playlistBlocksOk = checkPlaylistBlocks(content.playlist, new Set(grid.blocks.map((b) => b.blockId)), errors);
  const playlist = playlistBlocksOk ? parseContent(errors, () => parsePlaylist(content.playlist), "playlist", "content.playlist") : undefined;
  const segments = parseContent(errors, () => parseSegmentManifest(content.segments), "segments", "content.segments");
  const manifest = parseContent(errors, () => parseLicenseManifest(content.licenses), "licenses", "content.licenses");

  if (errors.length > 0 || !blockConfig || !personas || !banned.ok || !moderation || !playlist || !segments || !manifest) {
    throw new StationConfigError(errors, "The station content");
  }

  const rules = buildContentRules(content.voiceRules ?? "", banned.value);
  const licenses = indexManifest(manifest);
  const base = { seed: config.seed, playlist, manifest, segments, blockConfig };
  return {
    config,
    program: { base, overlay: { licenses, blockConfig, playlist }, resolve: { licenses, blockConfig } },
    personas,
    personaNames: Object.freeze(Object.fromEntries(config.personas.map((p) => [p.id, p.displayName]))),
    rules,
    skin: resolveSkin(config.skin),
    requests: { personas, rules, moderation, blockConfig, playlist, licenses, base },
  };
}
