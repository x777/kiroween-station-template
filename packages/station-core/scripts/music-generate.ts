// npm run generate:music -w apps/<station> --<block id>=4 --seconds=90 --seed=x
//                        [--briefs-only] [--new-briefs] [--replace-placeholders]
// (`--name=value` works in every shell; PowerShell drops the `--` separator of `npm run x -- ...`.)
// tsx packages/station-core/scripts/music-generate.ts --station <dir> [flags]   (the root script passes --station .)
// Build-time Music_Generator (generated-music Req 1 to 3, 5). All file I/O lives here; the logic is
// in the core's src/lib/music. Runs on the mock LLM and mock music when nothing is configured.
// It reads and writes the station folder from --station <dir> (default: the working directory) and
// loads .env.local and .env from the workspace root (station-template Req 1.6, 13.5).
//
// The blocks it plans are the blocks of music.briefs in the station config, one count flag per block
// (`--<block id>=N`, default music.briefs.<block>.count, else the core default). Each block's brief style, tempo
// range and word bank, the house band and the station name come from the same config (station-template task 9.9).
//
// A real render takes minutes per track, so progress is cached under the station's .cache/music/ (gitignored):
// briefs.json is written before rendering starts and every rendered file is kept by request hash.
// Rerunning the same command resumes; --new-briefs throws the saved briefs away.
//
// Commit order: nothing under public/ or content/ changes until every track was tried, then
// 1. audio -> public/audio/music/, 2. content/licenses.json, 3. content/schedule/playlist.json,
// 4. content/music/tracks.json + generation-report.json, 5. delete replaced files.
//
// On the generated tier the music comes from a ComfyUI on this machine at COMFYUI_HOST or music.comfyui.url. One that
// runs is used and left running; with music.comfyui.installPath the script starts one for the render and stops it
// again; without either, the mock renders (comfy-process.ts, station-template Req 10.3 to 10.5, 10.9 to 10.11).
//
// The station's station.config.ts (or a config injected into main) is validated first, and the loader's cross-file
// checks run before any provider call or write (station-template task 9.5; Req 4.3, 7.1). The personas merge each
// PersonaConfig with its lines file, and the voice rules are the station's content/dj/voice-rules.md (Req 7.2).
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { StationConfig } from "../src/lib/config/schema";
import { buildContentRules, parseBannedTerms } from "../src/lib/dj/content-rules";
import { parsePersona } from "../src/lib/dj/persona";
import type { Persona } from "../src/lib/dj/types";
import { planTracks } from "../src/lib/music/brief";
import { LICENCE_POLICY } from "../src/lib/licenses/policy";
import { EMPTY_CATALOG, parseMusicCatalog, serializeMusicCatalog } from "../src/lib/music/catalog";
import { DEFAULT_TRACK_SECONDS, MAX_TRACKS_PER_BLOCK, TRACK_SECONDS_MAX, TRACK_SECONDS_MIN, trackCountFor } from "../src/lib/music/constants";
import { prepareBriefs, renderTracks } from "../src/lib/music/generate";
import { selectMusicTier } from "../src/lib/music/tier";
import type { TrackBrief } from "../src/lib/music/types";
import { createLlmProvider } from "../src/lib/providers/llm/factory";
import { resolveOllamaEnv, type OllamaPorts } from "../src/lib/providers/llm/ollama-select";
import type { LlmProvider } from "../src/lib/providers/llm/types";
import { comfyUiUrl } from "../src/lib/providers/music/comfyui";
import { createMusicProvider } from "../src/lib/providers/music/factory";
import type { MusicProvider, MusicRequest } from "../src/lib/providers/music/types";
import { LEGACY_BLOCK_IDS, blockIdsOf } from "../src/lib/scheduler/block-grid";
import { parseLicenseManifest, parsePlaylist } from "../src/lib/scheduler/load-inputs";
import type { BlockId } from "../src/lib/scheduler/types";
import { nodeComfyProcess, withComfyUi, type ComfyRun } from "./comfy-process";
import { nodeOllamaPorts } from "./ollama-probe";
import { SCRIPTS_DIR, findWorkspaceRoot, loadWorkspaceEnv, stationDir } from "./station-arg";
import { LEGACY_BLOCK_CONFIG_FILE, STATION_CONFIG_FILE, VOICE_RULES_FILE, contentDirOf, loadStationConfig, personaSources, readBlockConfig, stationProblems } from "./station-files";

/** The generated-music catalog and report, relative to the station's content folder. */
const CATALOG_FILE = "music/tracks.json";
const REPORT_FILE = "music/generation-report.json";
const CACHE_DIR = ".cache/music";
export const DEFAULT_SEED = "godwoken";

export interface MusicArgs {
  counts: Record<BlockId, number>;
  seconds: number;
  seed: string;
  briefsOnly: boolean;
  newBriefs: boolean;
  replacePlaceholders: boolean;
}

/** A block the script plans tracks for, with the count its flag falls back to. */
export interface MusicBlock {
  id: BlockId;
  count: number;
}

/** The two legacy blocks with the core's default counts: the count flags without a station's briefs. */
const LEGACY_MUSIC_BLOCKS: readonly MusicBlock[] = LEGACY_BLOCK_IDS.map((id) => ({ id, count: trackCountFor(id) }));

/** The blocks of music.briefs, in config order, each with its brief's count or else the core default. */
export function musicBlocksOf(config: StationConfig): MusicBlock[] {
  return Object.entries(config.music.briefs).map(([id, brief]) => ({ id, count: brief.count ?? trackCountFor(id) }));
}

/**
 * Flags as `--name value` or `--name=value`. PowerShell drops the `--` in `npm run x -- --flag`, and npm
 * then keeps the flag itself as `npm_config_<name>`; those are read too, so every shell works. Each of `blocks`
 * takes its track count from `--<block id>` (the legacy evening and late-night blocks by default).
 */
export function parseMusicArgs(argv: readonly string[], env: Readonly<Record<string, string | undefined>> = {}, blocks: readonly MusicBlock[] = LEGACY_MUSIC_BLOCKS): MusicArgs {
  const npmVar = (flag: string) => env[`npm_config_${flag.slice(2).replace(/-/g, "_")}`];
  const value = (flag: string) => {
    const eq = argv.find((a) => a.startsWith(`${flag}=`));
    if (eq) return eq.slice(flag.length + 1);
    const i = argv.indexOf(flag);
    if (i >= 0) return argv[i + 1];
    const v = npmVar(flag);
    return v && v !== "true" ? v : undefined;
  };
  const bool = (flag: string) => argv.includes(flag) || npmVar(flag) === "true";
  const int = (flag: string, fallback: number, lo: number, hi: number) => {
    const n = Number(value(flag));
    return Number.isInteger(n) ? Math.max(lo, Math.min(hi, n)) : fallback;
  };
  const seed = value("--seed");
  return {
    counts: Object.fromEntries(blocks.map((b) => [b.id, int(`--${b.id}`, b.count, 0, MAX_TRACKS_PER_BLOCK)])),
    seconds: int("--seconds", DEFAULT_TRACK_SECONDS, TRACK_SECONDS_MIN, TRACK_SECONDS_MAX),
    seed: seed && seed.trim() ? seed : DEFAULT_SEED,
    briefsOnly: bool("--briefs-only"),
    newBriefs: bool("--new-briefs"),
    replacePlaceholders: bool("--replace-placeholders"),
  };
}

export interface MusicMainOptions {
  /** The station folder (its content/, public/audio/ and .cache/music/); defaults to --station <dir>, npm_config_station or the working directory. */
  root?: string;
  /** Environment; defaults to process.env after loading .env.local and .env from the workspace root. */
  env?: Readonly<Record<string, string | undefined>>;
  log?: (line: string) => void;
  argv?: readonly string[];
  /** The station config; defaults to the default export of <station>/station.config.ts, if the folder has one. */
  config?: StationConfig;
  /** Test seams. */
  llm?: LlmProvider;
  music?: MusicProvider;
  ollamaPorts?: OllamaPorts;
  /** How ComfyUI is probed, started and stopped; defaults to real processes. */
  comfy?: Pick<ComfyRun, "port" | "sleep" | "onInterrupt">;
  today?: string;
}

const readJson = (root: string, rel: string): unknown => JSON.parse(readFileSync(join(root, rel), "utf8"));
const writeText = (root: string, rel: string, text: string) => {
  const p = join(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, text);
};

/** Renders are kept by request hash, so an interrupted run resumes without re-rendering. */
function cachedMusic(inner: MusicProvider, root: string): MusicProvider {
  const dir = join(root, CACHE_DIR, "audio");
  const keyOf = (req: MusicRequest) => createHash("sha256").update(JSON.stringify([inner.name, inner.model, req.caption, req.lyrics, req.durationSec, req.seed])).digest("hex").slice(0, 32);
  return {
    name: inner.name,
    model: inner.model,
    async generate(req, signal) {
      const key = keyOf(req);
      if (existsSync(dir)) {
        const hit = readdirSync(dir).find((f) => f.startsWith(`${key}.`));
        if (hit) return { ok: true, bytes: new Uint8Array(readFileSync(join(dir, hit))) };
      }
      const res = await inner.generate(req, signal);
      if (res.ok) {
        mkdirSync(dir, { recursive: true });
        const ext = res.bytes[0] === 0x52 ? "wav" : "mp3"; // "RIFF" or MP3/ID3
        writeFileSync(join(dir, `${key}.${ext}`), res.bytes);
      }
      return res;
    },
  };
}

/** Returns the process exit code. */
export async function main(options: MusicMainOptions = {}): Promise<number> {
  const argv = options.argv ?? process.argv.slice(2);
  // npm_config_* flags count only for the real command line, not for an injected argv.
  const root = options.root ?? stationDir(argv, options.argv ? {} : process.env);
  const log = options.log ?? ((line: string) => console.log(line));
  const env = options.env ?? loadWorkspaceEnv();
  const signal = new AbortController().signal;
  const stop = (problems: readonly string[]) => {
    log("music:generate stopped. Nothing was written. Problems:");
    for (const e of problems) log(`  - ${e}`);
    return 1;
  };

  // The station config, validated before anything else (station-template task 9.5; Req 4.3). The music identity
  // has no core default (task 9.9): the briefs, the house band and the station name come from the config.
  const station = await loadStationConfig(root, options.config);
  if (!station.ok) return stop(station.problems);
  const { config } = station;
  if (!config) return stop([`${STATION_CONFIG_FILE}: music:generate needs the station config for music.briefs and music.houseBand, and ${root} has none.`]);
  // The tier decides whether there is anything to render (Req 10.8). An injected provider always renders.
  const tier = selectMusicTier(config.music, env);
  if (!options.music) {
    for (const reason of tier.reasons) log(reason);
    if (tier.generation === "none") return 0;
  }
  const args = parseMusicArgs(argv, options.argv ? {} : env, musicBlocksOf(config));
  const content = contentDirOf(config);
  const personaDir = `${content}/personas`;
  const catalogPath = `${content}/${CATALOG_FILE}`;
  const errors: string[] = [];
  const tryRead = <T>(label: string, fn: () => T): T | undefined => {
    try {
      return fn();
    } catch (e) {
      errors.push(`${label}: ${(e as Error).message}`);
      return undefined;
    }
  };

  // Inputs. Each persona hosts its block of the station's block config.
  const blockConfig = tryRead(`${content}/${LEGACY_BLOCK_CONFIG_FILE}`, () => readBlockConfig(root, config));
  const blockIds = blockConfig ? blockIdsOf(blockConfig) : undefined;
  const personas: Persona[] = [];
  for (const source of blockConfig ? personaSources(root, config, blockConfig, (dir) => readdirSync(dir)) : []) {
    const json = tryRead(source.file, source.load);
    if (json === undefined) continue;
    const r = parsePersona(source.file, json, [], blockIds);
    if (r.ok) personas.push(r.persona);
    else errors.push(...r.errors.map((e) => e.message));
  }
  const banned = tryRead(`${personaDir}/banned-terms.json`, () => parseBannedTerms(readJson(root, `${personaDir}/banned-terms.json`)));
  if (banned && !banned.ok) errors.push(...banned.errors);
  const voiceRulesPath = `${content}/${VOICE_RULES_FILE}`;
  const voiceRules = tryRead(voiceRulesPath, () => readFileSync(join(root, voiceRulesPath), "utf8"));
  const licenses = tryRead(`${content}/licenses.json`, () => parseLicenseManifest(readJson(root, `${content}/licenses.json`)));
  const playlist = tryRead(`${content}/schedule/playlist.json`, () => parsePlaylist(readJson(root, `${content}/schedule/playlist.json`), blockIds));
  const catalog = tryRead(catalogPath, () => (existsSync(join(root, catalogPath)) ? parseMusicCatalog(readJson(root, catalogPath), blockIds) : EMPTY_CATALOG));
  // The loader's cross-file checks, including the media of every licence row, once each input parses on its own.
  if (errors.length === 0) errors.push(...stationProblems(root, config));
  if (errors.length || !banned?.ok || voiceRules === undefined || !licenses || !playlist || !catalog) return stop(errors);
  // The station's name rides with its rules: briefs never take it as a title (station-template task 9.6).
  const rules = buildContentRules(voiceRules, banned.value, config.identity.name);

  const llm = options.llm ?? createLlmProvider(await resolveOllamaEnv(env, log, options.ollamaPorts ?? nodeOllamaPorts), log);
  const slots = planTracks(args.counts, args.seed);
  if (slots.length === 0) {
    log("music:generate: no tracks planned (every block's count is 0). Nothing was written.");
    return 0;
  }

  // Briefs (cached so a long render can resume with the same titles).
  const briefPath = join(root, CACHE_DIR, "briefs.json");
  let cached: TrackBrief[] = [];
  if (!args.newBriefs && existsSync(briefPath)) {
    try {
      const saved = JSON.parse(readFileSync(briefPath, "utf8")) as { seed?: string; briefs?: TrackBrief[] };
      if (saved.seed === args.seed && Array.isArray(saved.briefs)) cached = saved.briefs;
    } catch {
      cached = [];
    }
  }
  const musicBriefs = config.music.briefs;
  const { briefs, codes } = await prepareBriefs({ slots, personas, rules, licenses, catalog, musicBriefs, cached }, llm, signal);
  mkdirSync(dirname(briefPath), { recursive: true });
  writeFileSync(briefPath, `${JSON.stringify({ seed: args.seed, briefs }, null, 2)}\n`);
  log(`Briefs (${briefs.filter((b) => b.source !== "template").length} from ${llm.name}, ${briefs.filter((b) => b.source === "template").length} from the template bank):`);
  for (const b of briefs) log(`  ${b.trackId}  "${b.title}"  ${b.tempoBpm} BPM, ${b.mood}; ${b.instruments.join(", ")}`);
  if (args.briefsOnly) {
    log(`Saved to ${CACHE_DIR}/briefs.json. Run again without --briefs-only to render them.`);
    return 0;
  }

  /** Renders the tracks of `planned` with `music`, then commits the result. Returns the exit code. */
  const renderWith = async (music: MusicProvider, planned = slots): Promise<number> => {
    if ("ready" in music && typeof (music as { ready?: unknown }).ready === "function") {
      const ready = await (music as unknown as { ready(s: AbortSignal): Promise<{ ok: true } | { ok: false; reason: string }> }).ready(signal);
      if (!ready.ok) {
        log(`music:generate stopped before rendering: ${ready.reason}.`);
        log("Run npm run music:setup to see what is missing, then run the same command again; the briefs are saved.");
        return 1;
      }
    }
    const out = await renderTracks(
      {
        slots: planned,
        briefs,
        briefCodes: codes,
        durationSec: args.seconds,
        licencePolicy: LICENCE_POLICY,
        licenses,
        playlist,
        catalog,
        today: options.today ?? new Date().toISOString().slice(0, 10),
        seed: args.seed,
        replacePlaceholders: args.replacePlaceholders,
        musicBriefs,
        houseBand: config.music.houseBand,
        stationName: config.identity.name,
      },
      { music: cachedMusic(music, root), llmName: llm.name, log },
      signal,
    );

    // Commit.
    for (const a of out.staged) {
      mkdirSync(dirname(join(root, a.file)), { recursive: true });
      writeFileSync(join(root, a.file), a.bytes);
    }
    writeText(root, `${content}/licenses.json`, `${JSON.stringify(out.licenses, null, 2)}\n`);
    writeText(root, `${content}/schedule/playlist.json`, `${JSON.stringify(out.playlist, null, 2)}\n`);
    writeText(root, catalogPath, serializeMusicCatalog(out.catalog));
    writeText(root, `${content}/${REPORT_FILE}`, `${JSON.stringify(out.report, null, 2)}\n`);
    for (const f of out.removeFiles) {
      const p = join(root, f);
      if (existsSync(p)) rmSync(p);
    }
    const c = out.report.counts;
    log(`music:generate done (seed "${args.seed}", llm ${llm.name}, music ${out.report.providers.music}): ${c.written} written, ${c.failed} failed, ${c.templateBriefs} template briefs.`);
    if (out.removeFiles.length) log(`Removed ${out.removeFiles.length} replaced file(s).`);
    if (c.written > 0) log('Next: "npm run generate -w apps/<station>" writes an intro for each new track (this replaced "npm run dj:generate").');
    return c.written > 0 ? 0 : 1;
  };
  if (options.music) return renderWith(options.music);

  const create = (generation: string) => createMusicProvider({ ...env, MUSIC_PROVIDER: generation }, log, {}, config.music);
  const address = comfyUiUrl(env, config.music.comfyui?.url);
  /** Renders on the mock because no ComfyUI can be used. Test chords never replace a track that a model rendered. */
  const fallBack = async (music: MusicProvider): Promise<number> => {
    const rendered = new Set(catalog.tracks.filter((t) => !t.generator.startsWith("mock:")).map((t) => t.trackId));
    const missing = slots.filter((slot) => !rendered.has(slot.trackId));
    if (missing.length < slots.length) log(`Keeping ${slots.length - missing.length} track(s) that are already rendered.`);
    return missing.length ? renderWith(music, missing) : 0;
  };
  if (tier.generation !== "comfyui") return renderWith(create(tier.generation));
  // The factory says why an address that is not on this machine is not used; such an address is never probed.
  if (!address.ok) return fallBack(create("comfyui"));
  return withComfyUi(
    {
      generation: "comfyui",
      url: address.url,
      // COMFYUI_INSTALL_PATH does not override this yet: .env.example has to list it first.
      installPath: config.music.comfyui?.installPath,
      logFile: join(root, CACHE_DIR, "comfyui.log"),
      log,
      ...(options.comfy ?? { port: nodeComfyProcess(findWorkspaceRoot(SCRIPTS_DIR)) }),
    },
    (generation) => (generation === "mock" ? fallBack(create("mock")) : renderWith(create(generation))),
  );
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
      console.error(`music:generate failed before writing anything: ${(err as Error)?.message ?? String(err)}`);
      process.exitCode = 1;
    },
  );
}
