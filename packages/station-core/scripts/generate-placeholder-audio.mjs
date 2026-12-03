#!/usr/bin/env node
// Generates the placeholder audio a station uses until real CC0 tracks are added.
// Output: soft sine-tone WAV files (8 kHz, 8-bit, mono) under the station's public/audio/.
// The tone list is station content: <station>/content/music/placeholders.json, with one
// { file, seconds, notes, pulseHz, level } row per file. Deterministic: same list, same bytes.
// Every file needs a `placeholder: true` row in <station>/content/licenses.json. The tones are
// original works of this project, dedicated CC0.
//
// Usage: node packages/station-core/scripts/generate-placeholder-audio.mjs --station <dir>
// The station folder comes from --station <dir>, --station=<dir> or npm_config_station and defaults to the
// working directory, as in station-arg.ts. This plain .mjs runs without tsx, so it keeps its own copy of
// that small parser.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const RATE = 8000;
/** The tone list, relative to the station folder. */
export const PLACEHOLDERS_FILE = "content/music/placeholders.json";
/** The longest tone a row may ask for; 600 s is about 4.8 MB at 8 kHz, 8-bit. */
export const MAX_SECONDS = 600;

/** @typedef {{ file: string, seconds: number, notes: number[], pulseHz: number, level: number }} Spec */
/** @typedef {Record<string, string | undefined>} Env */

/** @param {string | undefined} value a folder from argv; a missing or empty value, or the next flag, names none */
const argvFolder = (value) => (value !== undefined && value.trim() !== "" && !value.startsWith("--") ? value : undefined);
/** @param {string | undefined} value a folder from npm_config_station; npm sets a bare `--station` to "true" */
const npmFolder = (value) => (value !== undefined && value.trim() !== "" && value !== "true" ? value : undefined);

/**
 * The station folder as an absolute path: `--station=<dir>` or `--station <dir>` in argv, else `npm_config_station`
 * (PowerShell drops the `--` of `npm run x -- --station dir`), else the working directory.
 * @param {string[]} argv
 * @param {Env} [env]
 * @param {string} [cwd]
 * @returns {string}
 */
export function stationDir(argv, env = {}, cwd = process.cwd()) {
  const eq = argv.find((a) => a.startsWith("--station="));
  const i = argv.indexOf("--station");
  const dir = argvFolder(eq?.slice("--station=".length)) ?? (i >= 0 ? argvFolder(argv[i + 1]) : undefined) ?? npmFolder(env.npm_config_station);
  return resolve(cwd, dir ?? ".");
}

/** A .wav path under public/audio/, written with "/"; a ".." segment is rejected separately. */
const WAV_UNDER_AUDIO = /^public\/audio\/[A-Za-z0-9._/-]+\.wav$/;
/** @param {unknown} x @returns {x is Record<string, unknown>} */
const isObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/**
 * Validates a parsed placeholders.json. Each problem starts with its field path, such as `placeholders[2].seconds`.
 * @param {unknown} json
 * @returns {{ ok: true, specs: Spec[] } | { ok: false, errors: string[] }}
 */
export function parsePlaceholders(json) {
  const rows = isObj(json) ? json.placeholders : undefined;
  if (!Array.isArray(rows)) return { ok: false, errors: ['the file must be an object with a "placeholders" list.'] };
  /** @type {string[]} */
  const errors = [];
  /** @type {Spec[]} */
  const specs = [];
  const files = new Set();
  rows.forEach((row, i) => {
    const at = `placeholders[${i}]`;
    if (!isObj(row)) {
      errors.push(`${at}: must be an object with file, seconds, notes, pulseHz and level.`);
      return;
    }
    const { file, seconds, notes, pulseHz, level } = row;
    const before = errors.length;
    if (typeof file !== "string" || !WAV_UNDER_AUDIO.test(file) || file.split("/").includes("..")) {
      errors.push(`${at}.file: ${JSON.stringify(file)} must be a .wav path under public/audio/, written with "/" and without "..".`);
    } else if (files.has(file)) {
      errors.push(`${at}.file: "${file}" is listed twice.`);
    } else {
      files.add(file);
    }
    if (typeof seconds !== "number" || !Number.isInteger(seconds) || seconds < 1 || seconds > MAX_SECONDS) {
      errors.push(`${at}.seconds: ${JSON.stringify(seconds)} must be a whole number from 1 to ${MAX_SECONDS}.`);
    }
    if (!Array.isArray(notes) || notes.length === 0 || !notes.every((n) => typeof n === "number" && n > 0 && n < RATE / 2)) {
      errors.push(`${at}.notes: must be a non-empty list of frequencies in Hz, each above 0 and below ${RATE / 2}.`);
    }
    if (typeof pulseHz !== "number" || !Number.isFinite(pulseHz) || pulseHz < 0) {
      errors.push(`${at}.pulseHz: ${JSON.stringify(pulseHz)} must be a number of Hz, 0 or more.`);
    }
    if (typeof level !== "number" || !(level > 0 && level <= 1)) {
      errors.push(`${at}.level: ${JSON.stringify(level)} must be a number above 0 and at most 1.`);
    }
    if (errors.length === before) {
      specs.push({ file: /** @type {string} */ (file), seconds: /** @type {number} */ (seconds), notes: /** @type {number[]} */ (notes), pulseHz: /** @type {number} */ (pulseHz), level: /** @type {number} */ (level) });
    }
  });
  return errors.length ? { ok: false, errors } : { ok: true, specs };
}

/**
 * @param {Spec} spec
 * @returns {Buffer}
 */
export function render(spec) {
  const n = spec.seconds * RATE;
  const data = Buffer.alloc(n);
  const fade = Math.min(RATE, n / 4); // 1 s fade in/out
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    let s = 0;
    for (const f of spec.notes) s += Math.sin(2 * Math.PI * f * t);
    s /= spec.notes.length;
    const pulse = 0.75 + 0.25 * Math.sin(2 * Math.PI * spec.pulseHz * t);
    const env = Math.min(1, i / fade, (n - 1 - i) / fade);
    data[i] = Math.round(128 + 127 * spec.level * s * pulse * env);
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + n, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE, 28); // byte rate
  header.writeUInt16LE(1, 32); // block align
  header.writeUInt16LE(8, 34); // bits per sample
  header.write("data", 36);
  header.writeUInt32LE(n, 40);
  return Buffer.concat([header, data]);
}

/**
 * Writes every tone of the station's list into the station folder. Nothing is written when the list has a problem.
 * @param {{ argv?: string[], env?: Env, cwd?: string, log?: (line: string) => void, error?: (line: string) => void }} [options]
 * @returns {number} the exit code
 */
export function main(options = {}) {
  const station = stationDir(options.argv ?? process.argv.slice(2), options.env ?? process.env, options.cwd ?? process.cwd());
  const log = options.log ?? ((line) => console.log(line));
  const error = options.error ?? ((line) => console.error(line));
  const listPath = join(station, PLACEHOLDERS_FILE);
  if (!existsSync(listPath)) {
    error(`generate-placeholder-audio: ${listPath} not found. Pass --station <dir> with a station folder that has ${PLACEHOLDERS_FILE}.`);
    return 1;
  }
  /** @type {unknown} */
  let json;
  try {
    json = JSON.parse(readFileSync(listPath, "utf8").replace(/^\uFEFF/, ""));
  } catch (err) {
    error(`generate-placeholder-audio: ${listPath} is not valid JSON: ${/** @type {Error} */ (err).message}`);
    return 1;
  }
  const parsed = parsePlaceholders(json);
  if (!parsed.ok) {
    error(`generate-placeholder-audio stopped. Nothing was written. Fix ${listPath}:`);
    for (const e of parsed.errors) error(`  - ${e}`);
    return 1;
  }
  for (const spec of parsed.specs) {
    const out = join(station, spec.file);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, render(spec));
    log(`${spec.file}  ${spec.seconds * 1000} ms`);
  }
  return 0;
}

const self = fileURLToPath(import.meta.url);
/** @param {string} p */
const samePath = (p) => (process.platform === "win32" ? resolve(p).toLowerCase() === self.toLowerCase() : resolve(p) === self);
if (process.argv[1] && samePath(process.argv[1])) process.exitCode = main();
