// Pure guard logic shared by Kiro hooks and `npm run guards`.
// No filesystem access here so it can be unit-tested.

/** File extensions treated as media that need a license manifest row. */
export const MEDIA_EXTENSIONS = [
  ".mp3",
  ".wav",
  ".ogg",
  ".oga",
  ".opus",
  ".m4a",
  ".aac",
  ".flac",
  ".webm",
];

/**
 * The licence policy, a copy of packages/station-core/src/lib/licenses/policy.ts in plain JavaScript, because the hooks run
 * this file with plain Node. scripts/hooks/licence-policy.test.ts fails when the two differ.
 * @typedef {{ licence: string, display: string, licenceUrl: string, cc0Verified: false | { on: string, by: string, note: string } }} ModelLicence
 * @typedef {{ byKind: Record<string, readonly string[]>, models: Record<string, ModelLicence> }} LicencePolicy
 */

const SPOKEN_OR_MADE = ["CC0-1.0", "generated"];

/** The rules from before the station template: music is CC0 only. */
/** @type {LicencePolicy} */
export const LEGACY_LICENCE_POLICY = {
  byKind: { music: ["CC0-1.0"], dj: SPOKEN_OR_MADE, ident: SPOKEN_OR_MADE, sfx: SPOKEN_OR_MADE, bed: SPOKEN_OR_MADE },
  models: {},
};

/** Today's rules: music may also be verified public domain, or carry the licence of the model that made it. */
/** @type {LicencePolicy} */
export const LICENCE_POLICY = {
  byKind: { ...LEGACY_LICENCE_POLICY.byKind, music: ["CC0-1.0", "PDM-1.0"] },
  models: {
    "comfyui:minimax-music3": {
      licence: "LicenseRef-MiniMax-Music3-Community",
      display: "MiniMax-Music3",
      licenceUrl: "https://huggingface.co/MiniMaxAI/MiniMax-Music3/blob/main/LICENSE",
      cc0Verified: false,
    },
  },
};

/** Sample paths inside .kiro that must never be gitignored. */
export const KIRO_PROBE_PATHS = [
  ".kiro",
  ".kiro/steering/tech.md",
  ".kiro/hooks/license-guard.json",
  ".kiro/specs/broadcast-engine/requirements.md",
];

/** @param {string} p */
export function toPosix(p) {
  return p.replace(/\\/g, "/").replace(/^\.\//, "");
}

// ---------------------------------------------------------------------------
// Where the guarded code lives. Every station is an app folder apps/<app>/ with its own src/, app/, content/ and
// public/; the shared code is packages/station-core. The predicates below read a path with its apps/<app>/ prefix taken
// off, so "apps/x/app/page.tsx" is guarded as "app/page.tsx" and a new app needs no guard edit.

/** Folders that hold lib/ and components/: an app's src/ and the core package's src/. */
export const SOURCE_ROOTS = ["src/", "packages/station-core/src/"];
/** Folders that hold scripts: the repo scripts and the core package's generation scripts. */
export const SCRIPT_ROOTS = ["scripts/", "packages/station-core/scripts/"];

/** A station folder's licence manifest and media folder, relative to that folder. */
export const LICENSE_MANIFEST = "content/licenses.json";
export const MEDIA_FOLDER = "public/audio";
/** The frozen legacy station that the core's tests run on. */
export const LEGACY_FIXTURE = "packages/station-core/src/test/fixtures/legacy-station/";

/** @param {string} prefix */
const folderOf = (prefix) => prefix.replace(/\/$/, "");
/** The path inside its app ("app/page.tsx" for "apps/x/app/page.tsx"); any other path unchanged. */
/** @param {string} p repo-relative posix path */
export const belowApp = (p) => p.replace(/^apps\/[^/]+\//, "");

/**
 * The station folders whose media the license guard checks, each against its own manifest: every app, the legacy
 * fixture, and the repo root ("") while it still has a manifest or media of its own.
 * @param {readonly string[]} apps folder names under apps/
 */
export const stationFolders = (apps) => ["", ...apps.map((app) => `apps/${app}/`), LEGACY_FIXTURE];

/**
 * The repo-relative folders that each guard mode of run-guards.mjs reads. scripts/hooks/guard-reach.test.ts
 * proves that every guard reads files from each folder it covers, wherever that folder lives.
 * @param {readonly string[]} apps folder names under apps/
 */
export function guardScanFolders(apps) {
  const inApps = (/** @type {string} */ folder) => apps.map((app) => `apps/${app}/${folder}`);
  const source = [...SOURCE_ROOTS.map(folderOf), ...inApps("src")];
  return {
    license: stationFolders(apps).map((station) => `${station}${MEDIA_FOLDER}`),
    dj: [...source, "app", ...inApps("app"), ...SCRIPT_ROOTS.map(folderOf)],
    requests: [...source, "app", ...inApps("app")],
    radio: source,
  };
}

/** The scan folders without any app: the repo root and the core package. */
export const GUARD_SCAN_FOLDERS = Object.freeze({ ...guardScanFolders([]), license: [MEDIA_FOLDER] });

/** Source files that the dj, requests and radio guards read from their scan folders. */
/** @param {string} p repo-relative posix path */
export const isScannedSource = (p) => /\.(ts|tsx|mts|js|mjs)$/.test(p) && !p.includes("node_modules/");

/**
 * The path below its source root ("lib/dj/a.ts" for "packages/station-core/src/lib/dj/a.ts"), or undefined
 * for a path outside every source root.
 * @param {string} path repo-relative posix path
 */
export function sourcePath(path) {
  const p = belowApp(path);
  const root = SOURCE_ROOTS.find((r) => p.startsWith(r));
  return root === undefined ? undefined : p.slice(root.length);
}

/** @param {string} p @param {string} folder a folder below a source root, such as "lib/dj/" */
const inSource = (p, folder) => sourcePath(p)?.startsWith(folder) ?? false;
/** @param {string} p */
const inScripts = (p) => SCRIPT_ROOTS.some((r) => belowApp(p).startsWith(r));

/** @param {string} p */
export function isMediaFile(p) {
  const lower = p.toLowerCase();
  return MEDIA_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

/**
 * @typedef {{
 *   file: string,
 *   kind: string,
 *   license: string,
 *   allowed: boolean,
 *   generator?: string,
 *   sourceUrl?: string,
 *   verification?: string,
 *   title?: string,
 * }} ManifestEntry
 */

const filled = (/** @type {unknown} */ x) => typeof x === "string" && x.trim() !== "";

/**
 * What is wrong with an allowed row's licence.
 * @param {ManifestEntry} entry
 * @param {LicencePolicy} policy
 * @returns {string[]}
 */
function licenceProblems(entry, policy) {
  const model = entry.generator !== undefined && Object.hasOwn(policy.models, entry.generator) ? policy.models[entry.generator] : undefined;
  if (entry.kind === "music" && model && entry.license === model.licence) return [];
  const allowed = policy.byKind[entry.kind] ?? [];
  if (!allowed.includes(entry.license)) {
    const own = model ? `, or ${model.licence} for ${model.display}` : "";
    return [`license "${entry.license}" is not allowed for kind "${entry.kind}" (allowed: ${allowed.join(", ")}${own})`];
  }
  if (entry.license === "generated") return filled(entry.generator) ? [] : ["generated asset must name its `generator`"];
  /** @type {string[]} */
  const problems = [];
  if (!filled(entry.sourceUrl)) problems.push(`${entry.license === "CC0-1.0" ? "CC0" : entry.license} asset must have a \`sourceUrl\``);
  if (entry.license === "PDM-1.0" && !filled(entry.verification)) problems.push("PDM-1.0 asset must have a `verification` note: what was checked, by whom and when");
  if (entry.license === "CC0-1.0" && model && !model.cc0Verified) {
    problems.push(`made with ${model.display}, whose CC0 check is not recorded; use license "${model.licence}"`);
  }
  return problems;
}

/**
 * Check media files against the license manifest.
 * @param {string[]} mediaFiles paths relative to the manifest's station folder
 * @param {{ assets: ManifestEntry[] }} manifest
 * @param {LicencePolicy} [policy] the rules from before the station template by default
 * @returns {string[]} problems (empty when everything is licensed)
 */
export function checkLicenses(mediaFiles, manifest, policy = LEGACY_LICENCE_POLICY) {
  /** @type {string[]} */
  const problems = [];
  const assets = Array.isArray(manifest?.assets) ? manifest.assets : null;
  if (!assets) return ["content/licenses.json: missing `assets` array"];

  /** @type {Map<string, ManifestEntry>} */
  const byFile = new Map();
  for (const entry of assets) {
    if (!entry || typeof entry.file !== "string") {
      problems.push("content/licenses.json: entry without a `file` string");
      continue;
    }
    const key = toPosix(entry.file);
    if (byFile.has(key)) problems.push(`${key}: duplicate manifest entry`);
    byFile.set(key, entry);

    if (!Object.hasOwn(policy.byKind, entry.kind)) problems.push(`${key}: unknown kind "${entry.kind}" (use ${Object.keys(policy.byKind).join(" | ")})`);
    else if (entry.allowed === true) problems.push(...licenceProblems(entry, policy).map((p) => `${key}: ${p}`));
  }

  for (const raw of mediaFiles) {
    const file = toPosix(raw);
    const entry = byFile.get(file);
    if (!entry) problems.push(`${file}: no row in content/licenses.json`);
    else if (entry.allowed !== true) problems.push(`${file}: manifest row is not allowed (allowed !== true)`);
  }
  return problems;
}

/**
 * Convert one gitignore pattern to a RegExp over repo-relative posix paths.
 * Supports `*`, `**`, `?`, leading `/` anchoring and trailing `/` (directory).
 * @param {string} pattern
 */
function gitignorePatternToRegExp(pattern) {
  let p = pattern;
  if (p.endsWith("/")) p = p.slice(0, -1);
  const anchored = p.startsWith("/") || p.slice(0, -1).includes("/");
  if (p.startsWith("/")) p = p.slice(1);

  let re = "";
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === "*") {
      if (p[i + 1] === "*") {
        re += ".*";
        i++;
        if (p[i + 1] === "/") i++;
      } else {
        re += "[^/]*";
      }
    } else if (c === "?") {
      re += "[^/]";
    } else {
      re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  const prefix = anchored ? "^" : "^(?:.*/)?";
  // A match on a path or any of its parent directories ignores the path.
  return new RegExp(`${prefix}${re}(?:/.*)?$`);
}

/**
 * True when the given gitignore content ignores the path (last match wins).
 * @param {string} gitignore
 * @param {string} path
 */
export function isIgnored(gitignore, path) {
  let ignored = false;
  for (const rawLine of gitignore.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const negate = line.startsWith("!");
    const pattern = negate ? line.slice(1) : line;
    if (!pattern) continue;
    if (gitignorePatternToRegExp(pattern).test(path)) ignored = !negate;
  }
  return ignored;
}

/**
 * @param {string} gitignore
 * @returns {string[]} problems (empty when .kiro is not ignored)
 */
export function checkGitignoreKeepsKiro(gitignore) {
  return KIRO_PROBE_PATHS.filter((p) => isIgnored(gitignore, p)).map(
    (p) => `.gitignore ignores "${p}". The .kiro folder must be committed (Kiroween submission rule).`,
  );
}

// ---------------------------------------------------------------------------
// ai-dj-tts guards (Req 2.4, 6.3, 10.6, 11.8, 12.1, 12.2, 12.4, 12.5).
// Each takes `{ path, text }[]` (repo-relative posix paths) and returns problems.

/** @typedef {{ path: string, text: string }} SourceFile */

const IMPORT_RE = /(?:import|export)\s[^'"`;]*?from\s*["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)|require\(\s*["']([^"']+)["']\s*\)|^\s*import\s*["']([^"']+)["']/gm;

/** @param {string} text */
export function importsOf(text) {
  /** @type {string[]} */
  const out = [];
  for (const m of text.matchAll(IMPORT_RE)) out.push(m[1] ?? m[2] ?? m[3] ?? m[4] ?? "");
  return out.filter(Boolean);
}

/** Drop line and block comments so prose in comments does not trip the scans. */
/** @param {string} text */
export function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

const PURE_FORBIDDEN = [/^react(\/|$)/, /^react-dom(\/|$)/, /^next(\/|$)/, /^(node:)?fs(\/|$)/, /^(node:)?child_process$/];
const BROWSER_GLOBALS = /\b(window|document|navigator|localStorage|sessionStorage|speechSynthesis)\s*\./;
const SOURCE_EXT = /\.(ts|tsx|mts|js|mjs)$/;

/** A provider module through the app alias or any path through lib/ (`@station/core/lib/providers/...`, `../../lib/providers/...`). */
const PROVIDER_IMPORT = /(^@\/lib\/providers)|(\/lib\/providers(\/|$))/;
/** The same, plus the relative path a module inside the core's lib/ uses (`../providers/...`). */
const LIB_PROVIDER_IMPORT = /(^@\/lib\/providers)|(\/lib\/providers(\/|$))|(^(\.\.?\/)+providers(\/|$))/;

/** @param {string} p */
const isPureDjFile = (p) => {
  const below = sourcePath(p);
  return (
    below !== undefined &&
    (below.startsWith("lib/dj/") || below.startsWith("lib/music/") || /^lib\/providers\/(llm|tts|music)\/types\.ts$/.test(below)) &&
    SOURCE_EXT.test(p)
  );
};

/** lib/dj, lib/music and provider interface files import no React, Next.js, fs or child_process and use no browser globals. */
/** @param {SourceFile[]} files */
export function checkDjPurity(files) {
  /** @type {string[]} */
  const problems = [];
  for (const f of files) {
    if (!isPureDjFile(f.path)) continue;
    for (const spec of importsOf(f.text)) {
      if (PURE_FORBIDDEN.some((re) => re.test(spec))) problems.push(`${f.path}: imports "${spec}" (src/lib/dj and provider interfaces must stay pure)`);
    }
    const m = BROWSER_GLOBALS.exec(stripComments(f.text));
    if (m) problems.push(`${f.path}: uses browser global "${m[1]}"`);
  }
  return problems;
}

/** @param {string} p */
const isUiFile = (p) => belowApp(p).startsWith("app/") || inSource(p, "components/") || /^apps\/[^/]+\/src\//.test(p);

/** app/, components/ and an app's own src/ never import LLM or TTS providers. */
/** @param {SourceFile[]} files */
export function checkUiProviderImports(files) {
  /** @type {string[]} */
  const problems = [];
  for (const f of files) {
    if (!isUiFile(f.path)) continue;
    for (const spec of importsOf(f.text)) {
      if (PROVIDER_IMPORT.test(spec)) problems.push(`${f.path}: imports "${spec}" (no LLM/TTS provider while serving listeners)`);
    }
  }
  return problems;
}

/** The provider factories, in both homes: the only non-test files that may construct a concrete provider. */
export const PROVIDER_FACTORY_FILES = SOURCE_ROOTS.flatMap((r) => ["llm", "tts", "music"].map((kind) => `${r}lib/providers/${kind}/factory.ts`));
const CONSTRUCT_RE = /\bnew\s+(Mock|Cloudflare|Groq|Gemini|Ollama|Piper|Kokoro|ComfyUi)(Llm|Tts|Music)Provider\s*\(/;

/** @param {string} p */
const isTestPath = (p) => /\.test\.(ts|tsx|mts|js|mjs)$/.test(p) || /\/testing\//.test(p) || inSource(p, "test/");
/** @param {string} p */
const readsProviderConstruction = (p) => !PROVIDER_FACTORY_FILES.includes(p) && !isTestPath(p);

/** Concrete providers are constructed only in the factory files (tests excepted). */
/** @param {SourceFile[]} files */
export function checkProviderConstruction(files) {
  /** @type {string[]} */
  const problems = [];
  for (const f of files) {
    if (!readsProviderConstruction(f.path)) continue;
    const m = CONSTRUCT_RE.exec(stripComments(f.text));
    if (m) problems.push(`${f.path}: constructs ${m[1]}${m[2]}Provider; use createLlmProvider / createTtsProvider`);
  }
  return problems;
}

/** @param {string} envExample */
export function envExampleNames(envExample) {
  return new Set(
    envExample
      .split(/\r?\n/)
      .map((l) => /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(l)?.[1])
      .filter(Boolean),
  );
}

const ENV_READ_RE = /\benv\s*(?:\.\s*([A-Z][A-Z0-9_]*)|\[\s*["']([A-Z][A-Z0-9_]*)["']\s*\])/g;
const ENV_NAME_LITERAL_RE = /["']((?:CLOUDFLARE|GROQ|GEMINI|OLLAMA|PIPER|LLM|TTS|MUSIC|COMFYUI)_[A-Z0-9_]+)["']/g;

/** @param {string} p */
const readsEnvVars = (p) => (inSource(p, "lib/providers/") || inScripts(p)) && !isTestPath(p);

/**
 * Every env variable read in lib/providers and the scripts is listed in .env.example, and no
 * NEXT_PUBLIC_ name appears in provider code.
 * @param {SourceFile[]} files
 * @param {string} envExample
 */
export function checkEnvVars(files, envExample) {
  const listed = envExampleNames(envExample);
  /** @type {string[]} */
  const problems = [];
  for (const f of files) {
    if (!readsEnvVars(f.path)) continue;
    const inProviders = inSource(f.path, "lib/providers/");
    const code = stripComments(f.text);
    const names = new Set();
    for (const m of code.matchAll(ENV_READ_RE)) names.add(m[1] ?? m[2]);
    if (inProviders) for (const m of code.matchAll(ENV_NAME_LITERAL_RE)) names.add(m[1]);
    for (const name of names) {
      if (!listed.has(/** @type {string} */ (name))) problems.push(`${f.path}: reads ${name}, which is not listed in .env.example`);
    }
    if (inProviders && /NEXT_PUBLIC_/.test(code)) problems.push(`${f.path}: provider code must not use NEXT_PUBLIC_ variables`);
  }
  return problems;
}

// ---------------------------------------------------------------------------
// listener-requests guards (Req 10.1, 10.2, 10.6, 10.7).

const REQUEST_FORBIDDEN = [
  /^react(\/|$)/,
  /^react-dom(\/|$)/,
  /^next(\/|$)/,
  /^(node:)?crypto$/,
  /^(node:)?fs(\/|$)/,
  /^(node:)?child_process$/,
  LIB_PROVIDER_IMPORT,
];
const CRYPTO_IMPORT = /^(node:)?crypto$/;
const PROCESS_ENV = /\bprocess\s*\.\s*env\b/;

/** @param {string} p */
const isRequestLib = (p) => inSource(p, "lib/requests/") && SOURCE_EXT.test(p);
/**
 * lib/requests/server, the Request_API's server context, is the one request folder that may import node:crypto and
 * read process.env (station-template task 4.3). Files, child processes, providers, React and Next.js stay banned there.
 * @param {string} p
 */
const isRequestServer = (p) => inSource(p, "lib/requests/server/");
/** @param {string} p */
const isRequestApi = (p) => belowApp(p).startsWith("app/api/requests/") && SOURCE_EXT.test(p);

/**
 * lib/requests imports no React, Next.js, crypto, fs or provider module, reads no process.env and uses no browser
 * globals; lib/requests/server may import node:crypto and read process.env.
 * @param {SourceFile[]} files
 */
export function checkRequestPurity(files) {
  /** @type {string[]} */
  const problems = [];
  for (const f of files) {
    if (!isRequestLib(f.path)) continue;
    const server = isRequestServer(f.path);
    for (const spec of importsOf(f.text)) {
      if (server && CRYPTO_IMPORT.test(spec)) continue;
      if (REQUEST_FORBIDDEN.some((re) => re.test(spec))) problems.push(`${f.path}: imports "${spec}" (src/lib/requests must stay pure; inject ports instead)`);
    }
    const code = stripComments(f.text);
    const m = BROWSER_GLOBALS.exec(code);
    if (m) problems.push(`${f.path}: uses browser global "${m[1]}"`);
    if (!server && PROCESS_ENV.test(code)) problems.push(`${f.path}: reads process.env (only lib/requests/server may; pass env values in)`);
  }
  return problems;
}

/** app/api/requests never imports an LLM or TTS provider (no provider call while serving a request). */
/** @param {SourceFile[]} files */
export function checkRequestApiImports(files) {
  /** @type {string[]} */
  const problems = [];
  for (const f of files) {
    if (!isRequestApi(f.path)) continue;
    for (const spec of importsOf(f.text)) {
      if (PROVIDER_IMPORT.test(spec)) problems.push(`${f.path}: imports "${spec}" (no LLM/TTS provider in the Request_API)`);
    }
  }
  return problems;
}

// ---------------------------------------------------------------------------
// retro-radio-ui guards (Req 12.5, 15.3, 15.4).

const RADIO_FORBIDDEN = [...PURE_FORBIDDEN, LIB_PROVIDER_IMPORT];
const RADIO_GLOBALS =
  /\b(window|document|navigator|localStorage|sessionStorage|speechSynthesis|crypto)\s*\.|\bfetch\s*\(|\bnew\s+(Audio|AudioContext|SpeechSynthesisUtterance)\s*\(/;

/** @param {string} p */
const isRadioModel = (p) => (inSource(p, "lib/radio/") || inSource(p, "lib/procedural/")) && SOURCE_EXT.test(p);
/** @param {string} p */
const readsRadioPurity = (p) => isRadioModel(p) && !isTestPath(p);

/**
 * The Radio_Model (lib/radio, and the recipes of lib/procedural) imports no React, Next.js, fs, child_process or provider module and
 * uses no browser globals (window, document, localStorage, fetch, crypto, Audio, ...). Tests run in Node and are skipped.
 * @param {SourceFile[]} files
 */
export function checkRadioPurity(files) {
  /** @type {string[]} */
  const problems = [];
  for (const f of files) {
    if (!readsRadioPurity(f.path)) continue;
    for (const spec of importsOf(f.text)) {
      if (RADIO_FORBIDDEN.some((re) => re.test(spec))) problems.push(`${f.path}: imports "${spec}" (src/lib/radio must stay pure; inject ports instead)`);
    }
    const m = RADIO_GLOBALS.exec(stripComments(f.text));
    if (m) problems.push(`${f.path}: uses browser global "${(m[1] ?? m[2] ?? m[0]).trim()}"`);
  }
  return problems;
}

export const REQUEST_ENV_VARS = ["REQUESTS_HASH_SALT", "REQUEST_STORE"];

/** @param {string} p */
const readsRequestEnv = (p) => (isRequestLib(p) || isRequestApi(p)) && !isTestPath(p);

/**
 * REQUESTS_HASH_SALT and REQUEST_STORE are listed in .env.example, and no NEXT_PUBLIC_ name
 * appears in request-line code.
 * @param {SourceFile[]} files
 * @param {string} envExample
 */
export function checkRequestEnv(files, envExample) {
  const listed = envExampleNames(envExample);
  /** @type {string[]} */
  const problems = REQUEST_ENV_VARS.filter((n) => !listed.has(n)).map((n) => `.env.example: missing ${n} (listener requests)`);
  for (const f of files) {
    if (!readsRequestEnv(f.path)) continue;
    if (/NEXT_PUBLIC_/.test(stripComments(f.text))) problems.push(`${f.path}: request-line code must not use NEXT_PUBLIC_ variables`);
  }
  return problems;
}

/**
 * The files each check reads, by guard mode of run-guards.mjs: a check reads a scanned source file when its
 * filter accepts the path. scripts/hooks/guard-reach.test.ts walks the repository with these filters and
 * GUARD_SCAN_FOLDERS, so a move that leaves a guard reading nothing fails a test instead of passing silently.
 */
export const GUARD_READS = Object.freeze({
  dj: {
    checkDjPurity: isPureDjFile,
    checkUiProviderImports: isUiFile,
    checkProviderConstruction: readsProviderConstruction,
    checkEnvVars: readsEnvVars,
  },
  requests: {
    checkRequestPurity: isRequestLib,
    checkRequestApiImports: isRequestApi,
    checkRequestEnv: readsRequestEnv,
  },
  radio: {
    checkRadioPurity: readsRadioPurity,
  },
});

// ---------------------------------------------------------------------------
// station-template guards: the core stays neutral, and the apps stay apart (Req 1.4, 2.1, 2.2, 13.1, 13.3, 13.5).

/** @typedef {{ strings: string[], numbers: number[] }} StationLiterals */

/** Folders whose files belong to every station, so they may hold no station's words. */
export const CORE_FOLDERS = ["packages/station-core/src", "packages/station-core/scripts"];

/** Core source the neutrality guard reads: code and styles, without tests and test helpers. */
/** @param {string} p repo-relative posix path */
export const isNeutralSource = (p) => /\.(ts|tsx|mts|js|mjs|css)$/.test(p) && CORE_FOLDERS.some((d) => p.startsWith(`${d}/`)) && !isTestPath(p);

/** @param {string} s */
const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/**
 * Finds a station's word or number. Spaces, hyphens and underscores stand for each other or for nothing, in any case;
 * a word under 6 characters matches in its exact case, and a number as a whole token.
 * @param {string | number} literal
 */
export function literalPattern(literal) {
  if (typeof literal === "number") return new RegExp(`(?<![\\w.])${literal}(?![\\w.]|\\.\\d)`);
  const body = literal
    .split(/[\s_-]+/)
    .map(escapeRegExp)
    .join("[\\s_-]*");
  return new RegExp(`(?<![A-Za-z0-9])${body}(?![A-Za-z0-9])`, literal.length < 6 ? "" : "i");
}

/**
 * The Core_Neutrality_Guard: no core source file, comments included, holds a station's name, call sign, persona or
 * frequency. Each problem names the file, the line, the literal and its app.
 * @param {SourceFile[]} files
 * @param {{ app: string, literals: StationLiterals | undefined }[]} stations
 */
export function checkNeutrality(files, stations) {
  /** @type {string[]} */
  const problems = [];
  for (const { app, literals } of stations) {
    if (!literals) {
      problems.push(`apps/${app}/station.literals.json is missing; run npm run station:literals`);
      continue;
    }
    for (const literal of [...literals.strings, ...literals.numbers]) {
      const pattern = literalPattern(literal);
      for (const f of files) {
        if (!isNeutralSource(f.path)) continue;
        f.text.split(/\r?\n/).forEach((line, i) => {
          if (pattern.test(line)) problems.push(`${f.path}:${i + 1}: holds ${JSON.stringify(literal)}, which belongs to apps/${app}`);
        });
      }
    }
  }
  return problems;
}

/** Resolve a relative import against its file, as a repo-relative posix path. */
/** @param {string} file @param {string} spec */
function resolveImport(file, spec) {
  const parts = file.split("/").slice(0, -1);
  for (const part of spec.split("/")) {
    if (part === "..") parts.pop();
    else if (part !== ".") parts.push(part);
  }
  return parts.join("/");
}

/** Each app stands alone: a relative import never leaves its folder. @station/core and npm packages pass. */
/** @param {SourceFile[]} files */
export function checkAppIsolation(files) {
  /** @type {string[]} */
  const problems = [];
  for (const f of files) {
    const app = /^apps\/[^/]+\//.exec(f.path)?.[0];
    if (!app) continue;
    for (const spec of importsOf(f.text)) {
      if (spec.startsWith(".") && !`${resolveImport(f.path, spec)}/`.startsWith(app)) problems.push(`${f.path}: imports "${spec}", which leaves ${app}; use @station/core`);
    }
  }
  return problems;
}

/** What only scripts and tests may use: an app that runs for listeners starts no process and calls no provider. */
const BUILD_TIME_IMPORT = /(^|\/)(ollama-select|ollama-probe|ollama-setup|music-generate|dj-generate|music-setup|comfy-process)$|^@station\/core\/test(\/|$)|^(node:)?child_process$/;

/** Non-test files of the apps and the core's components import no build-time module and no test helper. */
/** @param {SourceFile[]} files */
export function checkRuntimeImports(files) {
  /** @type {string[]} */
  const problems = [];
  for (const f of files) {
    const runtime = f.path.startsWith("apps/") || inSource(f.path, "components/");
    if (!runtime || isTestPath(f.path) || /\/(vitest|next)\.config\.m?ts$/.test(f.path) || /\/test-harness\.ts$/.test(f.path)) continue;
    for (const spec of importsOf(f.text)) if (BUILD_TIME_IMPORT.test(spec)) problems.push(`${f.path}: imports "${spec}" (scripts and tests only)`);
  }
  return problems;
}

/** The local ComfyUI install folder holds gigabytes of model files, so it is never committed (Req 11.5). */
/** @param {string} gitignore */
export function checkGitignoreHidesTools(gitignore) {
  return isIgnored(gitignore, ".tools/comfyui/main.py") ? [] : [".gitignore must ignore .tools/ (local ComfyUI installs and model files)."];
}
