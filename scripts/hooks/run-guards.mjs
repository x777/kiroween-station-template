#!/usr/bin/env node
// Usage: node scripts/hooks/run-guards.mjs [license|gitignore|dj|requests|radio|neutrality|apps|all]
// Exit code 0 = OK, 1 = problems found (printed to stderr).
// Used by Kiro hooks in .kiro/hooks/ and by `npm run guards`. The folders each guard reads come from guardScanFolders in
// guards.mjs, which covers packages/station-core and every app under apps/.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CORE_FOLDERS,
  KIRO_PROBE_PATHS,
  LICENCE_POLICY,
  LICENSE_MANIFEST,
  MEDIA_FOLDER,
  checkAppIsolation,
  checkDjPurity,
  checkEnvVars,
  checkGitignoreHidesTools,
  checkGitignoreKeepsKiro,
  checkLicenses,
  checkNeutrality,
  checkProviderConstruction,
  checkRadioPurity,
  checkRequestApiImports,
  checkRequestEnv,
  checkRequestPurity,
  checkRuntimeImports,
  checkUiProviderImports,
  guardScanFolders,
  isMediaFile,
  isNeutralSource,
  isScannedSource,
  stationFolders,
  toPosix,
} from "./guards.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));

/** @param {string} dir @returns {string[]} */
function walk(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

/** Text of a repo file, or undefined when it does not exist. */
/** @param {string} path */
const readText = (path) => (existsSync(join(root, path)) ? readFileSync(join(root, path), "utf8") : undefined);

/** The station apps: every folder under apps/ with a package.json. */
const apps = existsSync(join(root, "apps")) ? readdirSync(join(root, "apps")).filter((name) => existsSync(join(root, "apps", name, "package.json"))) : [];
const SCAN = guardScanFolders(apps);

/** Each station folder's media against its own manifest; every problem names the station folder. */
function licenseGuard() {
  return stationFolders(apps).flatMap((station) => {
    const media = walk(join(root, station, MEDIA_FOLDER))
      .map((f) => toPosix(relative(join(root, station), f)))
      .filter(isMediaFile);
    const label = station === "" ? "" : `${station.replace(/\/$/, "")}: `;
    const text = readText(`${station}${LICENSE_MANIFEST}`);
    if (text === undefined) return media.length ? [`${label}${LICENSE_MANIFEST} is missing but media files exist`] : [];
    try {
      return checkLicenses(media, JSON.parse(text), LICENCE_POLICY).map((problem) => `${label}${problem}`);
    } catch (err) {
      return [`${label}${LICENSE_MANIFEST} is not valid JSON: ${/** @type {Error} */ (err).message}`];
    }
  });
}

function gitignoreGuard() {
  const path = join(root, ".gitignore");
  const gitignore = existsSync(path) ? readFileSync(path, "utf8") : "";
  const problems = [...checkGitignoreKeepsKiro(gitignore), ...checkGitignoreHidesTools(gitignore)];
  // Cross-check with git itself when available (covers nested/global ignore files).
  try {
    const out = execFileSync("git", ["check-ignore", "--no-index", ...KIRO_PROBE_PATHS], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    for (const p of out.split(/\r?\n/).filter(Boolean)) {
      const msg = `git reports "${p}" as ignored. The .kiro folder must be committed.`;
      if (!problems.some((x) => x.includes(`"${p}"`))) problems.push(msg);
    }
  } catch {
    // Exit code 1 means nothing ignored; git missing is fine too.
  }
  return problems;
}

/** Source files under the given repo-relative folders, as { path, text }. */
/** @param {...string} dirs */
function sources(...dirs) {
  return dirs
    .flatMap((d) => walk(join(root, d)))
    .map((f) => toPosix(relative(root, f)))
    .filter(isScannedSource)
    .map((p) => ({ path: p, text: readFileSync(join(root, p), "utf8") }));
}

/** The generation variables (LLM, TTS, music) are listed in the root .env.example. */
const generationEnv = () => readText(".env.example") ?? "";
/** An app's runtime variables are listed in its own .env.example, or in the root's while the app has none. */
/** @param {string} app */
const runtimeEnv = (app) => readText(`apps/${app}/.env.example`) ?? generationEnv();

function djGuard() {
  const files = sources(...SCAN.dj);
  return [...checkDjPurity(files), ...checkUiProviderImports(files), ...checkProviderConstruction(files), ...checkEnvVars(files, generationEnv())];
}

function requestsGuard() {
  const files = sources(...SCAN.requests);
  const env = apps.length
    ? apps.flatMap((app) => checkRequestEnv(files.filter((f) => !f.path.startsWith("apps/") || f.path.startsWith(`apps/${app}/`)), runtimeEnv(app)).map((p) => `${app}: ${p}`))
    : checkRequestEnv(files, generationEnv());
  return [...checkRequestPurity(files), ...checkRequestApiImports(files), ...env];
}

/** Radio_Model purity; UI provider imports (components, app/page.tsx) are covered by djGuard. */
function radioGuard() {
  return checkRadioPurity(sources(...SCAN.radio));
}

/** No core source file holds a station's words (its own literals file lists them). */
function neutralityGuard() {
  const files = CORE_FOLDERS.flatMap((d) => walk(join(root, d)))
    .map((f) => toPosix(relative(root, f)))
    .filter(isNeutralSource)
    .map((p) => ({ path: p, text: readFileSync(join(root, p), "utf8") }));
  const stations = apps
    .filter((app) => existsSync(join(root, "apps", app, "station.config.ts")))
    .map((app) => {
      const text = readText(`apps/${app}/station.literals.json`);
      return { app, literals: text === undefined ? undefined : JSON.parse(text) };
    });
  return checkNeutrality(files, stations);
}

/** Every app builds from its own folder and the core, and runs without a build-time module. */
function appsGuard() {
  const inApps = apps.flatMap((app) => [`apps/${app}/src`, `apps/${app}/app`]);
  const configs = apps.flatMap((app) => ["station.config.ts", "next.config.ts"].map((f) => `apps/${app}/${f}`)).filter((p) => existsSync(join(root, p)));
  const files = [...sources(...inApps), ...configs.map((p) => ({ path: p, text: readFileSync(join(root, p), "utf8") }))];
  return [...checkAppIsolation(files), ...checkRuntimeImports([...files, ...sources("packages/station-core/src/components")])];
}

const mode = process.argv[2] ?? "all";
const guards = {
  license: ["License guard", licenseGuard],
  gitignore: [".kiro gitignore guard", gitignoreGuard],
  dj: ["DJ/provider purity, env and import guard", djGuard],
  requests: ["Request-line purity, provider and env guard", requestsGuard],
  radio: ["Radio_Model purity guard", radioGuard],
  neutrality: ["Core neutrality guard", neutralityGuard],
  apps: ["App isolation guard", appsGuard],
};
const selected =
  mode === "all" ? Object.values(guards) : guards[/** @type {keyof typeof guards} */ (mode)] ? [guards[/** @type {keyof typeof guards} */ (mode)]] : null;

if (!selected) {
  console.error(`Unknown guard "${mode}". Use ${Object.keys(guards).join(" | ")} | all.`);
  process.exit(1);
}

let failed = false;
for (const [label, fn] of selected) {
  const problems = /** @type {() => string[]} */ (fn)();
  if (problems.length) {
    failed = true;
    console.error(`${label}: FAILED`);
    for (const p of problems) console.error(`  - ${p}`);
  } else {
    console.log(`${label}: OK`);
  }
}
if (failed) {
  console.error(
    "Fix a licence problem with an allowed row in the station's content/licenses.json (music: CC0-1.0, PDM-1.0 with a verification note, or its model's own licence), or remove the file.",
  );
  process.exit(1);
}
