#!/usr/bin/env node
// Usage: node scripts/hooks/run-guards.mjs [license|gitignore|dj|requests|all]
// Exit code 0 = OK, 1 = problems found (printed to stderr).
// Used by Kiro hooks in .kiro/hooks/ and by `npm run guards`.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import {
  KIRO_PROBE_PATHS,
  checkDjPurity,
  checkEnvVars,
  checkGitignoreKeepsKiro,
  checkLicenses,
  checkProviderConstruction,
  checkRadioPurity,
  checkRequestApiImports,
  checkRequestEnv,
  checkRequestPurity,
  checkUiProviderImports,
  isMediaFile,
  toPosix,
} from "./guards.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const MEDIA_ROOT = join(root, "public", "audio");
const MANIFEST = join(root, "content", "licenses.json");

/** @param {string} dir @returns {string[]} */
function walk(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

function licenseGuard() {
  const media = walk(MEDIA_ROOT)
    .map((f) => toPosix(relative(root, f)))
    .filter(isMediaFile);
  if (!existsSync(MANIFEST)) {
    return media.length ? ["content/licenses.json is missing but media files exist"] : [];
  }
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(MANIFEST, "utf8"));
  } catch (err) {
    return [`content/licenses.json is not valid JSON: ${/** @type {Error} */ (err).message}`];
  }
  return checkLicenses(media, manifest);
}

function gitignoreGuard() {
  const path = join(root, ".gitignore");
  const problems = existsSync(path) ? checkGitignoreKeepsKiro(readFileSync(path, "utf8")) : [];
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

/** Source files under the given top-level folders, as { path, text }. */
function sources(...dirs) {
  return dirs
    .flatMap((d) => walk(join(root, d)))
    .map((f) => toPosix(relative(root, f)))
    .filter((p) => /\.(ts|tsx|mts|js|mjs)$/.test(p) && !p.includes("node_modules/"))
    .map((p) => ({ path: p, text: readFileSync(join(root, p), "utf8") }));
}

function djGuard() {
  const files = sources("src", "app", "scripts");
  const envPath = join(root, ".env.example");
  const envExample = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
  return [...checkDjPurity(files), ...checkUiProviderImports(files), ...checkProviderConstruction(files), ...checkEnvVars(files, envExample)];
}

function requestsGuard() {
  const files = sources("src", "app");
  const envPath = join(root, ".env.example");
  const envExample = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
  return [...checkRequestPurity(files), ...checkRequestApiImports(files), ...checkRequestEnv(files, envExample)];
}

/** Radio_Model purity; UI provider imports (src/components/radio, app/page.tsx) are covered by djGuard. */
function radioGuard() {
  return checkRadioPurity(sources("src"));
}

const mode = process.argv[2] ?? "all";
const guards = {
  license: ["License guard", licenseGuard],
  gitignore: [".kiro gitignore guard", gitignoreGuard],
  dj: ["DJ/provider purity, env and import guard", djGuard],
  requests: ["Request-line purity, provider and env guard", requestsGuard],
  radio: ["Radio_Model purity guard", radioGuard],
};
const selected =
  mode === "all" ? Object.values(guards) : guards[/** @type {keyof typeof guards} */ (mode)] ? [guards[/** @type {keyof typeof guards} */ (mode)]] : null;

if (!selected) {
  console.error(`Unknown guard "${mode}". Use license | gitignore | dj | requests | radio | all.`);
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
    "Fix: add a CC0/generated row to content/licenses.json, remove the file, or remove .kiro from .gitignore.",
  );
  process.exit(1);
}
