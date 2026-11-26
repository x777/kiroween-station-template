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
