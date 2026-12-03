// npm run dj:generate [-- --seed <text>]
// Build-time Segment_Generator (ai-dj-tts Req 5, 8.3, 9.5, 12.3). All file I/O lives here;
// the logic is in @station/core/lib/dj. Runs fully on mock providers when no key is set.
//
// Commit order (Req 9.5): nothing is written until every planned segment is processed, then
// 1. staged audio -> public/audio/dj/, 2. content/licenses.json, 3. content/dj-segments/manifest.json,
// 4. scripts + generation-report.json, 5. delete audio of removed or omitted segments.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildContentRules, parseBannedTerms } from "@station/core/lib/dj/content-rules";
import { runGeneration } from "@station/core/lib/dj/generate";
import { parseDjSegmentManifest, serializeDjSegmentManifest } from "@station/core/lib/dj/manifest-codec";
import { checkPersonas, parsePersona } from "@station/core/lib/dj/persona";
import { buildSegmentPlan } from "@station/core/lib/dj/segment-plan";
import type { Persona } from "@station/core/lib/dj/types";
import { parseVoiceRegistry } from "@station/core/lib/dj/voices";
import { indexManifest } from "@station/core/lib/licenses/index-manifest";
import { EMPTY_CATALOG, parseMusicCatalog } from "@/lib/music/catalog";
import { createLlmProvider } from "@station/core/lib/providers/llm/factory";
import { resolveOllamaEnv, type OllamaPorts } from "@station/core/lib/providers/llm/ollama-select";
import type { LlmProvider } from "@station/core/lib/providers/llm/types";
import { createTtsProvider } from "@station/core/lib/providers/tts/factory";
import type { TtsProvider } from "@station/core/lib/providers/tts/types";
import { parseBlockConfig, parseLicenseManifest, parsePlaylist } from "@station/core/lib/scheduler/load-inputs";
import { nodeOllamaPorts } from "./ollama-probe";

const PERSONA_DIR = "content/personas";
const NON_PERSONA_FILES = new Set(["banned-terms.json", "voices.json"]);
const SCRIPTS_DIR = "content/dj-segments/scripts";
export const DEFAULT_SEED = "godwoken";

export interface MainOptions {
  /** Repository root; defaults to the folder above scripts/. */
  root?: string;
  /** Environment; defaults to process.env after loading .env.local and .env. */
  env?: Readonly<Record<string, string | undefined>>;
  log?: (line: string) => void;
  argv?: readonly string[];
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

function loadEnv(root: string): Readonly<Record<string, string | undefined>> {
  // .env.local first: loadEnvFile never overrides a variable that is already set.
  for (const name of [".env.local", ".env"]) {
    const p = join(root, name);
    if (existsSync(p)) process.loadEnvFile(p);
  }
  return process.env;
}

const readJson = (root: string, rel: string): unknown => JSON.parse(readFileSync(join(root, rel), "utf8"));
const writeText = (root: string, rel: string, text: string) => {
  const p = join(root, rel);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, text);
};

/** Returns the process exit code. */
export async function main(options: MainOptions = {}): Promise<number> {
  const root = options.root ?? resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const log = options.log ?? ((line: string) => console.log(line));
  const env = options.env ?? loadEnv(root);
  const { seed } = parseArgs(options.argv ?? process.argv.slice(2));
  const errors: string[] = [];

  const llm = options.llm ?? createLlmProvider(await resolveOllamaEnv(env, log, options.ollamaPorts ?? nodeOllamaPorts), log);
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
  const personas: Persona[] = [];
  const personaFiles = existsSync(join(root, PERSONA_DIR))
    ? readdirSync(join(root, PERSONA_DIR)).filter((f) => f.endsWith(".json") && !NON_PERSONA_FILES.has(f)).sort()
    : [];
  for (const f of personaFiles) {
    const rel = `${PERSONA_DIR}/${f}`;
    const json = tryRead(rel, () => readJson(root, rel));
    if (json === undefined) continue;
    const r = parsePersona(rel, json, [tts.name]);
    if (r.ok) personas.push(r.persona);
    else errors.push(...r.errors.map((e) => e.message));
  }
  const banned = tryRead(`${PERSONA_DIR}/banned-terms.json`, () => parseBannedTerms(readJson(root, `${PERSONA_DIR}/banned-terms.json`)));
  if (banned && !banned.ok) errors.push(...banned.errors);
  const voices = tryRead(`${PERSONA_DIR}/voices.json`, () => parseVoiceRegistry(readJson(root, `${PERSONA_DIR}/voices.json`)));
  if (voices && !voices.ok) errors.push(...voices.errors);
  const voiceRules = tryRead(".kiro/steering/dj-voice.md", () => readFileSync(join(root, ".kiro/steering/dj-voice.md"), "utf8"));
  const blockConfig = tryRead("content/schedule/block-config.json", () => parseBlockConfig(readJson(root, "content/schedule/block-config.json")));
  const playlist = tryRead("content/schedule/playlist.json", () => parsePlaylist(readJson(root, "content/schedule/playlist.json")));
  const licenses = tryRead("content/licenses.json", () => parseLicenseManifest(readJson(root, "content/licenses.json")));
  // Generated tracks get one intro each (generated-music Req 4).
  const musicCatalog = tryRead("content/music/tracks.json", () =>
    existsSync(join(root, "content/music/tracks.json")) ? parseMusicCatalog(readJson(root, "content/music/tracks.json")) : EMPTY_CATALOG,
  );
  const manifestPath = "content/dj-segments/manifest.json";
  const existing = tryRead(manifestPath, () =>
    existsSync(join(root, manifestPath)) ? parseDjSegmentManifest(readFileSync(join(root, manifestPath), "utf8")) : { segments: [] },
  );
  if (blockConfig) errors.push(...checkPersonas(personas, blockConfig).map((e) => e.message));

  if (errors.length || !banned?.ok || !voices?.ok || voiceRules === undefined || !blockConfig || !playlist || !licenses || !existing || !musicCatalog) {
    log("dj:generate stopped. Nothing was written. Problems:");
    for (const e of errors) log(`  - ${e}`);
    return 1;
  }

  // Generate (no writes yet).
  const plan = buildSegmentPlan({ personas, blockConfig, playlist, licenses: indexManifest(licenses), seed, tracks: musicCatalog.tracks });
  const out = await runGeneration(
    {
      plan,
      personas,
      rules: buildContentRules(voiceRules, banned.value),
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
  writeText(root, "content/licenses.json", `${JSON.stringify(out.licenses, null, 2)}\n`);
  writeText(root, manifestPath, serializeDjSegmentManifest(out.manifest));
  const planIds = new Set(plan.map((p) => p.segmentId));
  const written = new Set(out.scripts.map((s) => s.segmentId));
  for (const s of out.scripts) writeText(root, `${SCRIPTS_DIR}/${s.segmentId}.json`, `${JSON.stringify(s, null, 2)}\n`);
  for (const id of planIds) {
    const p = join(root, SCRIPTS_DIR, `${id}.json`);
    if (!written.has(id) && existsSync(p)) rmSync(p);
  }
  writeText(root, "content/dj-segments/generation-report.json", `${JSON.stringify(out.report, null, 2)}\n`);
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
