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

/** Licenses accepted per asset kind. Music is CC0 only. */
export const ALLOWED_LICENSES = {
  music: ["CC0-1.0"],
  dj: ["CC0-1.0", "generated"],
  ident: ["CC0-1.0", "generated"],
  sfx: ["CC0-1.0", "generated"],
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
// Where the guarded code lives. The station-template migration moves src/lib/** and src/components/** from
// the root app into the core package (tasks 2 to 6) and the generation scripts into the core's scripts/
// folder (task 5), so every path predicate below accepts both homes and a move needs no guard edit.

/** Folders that hold lib/ and components/: the root app's src/ and the core package's src/. */
export const SOURCE_ROOTS = ["src/", "packages/station-core/src/"];
/** Folders that hold scripts: the repo scripts and the core package's generation scripts. */
export const SCRIPT_ROOTS = ["scripts/", "packages/station-core/scripts/"];

/** The licence manifest that the license guard checks the media files against. */
export const LICENSE_MANIFEST = "content/licenses.json";

/** @param {string} prefix */
const folderOf = (prefix) => prefix.replace(/\/$/, "");

/**
 * The repo-relative folders that each guard mode of run-guards.mjs reads. scripts/hooks/guard-reach.test.ts
 * proves that every guard reads files from each folder it covers, wherever that folder lives.
 */
export const GUARD_SCAN_FOLDERS = Object.freeze({
  license: ["public/audio"],
  dj: [...SOURCE_ROOTS, "app/", ...SCRIPT_ROOTS].map(folderOf),
  requests: [...SOURCE_ROOTS, "app/"].map(folderOf),
  radio: SOURCE_ROOTS.map(folderOf),
});

/** Source files that the dj, requests and radio guards read from their scan folders. */
/** @param {string} p repo-relative posix path */
export const isScannedSource = (p) => /\.(ts|tsx|mts|js|mjs)$/.test(p) && !p.includes("node_modules/");

/**
 * The path below its source root ("lib/dj/a.ts" for "packages/station-core/src/lib/dj/a.ts"), or undefined
 * for a path outside every source root.
 * @param {string} p repo-relative posix path
 */
export function sourcePath(p) {
  const root = SOURCE_ROOTS.find((r) => p.startsWith(r));
  return root === undefined ? undefined : p.slice(root.length);
}

/** @param {string} p @param {string} folder a folder below a source root, such as "lib/dj/" */
const inSource = (p, folder) => sourcePath(p)?.startsWith(folder) ?? false;
/** @param {string} p */
const inScripts = (p) => SCRIPT_ROOTS.some((r) => p.startsWith(r));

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
 *   title?: string,
 * }} ManifestEntry
 */

/**
 * Check media files against the license manifest.
 * @param {string[]} mediaFiles repo-relative paths
 * @param {{ assets: ManifestEntry[] }} manifest
 * @returns {string[]} problems (empty when everything is licensed)
 */
export function checkLicenses(mediaFiles, manifest) {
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

    const allowedForKind = ALLOWED_LICENSES[/** @type {keyof typeof ALLOWED_LICENSES} */ (entry.kind)];
    if (!allowedForKind) {
      problems.push(`${key}: unknown kind "${entry.kind}" (use music | dj | ident | sfx)`);
    } else if (entry.allowed === true && !allowedForKind.includes(entry.license)) {
      problems.push(
        `${key}: license "${entry.license}" is not allowed for kind "${entry.kind}" (allowed: ${allowedForKind.join(", ")})`,
      );
    }
    if (entry.allowed === true && entry.license === "generated" && !entry.generator) {
      problems.push(`${key}: generated asset must name its \`generator\``);
    }
    if (entry.allowed === true && entry.license === "CC0-1.0" && !entry.sourceUrl) {
      problems.push(`${key}: CC0 asset must have a \`sourceUrl\``);
    }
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
const isUiFile = (p) => p.startsWith("app/") || inSource(p, "components/");

/** app/ and components/ never import LLM or TTS providers. */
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
const CONSTRUCT_RE = /\bnew\s+(Mock|Cloudflare|Groq|Gemini|Ollama|Piper|ComfyUi)(Llm|Tts|Music)Provider\s*\(/;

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
const isRequestApi = (p) => p.startsWith("app/api/requests/") && SOURCE_EXT.test(p);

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
const isRadioModel = (p) => inSource(p, "lib/radio/") && SOURCE_EXT.test(p);
/** @param {string} p */
const readsRadioPurity = (p) => isRadioModel(p) && !isTestPath(p);

/**
 * The Radio_Model (lib/radio) imports no React, Next.js, fs, child_process or provider module and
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
