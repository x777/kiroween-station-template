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

/** @param {string} p */
const isPureDjFile = (p) => (p.startsWith("src/lib/dj/") || p.startsWith("src/lib/music/") || /^src\/lib\/providers\/(llm|tts|music)\/types\.ts$/.test(p)) && /\.(ts|tsx|mts|js|mjs)$/.test(p);

/** src/lib/dj, src/lib/music and provider interface files import no React, Next.js, fs or child_process and use no browser globals. */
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

/** app/ and src/components/ never import LLM or TTS providers. */
/** @param {SourceFile[]} files */
export function checkUiProviderImports(files) {
  /** @type {string[]} */
  const problems = [];
  for (const f of files) {
    if (!(f.path.startsWith("app/") || f.path.startsWith("src/components/"))) continue;
    for (const spec of importsOf(f.text)) {
      if (/(^@\/lib\/providers)|(\/lib\/providers(\/|$))/.test(spec)) problems.push(`${f.path}: imports "${spec}" (no LLM/TTS provider while serving listeners)`);
    }
  }
  return problems;
}

export const PROVIDER_FACTORY_FILES = ["src/lib/providers/llm/factory.ts", "src/lib/providers/tts/factory.ts", "src/lib/providers/music/factory.ts"];
const CONSTRUCT_RE = /\bnew\s+(Mock|Cloudflare|Groq|Gemini|Ollama|Piper|ComfyUi)(Llm|Tts|Music)Provider\s*\(/;

/** @param {string} p */
const isTestPath = (p) => /\.test\.(ts|tsx|mts|js|mjs)$/.test(p) || /\/testing\//.test(p) || p.startsWith("src/test/");

/** Concrete providers are constructed only in the two factory files (tests excepted). */
/** @param {SourceFile[]} files */
export function checkProviderConstruction(files) {
  /** @type {string[]} */
  const problems = [];
  for (const f of files) {
    if (PROVIDER_FACTORY_FILES.includes(f.path) || isTestPath(f.path)) continue;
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

/**
 * Every env variable read in src/lib/providers and scripts is listed in .env.example, and no
 * NEXT_PUBLIC_ name appears in provider code.
 * @param {SourceFile[]} files
 * @param {string} envExample
 */
export function checkEnvVars(files, envExample) {
  const listed = envExampleNames(envExample);
  /** @type {string[]} */
  const problems = [];
  for (const f of files) {
    const inProviders = f.path.startsWith("src/lib/providers/");
    if (!(inProviders || f.path.startsWith("scripts/")) || isTestPath(f.path)) continue;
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
  /(^@\/lib\/providers)|(\/lib\/providers(\/|$))/,
];
const PROVIDER_IMPORT = /(^@\/lib\/providers)|(\/lib\/providers(\/|$))/;

/** @param {string} p */
const isRequestLib = (p) => p.startsWith("src/lib/requests/") && /\.(ts|tsx|mts|js|mjs)$/.test(p);
/** @param {string} p */
const isRequestApi = (p) => p.startsWith("app/api/requests/") && /\.(ts|tsx|mts|js|mjs)$/.test(p);

/** src/lib/requests imports no React, Next.js, crypto, fs or provider module and uses no browser globals. */
/** @param {SourceFile[]} files */
export function checkRequestPurity(files) {
  /** @type {string[]} */
  const problems = [];
  for (const f of files) {
    if (!isRequestLib(f.path)) continue;
    for (const spec of importsOf(f.text)) {
      if (REQUEST_FORBIDDEN.some((re) => re.test(spec))) problems.push(`${f.path}: imports "${spec}" (src/lib/requests must stay pure; inject ports instead)`);
    }
    const m = BROWSER_GLOBALS.exec(stripComments(f.text));
    if (m) problems.push(`${f.path}: uses browser global "${m[1]}"`);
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

const RADIO_FORBIDDEN = [...PURE_FORBIDDEN, PROVIDER_IMPORT];
const RADIO_GLOBALS =
  /\b(window|document|navigator|localStorage|sessionStorage|speechSynthesis|crypto)\s*\.|\bfetch\s*\(|\bnew\s+(Audio|AudioContext|SpeechSynthesisUtterance)\s*\(/;

/** @param {string} p */
const isRadioModel = (p) => p.startsWith("src/lib/radio/") && /\.(ts|tsx|mts|js|mjs)$/.test(p);

/**
 * The Radio_Model (src/lib/radio) imports no React, Next.js, fs, child_process or provider module and
 * uses no browser globals (window, document, localStorage, fetch, crypto, Audio, ...). Tests run in Node and are skipped.
 * @param {SourceFile[]} files
 */
export function checkRadioPurity(files) {
  /** @type {string[]} */
  const problems = [];
  for (const f of files) {
    if (!isRadioModel(f.path) || isTestPath(f.path)) continue;
    for (const spec of importsOf(f.text)) {
      if (RADIO_FORBIDDEN.some((re) => re.test(spec))) problems.push(`${f.path}: imports "${spec}" (src/lib/radio must stay pure; inject ports instead)`);
    }
    const m = RADIO_GLOBALS.exec(stripComments(f.text));
    if (m) problems.push(`${f.path}: uses browser global "${(m[1] ?? m[2] ?? m[0]).trim()}"`);
  }
  return problems;
}

export const REQUEST_ENV_VARS = ["REQUESTS_HASH_SALT", "REQUEST_STORE"];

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
    if (!(isRequestLib(f.path) || isRequestApi(f.path)) || isTestPath(f.path)) continue;
    if (/NEXT_PUBLIC_/.test(stripComments(f.text))) problems.push(`${f.path}: request-line code must not use NEXT_PUBLIC_ variables`);
  }
  return problems;
}
