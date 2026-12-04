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
import { LICENCE_POLICY } from "../licenses/policy";
import { buildRecipe, isProceduralKey, proceduralKey } from "../procedural/build-recipe";
import type { ProceduralRecipe } from "../procedural/types";
import { radioLookOf, type RadioContent } from "../radio/content";
import { dialSpecOf } from "../radio/dial";
import { CSS_VARS } from "../radio/palette";
import { showLabelsOf } from "../radio/theme";
import { loadModerationRules, type ModerationRules } from "../requests/moderation";
import { requestRulesOf } from "../requests/rules";
import type { RequestContent } from "../requests/server/handlers";
import { normalizeBlocks, type NormalizedBlockConfig } from "../scheduler/block-grid";
import { parseBlockConfig, parseLicenseManifest, parsePlaylist, parseSegmentManifest } from "../scheduler/load-inputs";
import type { BlockConfig } from "../scheduler/types";
import { normalizedGridOf } from "./block-grid";
import { configError, StationConfigError } from "./errors";
import { parseStationLines } from "./lines-file";
import { personaJson } from "./persona-merge";
import type { ConfigError, PaletteTokens, SkinConfig, StationConfig, StationContent, TuneFile, ValidStationConfig } from "./schema";
import { parseTuneFile } from "./tune-file";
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

/**
 * Everything the app, the radio and the Request_API read about one station: the radio's content (its programme, the
 * persona names, the dial and every word and look value the UI shows, from the config) plus the loader's extras.
 */
export interface Station extends RadioContent {
  config: ValidStationConfig;
  personas: Persona[];
  rules: ContentRules;
  /** The radio's skin plus the palettes and their CSS custom properties. */
  skin: ResolvedSkin;
  /** The content the Request_API route handlers read. */
  requests: RequestContent;
}

type Obj = Record<string, unknown>;

const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
const get = (o: unknown, key: string): unknown => (isObj(o) && Object.prototype.hasOwnProperty.call(o, key) ? o[key] : undefined);
const quote = (s: string) => JSON.stringify(s);
const sentence = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);

// The persona merge lives in persona-merge.ts, which the scripts and test helpers share; re-exported for callers of
// createStation's module.
export { personaJson };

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
  const blockIds = blockConfig.blocks.map((b) => b.blockId);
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
      const parsed = parsePersona(persona.linesFile, personaJson(persona, lines, block.blockId), [], blockIds);
      if (parsed.ok) {
        personas.push(parsed.persona);
        return;
      }
      errors.push(...parsed.errors.map((e) => personaError(e, i, persona.linesFile)));
    }
    failed = true;
  });
  if (failed) return undefined;
  // Block rules that span personas, such as the hand-off line each handOffIn block's persona needs (Req 7.1).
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

/**
 * The recipes of music.procedural, by asset key, and the check that every `procedural:` bed names one and has its exact
 * length (Req 10.2). A bed the browser renders has no file to measure, so the recipe is its measure.
 */
function loadRecipes(config: ValidStationConfig, content: StationContent, errors: ConfigError[]): Record<string, ProceduralRecipe> {
  const recipes: Record<string, ProceduralRecipe> = {};
  const failed = new Set<string>();
  for (const list of ["beds", "stingers"] as const) {
    (config.music.procedural?.[list] ?? []).forEach((preset, i) => {
      const key = proceduralKey(preset.id);
      const path = `${fieldPath(`music.procedural.${list}`, i)}.tuneFile`;
      let tune: TuneFile | undefined;
      if (preset.style === "tune") {
        const json = get(content.tunes, preset.tuneFile);
        const parsed = json === undefined ? undefined : parseTuneFile(json);
        if (!parsed) errors.push(configError(path, `${quote(preset.tuneFile)} is missing from the station content.`));
        else if (!parsed.ok) for (const e of parsed.errors) errors.push(configError(path, sentence(`${preset.tuneFile} ${e}`)));
        else tune = parsed.tune;
        if (!tune) {
          failed.add(key);
          return;
        }
      }
      recipes[key] = buildRecipe({ preset, ...(tune ? { tune } : {}) });
    });
  }
  config.blocks.forEach((block, b) =>
    block.beds.forEach((bed, i) => {
      if (!isProceduralKey(bed.file) || failed.has(bed.file)) return;
      const path = `${fieldPath("blocks", b)}.beds[${i}]`;
      const recipe = Object.hasOwn(recipes, bed.file) ? recipes[bed.file] : undefined;
      if (!recipe) errors.push(configError(`${path}.file`, `${quote(bed.file)} is not a preset of music.procedural.`));
      else if (recipe.totalMs !== bed.durationMs) errors.push(configError(`${path}.durationMs`, `${bed.durationMs} does not match ${bed.file} (${recipe.totalMs} ms).`));
    }),
  );
  return recipes;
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

  // The grid the scheduler runs (task 8.7): the adapter output through normalizeBlocks, or the legacy
  // block-config.json when the content still carries one, normalised the same way.
  let blockConfig: NormalizedBlockConfig | undefined;
  if (content.blockConfig !== undefined) {
    const legacy = parseContent(errors, () => parseBlockConfig(content.blockConfig), "blockConfig", "content.blockConfig");
    if (legacy) blockConfig = normalizeBlocks(legacy);
  } else {
    blockConfig = normalizedGridOf(config);
  }
  const gridIds = config.blocks.map((b) => b.id);
  const blockIds = blockConfig ? blockConfig.blocks.map((b) => b.blockId) : gridIds;

  const personas = blockConfig ? loadPersonas(config, content, blockConfig, errors) : undefined;
  checkLinesFiles(config, content, errors);
  const recipes = loadRecipes(config, content, errors);

  const banned = parseBannedTerms(content.bannedTerms);
  if (!banned.ok) for (const e of banned.errors) errors.push(contentError(new Error(e), "banned-terms", "content.bannedTerms"));
  const moderation = banned.ok ? loadModeration(config, content, errors) : undefined;

  const playlistBlocksOk = checkPlaylistBlocks(content.playlist, new Set(gridIds), errors);
  const playlist = playlistBlocksOk ? parseContent(errors, () => parsePlaylist(content.playlist, blockIds), "playlist", "content.playlist") : undefined;
  const segments = parseContent(errors, () => parseSegmentManifest(content.segments, blockIds), "segments", "content.segments");
  const manifest = parseContent(errors, () => parseLicenseManifest(content.licenses), "licenses", "content.licenses");

  if (errors.length > 0 || !blockConfig || !personas || !banned.ok || !moderation || !playlist || !segments || !manifest) {
    throw new StationConfigError(errors, "The station content");
  }

  // The station's name rides with its Content_Rules: the copy prompt names it and the Copy_Validator lets copy quote
  // it (station-template task 9.6; Req 2.1).
  const rules = buildContentRules(content.voiceRules ?? "", banned.value, config.identity.name);
  const licenses = indexManifest(manifest, LICENCE_POLICY);
  const look = radioLookOf(config);
  const personaNames = Object.freeze(Object.fromEntries(config.personas.map((p) => [p.id, p.displayName])));
  const base = { seed: config.seed, playlist, manifest, segments, blockConfig, licencePolicy: LICENCE_POLICY };
  return {
    ...look,
    config,
    program: { base, overlay: { licenses, blockConfig, playlist }, resolve: { licenses, blockConfig } },
    personas,
    personaNames,
    // The station's dial, with the core's page step when the config names none.
    dial: dialSpecOf(config.dial),
    recipes,
    rules,
    skin: resolveSkin(config.skin),
    requests: { personas, rules, moderation, blockConfig, playlist, licenses, base, requestRules: requestRulesOf(config), showLabels: showLabelsOf(look.shows, personaNames) },
  };
}
