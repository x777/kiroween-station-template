// A station folder as the generation scripts read it (station-template task 9.5; Req 4.3, 7.1): the station config
// from <station>/station.config.ts, or one a caller injects into main(); the content files that config names; and
// the loader's cross-file checks, including that every media file of the licence manifest is in the station's
// public/audio/ folder. dj-generate and music-generate run the validator first and the cross-file checks before any
// provider call or write. A station folder without station.config.ts (an older copy of the content, whose persona
// files still hold the whole persona) keeps the config-free behaviour. Scripts only: this module reads files and
// imports the config module.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { blockGridOf } from "../src/lib/config/block-grid";
import { createStation } from "../src/lib/config/create-station";
import { StationConfigError } from "../src/lib/config/errors";
import { parseStationLines } from "../src/lib/config/lines-file";
import { personaJson } from "../src/lib/config/persona-merge";
import type { StationConfig, StationContent, StationLinesFile, ValidStationConfig } from "../src/lib/config/schema";
import { validateStationConfig } from "../src/lib/config/validate";
import { normalizeBlocks } from "../src/lib/scheduler/block-grid";
import { parseBlockConfig } from "../src/lib/scheduler/load-inputs";
import type { BlockConfig } from "../src/lib/scheduler/types";

/** The config module of a station folder; its default export is the StationConfig. */
export const STATION_CONFIG_FILE = "station.config.ts";
/** The content folder of a station without a config. */
export const DEFAULT_CONTENT_DIR = "content";
/** The station's DJ voice rules, relative to its content folder (Req 7.2). */
export const VOICE_RULES_FILE = "dj/voice-rules.md";
/** The legacy block config, relative to the content folder; a grid station lists its blocks in the config. */
export const LEGACY_BLOCK_CONFIG_FILE = "schedule/block-config.json";

const PROCEDURAL_KEY = "procedural:";
const MEDIA_DIR = "public/audio/";

export type StationLoad = { ok: true; config?: ValidStationConfig } | { ok: false; problems: string[] };

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * The validated station config: the injected one, else the default export of <root>/station.config.ts. A folder
 * without that file has no config (`config` is undefined). An invalid or unloadable config gives its problems, each a
 * Field_Path message, so the script stops before it calls a provider or writes a file.
 */
export async function loadStationConfig(root: string, injected?: StationConfig): Promise<StationLoad> {
  let raw: unknown = injected;
  if (injected === undefined) {
    const file = join(root, STATION_CONFIG_FILE);
    if (!existsSync(file)) return { ok: true };
    try {
      raw = ((await import(pathToFileURL(file).href)) as { default?: unknown }).default;
    } catch (err) {
      return { ok: false, problems: [`${STATION_CONFIG_FILE}: could not be loaded (${messageOf(err)}).`] };
    }
    if (raw === undefined) return { ok: false, problems: [`${STATION_CONFIG_FILE}: must export the config as default, export default defineStation({ ... }).`] };
  }
  const validation = validateStationConfig(raw);
  return validation.ok ? { ok: true, config: validation.config } : { ok: false, problems: validation.errors.map((e) => e.message) };
}

/** The content folder the scripts read and write, relative to the station folder. */
export const contentDirOf = (config: StationConfig | undefined): string => config?.contentDir ?? DEFAULT_CONTENT_DIR;

const readJsonFile = (root: string, rel: string): unknown => JSON.parse(readFileSync(join(root, rel), "utf8"));

/**
 * The block config the scripts plan with, as the two-block scripts read it: the legacy schedule/block-config.json
 * when the content has one (parsed, not normalised, so a legacy station plans exactly as before), else the config's
 * grid through normalizeBlocks, as createStation hands it to the scheduler. Throws when neither is there or the file
 * does not parse.
 */
export function readBlockConfig(root: string, config: ValidStationConfig | undefined): BlockConfig {
  const rel = `${contentDirOf(config)}/${LEGACY_BLOCK_CONFIG_FILE}`;
  if (config && !existsSync(join(root, rel))) return normalizeBlocks(blockGridOf(config));
  return parseBlockConfig(readJsonFile(root, rel));
}

/** One persona file to parse: its station-folder path, for messages, and its persona JSON. */
export interface PersonaSource {
  file: string;
  load: () => unknown;
}

/**
 * The persona inputs of a station folder, in file order. With a config, each PersonaConfig merged with its lines
 * file into the JSON parsePersona validates (personaJson, the merge createStation runs), hosting the first block of
 * `blockConfig` that names it; without one, every JSON file of <content>/personas but banned-terms.json and
 * voices.json, each a whole persona file.
 */
export function personaSources(root: string, config: ValidStationConfig | undefined, blockConfig: BlockConfig, listDir: (dir: string) => string[]): PersonaSource[] {
  const contentDir = contentDirOf(config);
  if (!config) {
    const dir = `${contentDir}/personas`;
    if (!existsSync(join(root, dir))) return [];
    return listDir(join(root, dir))
      .filter((f) => f.endsWith(".json") && f !== "banned-terms.json" && f !== "voices.json")
      .sort()
      .map((f) => ({ file: `${dir}/${f}`, load: () => readJsonFile(root, `${dir}/${f}`) }));
  }
  return config.personas.map((persona) => {
    const file = `${contentDir}/${persona.linesFile}`;
    const blockId = blockConfig.blocks.find((b) => b.personaId === persona.id)?.blockId;
    return {
      file,
      load: () => {
        const lines = readJsonFile(root, file);
        if (blockId === undefined) throw new Error(`persona "${persona.id}" hosts no block of the schedule; give it a block in blocks[] or remove it from personas[]`);
        return personaJson(persona, lines, blockId);
      },
    };
  });
}

/** Reads one optional JSON content file: undefined when it is missing, a problem when it does not parse. */
function optionalJson(root: string, rel: string, path: string, problems: string[]): unknown {
  if (!existsSync(join(root, rel))) return undefined;
  try {
    return readJsonFile(root, rel);
  } catch (err) {
    problems.push(`${path}: ${rel} is not valid JSON (${messageOf(err)}).`);
    return undefined;
  }
}

/**
 * The station's content as createStation takes it, read from the files the config names. A missing file is left out,
 * so the loader names it; a file that does not parse is a problem here.
 */
export function readStationContent(root: string, config: ValidStationConfig): { content: StationContent; problems: string[] } {
  const problems: string[] = [];
  const dir = contentDirOf(config);
  const json = (rel: string, path: string) => optionalJson(root, `${dir}/${rel}`, path, problems);
  const personaLines: Record<string, unknown> = {};
  config.personas.forEach((p, i) => {
    const lines = json(p.linesFile, `personas[${i}].linesFile`);
    if (lines !== undefined) personaLines[p.id] = lines;
  });
  const lines: Record<string, unknown> = {};
  config.segmentTypes.forEach((t, i) => {
    if (t.source !== "lines" || t.linesFile === undefined) return;
    const file = json(t.linesFile, `segmentTypes[${i}].linesFile`);
    if (file !== undefined) lines[t.linesFile] = file;
  });
  const tunes: Record<string, unknown> = {};
  (["beds", "stingers"] as const).forEach((list) =>
    (config.music.procedural?.[list] ?? []).forEach((preset, i) => {
      if (preset.style !== "tune") return;
      const tune = json(preset.tuneFile, `music.procedural.${list}[${i}].tuneFile`);
      if (tune !== undefined) tunes[preset.tuneFile] = tune;
    }),
  );
  const voiceRulesPath = join(root, dir, VOICE_RULES_FILE);
  const content: StationContent = {
    personaLines,
    bannedTerms: json("personas/banned-terms.json", "content.bannedTerms"),
    voices: json("personas/voices.json", "content.voices"),
    moderation: json(config.requests.moderationFile, "requests.moderationFile"),
    playlist: json("schedule/playlist.json", "content.playlist"),
    licenses: json("licenses.json", "content.licenses"),
    // A station that has not generated its DJ segments yet has an empty manifest.
    segments: json("dj-segments/manifest.json", "content.segments") ?? { segments: [] },
    lines,
    tunes,
  };
  if (existsSync(voiceRulesPath)) content.voiceRules = readFileSync(voiceRulesPath, "utf8");
  const blockConfig = json(LEGACY_BLOCK_CONFIG_FILE, "content.blockConfig");
  if (blockConfig !== undefined) content.blockConfig = blockConfig;
  const musicCatalog = json("music/tracks.json", "content.musicCatalog");
  if (musicCatalog !== undefined) content.musicCatalog = musicCatalog;
  return { content, problems };
}

/**
 * The parsed lines files of the config's `lines` segment kinds, keyed by the path the config names. Call it after
 * stationProblems came back empty: it skips a file that does not parse, which that check has named.
 */
export function stationLines(root: string, config: ValidStationConfig): Map<string, StationLinesFile> {
  const files = new Map<string, StationLinesFile>();
  for (const [linesFile, json] of Object.entries(readStationContent(root, config).content.lines)) {
    const parsed = parseStationLines(json);
    if (parsed.ok) files.set(linesFile, parsed.file);
  }
  return files;
}

/**
 * Licence rows whose media file is not in the station's public/audio/ folder (design "Cross-file checks"). A
 * `procedural:` key names a Web Audio recipe, not a file, so it needs none.
 */
export function missingMedia(root: string, licenses: unknown, exists: (file: string) => boolean = existsSync): string[] {
  const assets = (licenses as { assets?: unknown } | undefined)?.assets;
  if (!Array.isArray(assets)) return [];
  const problems: string[] = [];
  assets.forEach((row, i) => {
    const file = (row as { file?: unknown } | null)?.file;
    if (typeof file !== "string" || file.startsWith(PROCEDURAL_KEY)) return;
    const path = `content.licenses.assets[${i}].file`;
    if (!file.startsWith(MEDIA_DIR) || file.split("/").includes("..")) problems.push(`${path}: "${file}" must name a media file under ${MEDIA_DIR}.`);
    else if (!exists(join(root, file))) problems.push(`${path}: ${file} is missing from the station's ${MEDIA_DIR} folder.`);
  });
  return problems;
}

/**
 * Every cross-file problem of a station folder with a valid config, each a Field_Path message: content files that do
 * not parse, the loader's checks (createStation: persona and segment lines files, playlist block ids, the moderation
 * file and the content parsers) and licence rows without their media file. Empty when the station loads.
 */
export function stationProblems(root: string, config: ValidStationConfig): string[] {
  const { content, problems } = readStationContent(root, config);
  try {
    createStation({ config, content });
  } catch (err) {
    if (!(err instanceof StationConfigError)) throw err;
    problems.push(...err.errors.map((e) => e.message));
  }
  problems.push(...missingMedia(root, content.licenses));
  return problems;
}
