// station-template task 5.5 (Req 1.6): the core's generation scripts take the station folder from --station <dir>,
// --station=<dir> or npm_config_station and default to the working directory, and they load .env.local and .env from
// the workspace root, never from a station folder or from the core package above scripts/.
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MockLlmProvider } from "../src/lib/providers/llm/mock";
import { MockMusicProvider } from "../src/lib/providers/music/mock";
import { NUM_RUNS } from "../src/lib/scheduler/testing/helpers";
import { ROOT } from "../src/test/dj-content";
import { legacyStationConfig } from "../src/test/legacy-station";
import { main as djGenerate } from "./dj-generate";
import { stationDir as placeholderStationDir } from "./generate-placeholder-audio.mjs";
import { main as musicGenerate } from "./music-generate";
import { envFilesOf, findWorkspaceRoot, loadWorkspaceEnv, stationDir } from "./station-arg";

const CWD = resolve("/work/station-template");
/** The repository root, three folders above this scripts/ folder (packages/station-core/scripts). */
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

describe("stationDir", () => {
  it("reads --station <dir> and --station=<dir>, relative to the working directory", () => {
    expect(stationDir(["--station", "apps/godwoken-air"], {}, CWD)).toBe(join(CWD, "apps", "godwoken-air"));
    expect(stationDir(["--station=apps/godwoken-air"], {}, CWD)).toBe(join(CWD, "apps", "godwoken-air"));
    expect(stationDir(["--seed", "x", "--station", "."], {}, CWD)).toBe(CWD);
    const absolute = resolve("/elsewhere/station");
    expect(stationDir(["--station", absolute], {}, CWD)).toBe(absolute);
  });

  it("reads npm_config_station when PowerShell dropped the -- separator; argv wins over it", () => {
    expect(stationDir([], { npm_config_station: "apps/kiro-community-radio" }, CWD)).toBe(join(CWD, "apps", "kiro-community-radio"));
    expect(stationDir(["--station", "apps/a"], { npm_config_station: "apps/b" }, CWD)).toBe(join(CWD, "apps", "a"));
    expect(stationDir(["--station=apps/a"], { npm_config_station: "apps/b" }, CWD)).toBe(join(CWD, "apps", "a"));
  });

  it("defaults to the working directory", () => {
    expect(stationDir([], {}, CWD)).toBe(CWD);
    expect(stationDir([])).toBe(process.cwd());
    // A flag without a folder names none: a bare --station, an empty --station=, the next flag, or npm's "true".
    expect(stationDir(["--station"], {}, CWD)).toBe(CWD);
    expect(stationDir(["--station="], {}, CWD)).toBe(CWD);
    expect(stationDir(["--station", "--seed", "x"], {}, CWD)).toBe(CWD);
    expect(stationDir([], { npm_config_station: "true" }, CWD)).toBe(CWD);
    expect(stationDir([], { npm_config_station: " " }, CWD)).toBe(CWD);
  });

  it("agrees with the copy in generate-placeholder-audio.mjs on any command line", () => {
    const token = fc.oneof(
      fc.constantFrom("--station", "--station=", "--seed", "x", ".", "..", "apps/a", "--", "true", " "),
      fc.string({ maxLength: 8 }),
      fc.string({ maxLength: 8 }).map((s) => `--station=${s}`),
    );
    const npm = fc.option(fc.oneof(fc.constantFrom("true", "", " ", "apps/b"), fc.string({ maxLength: 8 })), { nil: undefined });
    fc.assert(
      fc.property(fc.array(token, { maxLength: 6 }), npm, (argv, value) => {
        const env = value === undefined ? {} : { npm_config_station: value };
        expect(placeholderStationDir(argv, env, CWD)).toBe(stationDir(argv, env, CWD));
      }),
      { numRuns: NUM_RUNS },
    );
  });
});

describe("env files come from the workspace root", () => {
  let tmp: string;
  const write = (rel: string, text: string) => {
    mkdirSync(dirname(join(tmp, rel)), { recursive: true });
    writeFileSync(join(tmp, rel), text);
  };
  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "station-arg-"));
    write("package.json", JSON.stringify({ name: "station-template", workspaces: ["packages/*", "apps/*"] }));
    write("packages/station-core/package.json", JSON.stringify({ name: "@station/core" }));
    // Decoys: the old home of the env files (the folder above scripts/, now the core package) and a station folder.
    write("packages/station-core/.env.local", "LLM_PROVIDER=groq\n");
    write("apps/godwoken-air/.env.local", "LLM_PROVIDER=gemini\n");
  });
  afterEach(() => rmSync(tmp, { recursive: true, force: true }));

  const scriptsDir = () => join(tmp, "packages", "station-core", "scripts");

  it("loads .env.local, then .env, from the workspace root and nothing else", () => {
    write(".env.local", "LLM_PROVIDER=ollama\n");
    write(".env", "LLM_PROVIDER=mock\n");
    const loaded: string[] = [];
    const env = loadWorkspaceEnv({ from: scriptsDir(), loadEnvFile: (file) => loaded.push(file) });
    expect(loaded).toEqual([join(tmp, ".env.local"), join(tmp, ".env")]);
    expect(env).toBe(process.env);
  });

  it("skips an env file that does not exist", () => {
    write(".env", "LLM_PROVIDER=mock\n");
    const loaded: string[] = [];
    loadWorkspaceEnv({ from: scriptsDir(), loadEnvFile: (file) => loaded.push(file) });
    expect(loaded).toEqual([join(tmp, ".env")]);
  });

  it("puts the values into process.env without overriding one that is set, .env.local before .env", () => {
    write(".env.local", "STATION_ARG_TEST_LOCAL=local\nSTATION_ARG_TEST_BOTH=local\n");
    write(".env", "STATION_ARG_TEST_BOTH=env\nSTATION_ARG_TEST_ENV=env\nSTATION_ARG_TEST_SHELL=env\n");
    process.env.STATION_ARG_TEST_SHELL = "shell";
    try {
      loadWorkspaceEnv({ from: join(tmp, "apps", "godwoken-air") });
      expect(process.env.STATION_ARG_TEST_LOCAL).toBe("local");
      expect(process.env.STATION_ARG_TEST_BOTH).toBe("local");
      expect(process.env.STATION_ARG_TEST_ENV).toBe("env");
      expect(process.env.STATION_ARG_TEST_SHELL).toBe("shell");
    } finally {
      for (const name of ["LOCAL", "BOTH", "ENV", "SHELL"]) delete process.env[`STATION_ARG_TEST_${name}`];
    }
  });

  it("starts from this scripts folder by default, which finds the repository root", () => {
    expect(findWorkspaceRoot(dirname(fileURLToPath(import.meta.url)))).toBe(REPO_ROOT);
    const loaded: string[] = [];
    loadWorkspaceEnv({ exists: () => true, loadEnvFile: (file) => loaded.push(file) });
    expect(loaded).toEqual(envFilesOf(REPO_ROOT));
    expect(envFilesOf(REPO_ROOT)).toEqual([join(REPO_ROOT, ".env.local"), join(REPO_ROOT, ".env")]);
  });
});

describe("--station maps onto main({ root }) of the generation scripts", () => {
  let station: string;
  beforeEach(() => {
    station = mkdtempSync(join(tmpdir(), "station-arg-main-"));
    cpSync(join(ROOT, "content"), join(station, "content"), { recursive: true });
    cpSync(join(ROOT, "public", "audio"), join(station, "public", "audio"), { recursive: true });
    rmSync(join(station, "content", "dj-segments", "generation-report.json"), { force: true });
  });
  afterEach(() => rmSync(station, { recursive: true, force: true }));

  it("dj-generate reads and writes the --station <dir> folder", async () => {
    expect(await djGenerate({ argv: ["--station", station, "--seed", "station-arg"], env: {}, log: () => {}, config: legacyStationConfig() })).toBe(0);
    expect(existsSync(join(station, "content", "dj-segments", "generation-report.json"))).toBe(true);
  });

  it("music-generate reads and writes the --station=<dir> folder", async () => {
    const argv = [`--station=${station}`, "--evening", "1", "--late-night", "0", "--briefs-only"];
    expect(await musicGenerate({ argv, env: {}, log: () => {}, llm: new MockLlmProvider(), music: new MockMusicProvider(), config: legacyStationConfig() })).toBe(0);
    expect(existsSync(join(station, ".cache", "music", "briefs.json"))).toBe(true);
  });
});
