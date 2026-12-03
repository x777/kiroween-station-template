// npm run generate -w apps/<station> [-- --seed <text>]   (each app's script passes --station .)
// tsx packages/station-core/scripts/dj-generate.ts --station <dir> [--seed <text>]
// Build-time Segment_Generator (ai-dj-tts Req 5, 8.3, 9.5, 12.3). All file I/O lives here;
// the logic is in the core's src/lib/dj. Runs fully on mock providers when no key is set.
// It reads and writes the station folder from --station <dir> (default: the working directory) and
// loads .env.local and .env from the workspace root (station-template Req 1.6, 13.5).
//
// The station's station.config.ts (or a config injected into main) is validated first, and the loader's cross-file
// checks run before any provider call or write (station-template task 9.5; Req 4.3, 7.1). The personas merge each
// PersonaConfig with its lines file; the voice rules are the station's content/dj/voice-rules.md (Req 7.2). A station
// folder without station.config.ts keeps the config-free behaviour: every persona file holds its whole persona.
//
// Commit order (Req 9.5): nothing is written until every planned segment is processed, then
// 1. staged audio -> public/audio/dj/, 2. content/licenses.json, 3. content/dj-segments/manifest.json,
// 4. scripts + generation-report.json, 5. delete audio of removed or omitted segments.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { StationConfig } from "../src/lib/config/schema";
import { buildContentRules, parseBannedTerms } from "../src/lib/dj/content-rules";
import { runGeneration } from "../src/lib/dj/generate";
import { parseDjSegmentManifest, serializeDjSegmentManifest } from "../src/lib/dj/manifest-codec";
import { checkPersonas, parsePersona } from "../src/lib/dj/persona";
import { buildSegmentPlan } from "../src/lib/dj/segment-plan";
import type { Persona } from "../src/lib/dj/types";
import { parseVoiceRegistry } from "../src/lib/dj/voices";
import { indexManifest } from "../src/lib/licenses/index-manifest";
import { LICENCE_POLICY } from "../src/lib/licenses/policy";
import { EMPTY_CATALOG, parseMusicCatalog } from "../src/lib/music/catalog";
import { createLlmProvider } from "../src/lib/providers/llm/factory";
import { resolveOllamaEnv, type OllamaPorts } from "../src/lib/providers/llm/ollama-select";
import type { LlmProvider } from "../src/lib/providers/llm/types";
import { createTtsProvider } from "../src/lib/providers/tts/factory";
import type { TtsProvider } from "../src/lib/providers/tts/types";
import { blockIdsOf } from "../src/lib/scheduler/block-grid";
import { parseLicenseManifest, parsePlaylist } from "../src/lib/scheduler/load-inputs";
import { nodeOllamaPorts } from "./ollama-probe";
import { loadWorkspaceEnv, stationDir } from "./station-arg";
import { LEGACY_BLOCK_CONFIG_FILE, VOICE_RULES_FILE, contentDirOf, loadStationConfig, personaSources, readBlockConfig, stationLines, stationProblems } from "./station-files";

export const DEFAULT_SEED = "godwoken";

export interface MainOptions {
  /** The station folder (its content/ and public/audio/); defaults to --station <dir>, npm_config_station or the working directory. */
  root?: string;
  /** Environment; defaults to process.env after loading .env.local and .env from the workspace root. */
  env?: Readonly<Record<string, string | undefined>>;
  log?: (line: string) => void;
  argv?: readonly string[];
  /** The station config; defaults to the default export of <station>/station.config.ts, if the folder has one. */
  config?: StationConfig;
  /** Test seams. A provider that throws synchronously aborts the run before anything is written. */
  llm?: LlmProvider;
  tts?: TtsProvider;
  /** Hardware and local Ollama probes for LLM_PROVIDER=ollama (local-ollama Req 2.1). */
  ollamaPorts?: OllamaPorts;
  today?: string;
}

export function parseArgs(argv: readonly string[]): { seed: string } {
  const i = argv.indexOf("--seed");
  const seed = i >= 0 ? argv[i + 1] : undefined;
  return { seed: seed && seed.trim() ? seed : DEFAULT_SEED };
}

const readJson = (root: string, rel: string): unknown => JSON.parse(readFileSync(join(root, rel), "utf8"));
const writeText = (root: string, rel: string, text: string) => {
  const p = join(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, text);
};

/** Returns the process exit code. */
export async function main(options: MainOptions = {}): Promise<number> {
  const argv = options.argv ?? process.argv.slice(2);
  // npm_config_station counts only for the real command line, not for an injected argv.
  const root = options.root ?? stationDir(argv, options.argv ? {} : process.env);
  const log = options.log ?? ((line: string) => console.log(line));
  const env = options.env ?? loadWorkspaceEnv();
  const stop = (problems: readonly string[]) => {
    log("dj:generate stopped. Nothing was written. Problems:");
    for (const e of problems) log(`  - ${e}`);
    return 1;
  };

  // The station config, validated before anything else (station-template task 9.5; Req 4.3).
  const station = await loadStationConfig(root, options.config);
  if (!station.ok) return stop(station.problems);
  const { config } = station;
  // Without --seed, a station generates from its own seed; a folder without a config from the scripts' default.
  const seed = argv.includes("--seed") ? parseArgs(argv).seed : (config?.seed ?? DEFAULT_SEED);
  const content = contentDirOf(config);
  const personaDir = `${content}/personas`;
  const scriptsDir = `${content}/dj-segments/scripts`;
  const errors: string[] = [];

  // The TTS provider decides which voice each persona needs; it is built offline. The LLM provider (which may probe
  // a local Ollama) waits until every input and cross-file check has passed.
  const tts = options.tts ?? createTtsProvider(env, log, { fileExists: (p) => existsSync(p) });

  // Inputs.
  const tryRead = <T>(label: string, fn: () => T): T | undefined => {
    try {
      return fn();
    } catch (e) {
      errors.push(`${label}: ${(e as Error).message}`);
      return undefined;
    }
  };
  const blockConfig = tryRead(`${content}/${LEGACY_BLOCK_CONFIG_FILE}`, () => readBlockConfig(root, config));
  const blockIds = blockConfig ? blockIdsOf(blockConfig) : undefined;
  const personas: Persona[] = [];
  for (const source of config && !blockConfig ? [] : personaSources(root, config, blockConfig ?? { blocks: [] }, (dir) => readdirSync(dir))) {
    const json = tryRead(source.file, source.load);
    if (json === undefined) continue;
    const r = parsePersona(source.file, json, [tts.name], blockIds);
    if (r.ok) personas.push(r.persona);
    else errors.push(...r.errors.map((e) => e.message));
  }
  const banned = tryRead(`${personaDir}/banned-terms.json`, () => parseBannedTerms(readJson(root, `${personaDir}/banned-terms.json`)));
  if (banned && !banned.ok) errors.push(...banned.errors);
  const voices = tryRead(`${personaDir}/voices.json`, () => parseVoiceRegistry(readJson(root, `${personaDir}/voices.json`)));
  if (voices && !voices.ok) errors.push(...voices.errors);
  const voiceRulesPath = `${content}/${VOICE_RULES_FILE}`;
  const voiceRules = tryRead(voiceRulesPath, () => readFileSync(join(root, voiceRulesPath), "utf8"));
  const playlist = tryRead(`${content}/schedule/playlist.json`, () => parsePlaylist(readJson(root, `${content}/schedule/playlist.json`), blockIds));
  const licenses = tryRead(`${content}/licenses.json`, () => parseLicenseManifest(readJson(root, `${content}/licenses.json`)));
  // Generated tracks get one intro each (generated-music Req 4).
  const catalogPath = `${content}/music/tracks.json`;
  const musicCatalog = tryRead(catalogPath, () => (existsSync(join(root, catalogPath)) ? parseMusicCatalog(readJson(root, catalogPath), blockIds) : EMPTY_CATALOG));
  const manifestPath = `${content}/dj-segments/manifest.json`;
  const existing = tryRead(manifestPath, () =>
    existsSync(join(root, manifestPath)) ? parseDjSegmentManifest(readFileSync(join(root, manifestPath), "utf8"), blockIds) : { segments: [] },
  );
  if (blockConfig) errors.push(...checkPersonas(personas, blockConfig).map((e) => e.message));
  // The loader's cross-file checks, including the media of every licence row, once each input parses on its own.
  if (config && errors.length === 0) errors.push(...stationProblems(root, config));

  if (errors.length || !banned?.ok || !voices?.ok || voiceRules === undefined || !blockConfig || !playlist || !licenses || !existing || !musicCatalog) {
    return stop(errors);
  }

  const llm = options.llm ?? createLlmProvider(await resolveOllamaEnv(env, log, options.ollamaPorts ?? nodeOllamaPorts), log);

  // Generate (no writes yet).
  // With a station config, the plan covers the kinds its segmentTypes declare; a `lines` kind reads the verified lines
  // of its lines file (station-template task 9.16).
  const plan = buildSegmentPlan({
    personas,
    blockConfig,
    playlist,
    licenses: indexManifest(licenses, LICENCE_POLICY),
    seed,
    tracks: musicCatalog.tracks,
    ...(config ? { segmentTypes: config.segmentTypes, lines: stationLines(root, config) } : {}),
  });
  const out = await runGeneration(
    {
      plan,
      personas,
      // The station's name rides with its rules: the prompt names it and the Copy_Validator lets copy quote it.
      rules: buildContentRules(voiceRules, banned.value, config?.identity.name),
      voices: voices.value,
      existing,
      licenses,
      today: options.today ?? new Date().toISOString().slice(0, 10),
      seed,
    },
    { llm, tts, log, now: () => Date.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) },
  );

  // Commit.
  for (const a of out.stagedAudio) {
    mkdirSync(dirname(join(root, a.file)), { recursive: true });
    writeFileSync(join(root, a.file), a.bytes);
  }
  writeText(root, `${content}/licenses.json`, `${JSON.stringify(out.licenses, null, 2)}\n`);
  writeText(root, manifestPath, serializeDjSegmentManifest(out.manifest));
  const planIds = new Set(plan.map((p) => p.segmentId));
  const written = new Set(out.scripts.map((s) => s.segmentId));
  for (const s of out.scripts) writeText(root, `${scriptsDir}/${s.segmentId}.json`, `${JSON.stringify(s, null, 2)}\n`);
  for (const id of planIds) {
    const p = join(root, scriptsDir, `${id}.json`);
    if (!written.has(id) && existsSync(p)) rmSync(p);
  }
  writeText(root, `${content}/dj-segments/generation-report.json`, `${JSON.stringify(out.report, null, 2)}\n`);
  for (const f of out.filesToDelete) {
    const p = join(root, f);
    if (existsSync(p)) rmSync(p);
  }

  const c = out.report.counts;
  log(`dj:generate done (seed "${seed}", llm ${llm.name}, tts ${tts.name}): ${c.withAudio} with audio, ${c.textOnly} text-only, ${c.omitted} omitted, ${c.failures} failures.`);
  return 0;
}
const isDirect = (() => {
  try {
    return !!process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
  } catch {
    return false;
  }
})();

if (isDirect) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (err: unknown) => {
      console.error(`dj:generate failed before writing anything: ${(err as Error)?.message ?? String(err)}`);
      process.exitCode = 1;
    },
  );
}
