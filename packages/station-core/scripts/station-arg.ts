// The station folder and the generation env for the core's scripts (station-template Req 1.6, 13.5).
//
// A script that reads or writes one station's content (dj-generate, music-generate) takes that station's folder from
// `--station <dir>`, `--station=<dir>` or `npm_config_station`, and defaults to the working directory; the result is
// the `root` option of its main(). Generation keys live once per workspace, so `.env.local` and `.env` load from the
// workspace root (the folder whose package.json declares `workspaces`), never from a station folder or from the
// folder above this scripts/ directory, which is the core package.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export type Env = Readonly<Record<string, string | undefined>>;

const FLAG = "--station";

/** A folder from argv; a missing or empty value, or the next flag, names none. */
const argvFolder = (value: string | undefined) => (value !== undefined && value.trim() !== "" && !value.startsWith("--") ? value : undefined);
/** A folder from npm_config_station; npm sets a bare `--station` to "true", which names none. */
const npmFolder = (value: string | undefined) => (value !== undefined && value.trim() !== "" && value !== "true" ? value : undefined);

/**
 * The station folder as an absolute path. `--station=<dir>` or `--station <dir>` in argv wins; then
 * `npm_config_station`, because PowerShell drops the `--` of `npm run x -- --station dir` and npm then keeps the flag
 * as its own config value; then the working directory. A relative folder resolves against `cwd`.
 */
export function stationDir(argv: readonly string[], env: Env = {}, cwd: string = process.cwd()): string {
  const eq = argv.find((a) => a.startsWith(`${FLAG}=`));
  const i = argv.indexOf(FLAG);
  const dir = argvFolder(eq?.slice(FLAG.length + 1)) ?? (i >= 0 ? argvFolder(argv[i + 1]) : undefined) ?? npmFolder(env.npm_config_station);
  return resolve(cwd, dir ?? ".");
}

/** The text of a file, or undefined when it does not exist. */
export type ReadText = (file: string) => string | undefined;

const readIfExists: ReadText = (file) => (existsSync(file) ? readFileSync(file, "utf8") : undefined);

/** True for a package.json whose `workspaces` field is set (npm's array form, or an object with `packages`). */
function declaresWorkspaces(packageJson: string): boolean {
  try {
    const { workspaces } = JSON.parse(packageJson.replace(/^\uFEFF/, "")) as { workspaces?: unknown };
    return Array.isArray(workspaces) || (typeof workspaces === "object" && workspaces !== null);
  } catch {
    return false;
  }
}

/**
 * The workspace root: the nearest folder at or above `from` whose package.json declares `workspaces`. A member's
 * own package.json (such as packages/station-core/package.json) has no `workspaces`, so the walk passes it.
 */
export function findWorkspaceRoot(from: string, read: ReadText = readIfExists): string {
  for (let dir = resolve(from); ; dir = dirname(dir)) {
    const text = read(join(dir, "package.json"));
    if (text !== undefined && declaresWorkspaces(text)) return dir;
    if (dirname(dir) === dir) throw new Error(`No package.json that declares "workspaces" at or above ${from}.`);
  }
}

/** The env files the scripts load, in order: `.env.local`, then `.env`, both in the workspace root. */
export const envFilesOf = (workspaceRoot: string): string[] => [".env.local", ".env"].map((name) => join(workspaceRoot, name));

/** This scripts folder: where the walk up to the workspace root starts by default. */
export const SCRIPTS_DIR = dirname(fileURLToPath(import.meta.url));

export interface EnvPorts {
  /** Where the walk up to the workspace root starts; defaults to this scripts folder. */
  from?: string;
  read?: ReadText;
  exists?: (file: string) => boolean;
  /** Loads one env file into process.env; defaults to process.loadEnvFile, which never overrides a set variable. */
  loadEnvFile?: (file: string) => void;
}

/**
 * Loads the workspace root's `.env.local`, then its `.env`, into process.env and returns process.env. Loading never
 * overrides a variable that is already set, so the shell wins over `.env.local` and `.env.local` over `.env`.
 */
export function loadWorkspaceEnv(ports: EnvPorts = {}): Env {
  const exists = ports.exists ?? existsSync;
  const load = ports.loadEnvFile ?? ((file: string) => process.loadEnvFile(file));
  for (const file of envFilesOf(findWorkspaceRoot(ports.from ?? SCRIPTS_DIR, ports.read))) {
    if (exists(file)) load(file);
  }
  return process.env;
}
