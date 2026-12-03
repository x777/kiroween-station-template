// npm run music:setup [--dry-run] [--accept-model-licence] [--gpu=nvidia|amd|m-series|cpu] [--dir=<path>]
// Prepares the generated music tier on this PC: ComfyUI through the official comfy-cli, and the MiniMax-Music3 model
// files (station-template Req 11). Everything goes into the gitignored .tools/ folder, and every comfy command stays on
// this machine. `--dry-run` prints the plan and does nothing else. Text generation is not touched: that is ollama:setup.
//
// buildSetupPlan is pure. A dry run probes only with file checks and node:os; a real run also asks Python for its
// version and nvidia-smi for a GPU, then runs the steps one by one. Finished steps are skipped on the next run.
import { execFile } from "node:child_process";
import { existsSync, lstatSync, statSync } from "node:fs";
import { arch, platform as osPlatform } from "node:os";
import { posix, resolve, win32 } from "node:path";
import { pathToFileURL } from "node:url";
import { LICENCE_POLICY } from "../src/lib/licenses/policy";
import { formatBytes } from "../src/lib/providers/llm/ollama-select";
import { COMFYUI_DEFAULT_URL, MINIMAX_FILES, parseLocalUrl } from "../src/lib/providers/music/comfyui";
import { comfyCommand, comfyRootOf, runInTerminal, setupVenvOf, toolsDirOf, venvExecutables, type CommandSpec } from "./comfy-process";
import { probeHardware } from "./ollama-probe";
import { SCRIPTS_DIR, findWorkspaceRoot, loadWorkspaceEnv, type Env } from "./station-arg";

/** The comfy-cli release whose commands and flags this plan uses. */
export const COMFY_CLI_VERSION = "1.29.0";
/** Registry ids of the custom nodes the model needs: none, because ComfyUI ships its nodes. */
const CUSTOM_NODES: readonly string[] = [];
const MIN_PYTHON = [3, 10] as const;
const MODEL_REPO = "https://huggingface.co/Comfy-Org/MiniMax-Music-3/resolve/main";
const MODEL_LICENCE_URL = LICENCE_POLICY.models["comfyui:minimax-music3"]!.licenceUrl;

/** The files the ComfyUI provider loads, with their folders under models/ and their sizes on Hugging Face. */
export const MODEL_FILES: readonly { file: string; folder: string; bytes: number }[] = [
  { file: MINIMAX_FILES.unet, folder: "diffusion_models", bytes: 4_914_197_682 },
  { file: MINIMAX_FILES.clip, folder: "text_encoders", bytes: 9_196_611_886 },
  { file: MINIMAX_FILES.vae, folder: "vae", bytes: 216_696_128 },
];

const GPU_FLAGS = ["nvidia", "amd", "m-series", "cpu"] as const;
export type GpuFlag = (typeof GPU_FLAGS)[number];

/** What is on this PC. Passive in a dry run (files and node:os only); a real run adds the Python version and the GPU. */
export interface SetupProbe {
  repoRoot: string;
  platform: string;
  /** The version is read only in a real run. */
  python?: { exe: string; version?: string };
  nvidia: boolean;
  appleSilicon: boolean;
  /** ComfyUI's own folder, when it is already in the install folder or in its ComfyUI subfolder. */
  comfyRoot?: string;
  existing: { venv: boolean; comfyCli: boolean; comfyUi: boolean; models: Record<string, boolean> };
}

export interface SetupOptions {
  dryRun: boolean;
  acceptModelLicence: boolean;
  gpu?: GpuFlag;
  dir?: string;
  /** The port of COMFYUI_HOST; ComfyUI itself always runs on this machine. */
  port?: number;
}

export interface SetupStep {
  /** "python", "venv", "comfy-cli", "comfyui", "node:<id>", "model:<file>" or "env". */
  id: string;
  title: string;
  command?: CommandSpec;
  download?: { url: string; dest: string; sizeHint: string };
  /** Set when there is nothing to do. */
  skipReason?: string;
  /** Model files (Req 11.4). */
  needsLicence?: true;
}

export interface SetupPlan {
  /** Absolute install folder. */
  dir: string;
  gpu: { flag: GpuFlag; reason: string };
  /** In run order. */
  steps: SetupStep[];
  /** Where a real run stops, and why: the folder is not ignored by git, Python is missing or old, or the licence is not accepted. */
  stop?: { beforeStepId: string; reason: string };
  /** Printed, never written. */
  envLines: string[];
}

/** Runs one step of a real run. A dry run never calls it. */
export type StepRunner = (step: SetupStep) => Promise<{ exitCode: number }>;

const pathsOf = (platform: string) => (platform === "win32" ? win32 : posix);

/** True when `child` is `parent` or inside it. */
function isInside(parent: string, child: string, platform: string): boolean {
  const { relative, isAbsolute, sep } = pathsOf(platform);
  const rel = relative(parent, child);
  return rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/** The install folder: --dir from the repository root, or .tools/comfyui/ComfyUI. */
const installDirOf = (repoRoot: string, platform: string, dir?: string) =>
  dir ? pathsOf(platform).resolve(repoRoot, dir) : pathsOf(platform).join(toolsDirOf(repoRoot, platform), "comfyui", "ComfyUI");

/** Why this Python cannot be used, or undefined. A dry run does not know the version and lets it pass. */
function pythonProblem(python: SetupProbe["python"], dryRun: boolean): string | undefined {
  const need = `Python ${MIN_PYTHON.join(".")} or newer`;
  if (!python) return `${need} was not found. Install it from https://www.python.org/downloads/ and run this again.`;
  if (python.version === undefined) return dryRun ? undefined : `Could not read the version of ${python.exe}. Install ${need} and run this again.`;
  const [major = 0, minor = 0] = python.version.split(".").map(Number);
  const recent = major > MIN_PYTHON[0] || (major === MIN_PYTHON[0] && minor >= MIN_PYTHON[1]);
  return recent ? undefined : `${python.exe} is Python ${python.version}. Install ${need} and run this again.`;
}

function pickGpu(probe: SetupProbe, options: SetupOptions): SetupPlan["gpu"] {
  if (options.gpu) return { flag: options.gpu, reason: "set with --gpu" };
  if (probe.nvidia) return { flag: "nvidia", reason: options.dryRun ? "nvidia-smi is on PATH" : "nvidia-smi lists a GPU" };
  if (probe.appleSilicon) return { flag: "m-series", reason: "Apple silicon" };
  return { flag: "cpu", reason: "no NVIDIA GPU or Apple silicon found" };
}

/** The ordered steps of the setup on the probed machine. Pure: it starts, downloads and writes nothing. */
export function buildSetupPlan(probe: SetupProbe, options: SetupOptions): SetupPlan {
  const { repoRoot, platform, python, existing } = probe;
  const { join } = pathsOf(platform);
  const requested = installDirOf(repoRoot, platform, options.dir);
  const dir = probe.comfyRoot ?? requested;
  const venv = setupVenvOf(repoRoot, platform);
  const tools = venvExecutables(venv, platform);
  const gpu = pickGpu(probe, options);
  const port = options.port ?? Number(new URL(COMFYUI_DEFAULT_URL).port);
  const comfy = (...args: string[]) => comfyCommand({ comfy: tools.comfy, workspace: dir, port, platform }, args);
  const skipped = (there: boolean | undefined) => (there ? { skipReason: "already there" } : {});

  const pythonNote = !python ? "not found" : `${python.exe} (${python.version ?? "version checked in the real run"})`;
  const steps: SetupStep[] = [
    { id: "python", title: `Python ${MIN_PYTHON.join(".")} or newer: ${pythonNote}` },
    { id: "venv", title: "a Python environment for ComfyUI", command: { exe: python?.exe ?? "python", args: ["-m", "venv", venv], env: {} }, ...skipped(existing.venv) },
    {
      id: "comfy-cli",
      title: `comfy-cli ${COMFY_CLI_VERSION}`,
      command: { exe: tools.python, args: ["-m", "pip", "install", `comfy-cli==${COMFY_CLI_VERSION}`], env: {} },
      ...skipped(existing.comfyCli),
    },
    { id: "comfyui", title: "ComfyUI", command: comfy("install", `--${gpu.flag}`, "--skip-manager"), ...skipped(existing.comfyUi) },
    ...(CUSTOM_NODES.length
      ? CUSTOM_NODES.map((id) => ({ id: `node:${id}`, title: `custom node ${id}`, command: comfy("node", "registry-install", id) }))
      : [{ id: "node:none", title: "custom nodes", skipReason: "none needed, ComfyUI ships the MiniMax-Music3 nodes" }]),
    ...MODEL_FILES.map(({ file, folder, bytes }): SetupStep => {
      const url = `${MODEL_REPO}/${folder}/${file}`;
      return {
        id: `model:${file}`,
        title: `download ${formatBytes(bytes)}`,
        command: comfy("model", "download", "--url", url, "--relative-path", `models/${folder}`),
        download: { url, dest: join(dir, "models", folder, file), sizeHint: formatBytes(bytes) },
        needsLicence: true,
        ...skipped(existing.models[file]),
      };
    }),
    { id: "env", title: "settings to add yourself" },
  ];

  const stop = ((): SetupPlan["stop"] => {
    const toolsDir = toolsDirOf(repoRoot, platform);
    if (isInside(repoRoot, requested, platform) && !isInside(toolsDir, requested, platform)) {
      return { beforeStepId: "python", reason: `${requested} is inside the repository but not in .tools/, so git would not ignore it. Choose another --dir.` };
    }
    if (isInside(requested, venv, platform)) {
      return { beforeStepId: "python", reason: `${requested} also holds the Python environment, and ComfyUI needs a folder of its own. Choose another --dir.` };
    }
    const badPython = pythonProblem(python, options.dryRun);
    if (badPython) return { beforeStepId: "venv", reason: badPython };
    if (options.acceptModelLicence) return undefined;
    return {
      beforeStepId: steps.find((s) => s.needsLicence)!.id,
      reason: `Stops here without --accept-model-licence. Read the model's licence first: ${MODEL_LICENCE_URL}. Still to be checked: whether it allows this download and publishing the tracks (open item 1 of the station-template design).`,
    };
  })();
  return {
    dir,
    gpu,
    steps,
    ...(stop ? { stop } : {}),
    envLines: [
      "In .env.local in the repository root:",
      // Unquoted, a # would start a comment. Double quotes would turn the \n of a Windows path into a new line.
      `  COMFYUI_INSTALL_PATH=${dir.includes("#") ? `'${dir}'` : dir}`,
      "  MUSIC_PROVIDER=comfyui",
      'In apps/<station>/station.config.ts: music.tier: "generated"',
    ],
  };
}

const shown = (text: string) => (/\s/.test(text) ? `"${text}"` : text);

/** The lines of one step, as the plan and a real run print them. */
function stepLines(step: SetupStep, index: number, plan: SetupPlan): string[] {
  const head = `${index + 1}. ${step.id}: ${step.title}${step.skipReason ? ` (skipped: ${step.skipReason})` : ""}`;
  if (step.id === "env") return [head, ...plan.envLines.map((line) => `   ${line}`)];
  return step.command && !step.skipReason ? [head, `   ${[step.command.exe, ...step.command.args].map(shown).join(" ")}`] : [head];
}

function headerLines(plan: SetupPlan): string[] {
  const local = Object.entries(plan.steps.find((s) => s.id === "comfyui")!.command!.env).filter(([name]) => name !== "PATH" && name !== "VIRTUAL_ENV");
  return [
    `Folder: ${plan.dir}`,
    `GPU: ${plan.gpu.flag} (${plan.gpu.reason})`,
    `comfy-cli stays on this machine: ${local.map(([name, value]) => `${name}=${value}`).join(" ")}`,
    "",
  ];
}

// --- Flags ---

const SWITCHES = ["dry-run", "accept-model-licence"] as const;
const VALUES = ["gpu", "dir"] as const;
export type ParsedSetupArgs = { ok: true; options: SetupOptions } | { ok: false; problem: string };

/**
 * Flags from argv, or from npm_config_*, because PowerShell drops the `--` of `npm run x -- --flag` and npm then keeps
 * the flag. A flag it does not know is refused: a misspelt --dry-run must never start an install.
 */
export function parseSetupArgs(argv: readonly string[], env: Env = {}): ParsedSetupArgs {
  const known: readonly string[] = [...SWITCHES, ...VALUES];
  const given = new Map<string, string>();
  for (const name of known) {
    const fromNpm = env[`npm_config_${name.replace(/-/g, "_")}`];
    if (fromNpm !== undefined) given.set(name, fromNpm);
  }
  // npm passes on any flag, also a misspelt --dryrun, and only as a variable: whatever says "dry" is a dry run.
  for (const [name, value] of Object.entries(env)) {
    if (/^npm_config_.*dry/i.test(name) && value !== undefined && value !== "false") given.set("dry-run", "true");
  }
  for (let i = 0; i < argv.length; i++) {
    const [, name = "", value] = /^--([^=]+)(?:=(.*))?$/.exec(argv[i]!) ?? [];
    if (!known.includes(name)) return { ok: false, problem: `${argv[i]} is not a flag of music:setup. Flags: ${known.map((f) => `--${f}`).join(", ")}.` };
    const next = argv[i + 1];
    const takesNext = value === undefined && (VALUES as readonly string[]).includes(name) && next !== undefined && !next.startsWith("--");
    given.set(name, takesNext ? argv[++i]! : (value ?? "true"));
  }
  const text = (name: (typeof VALUES)[number]) => given.get(name)?.trim();
  for (const name of VALUES) {
    const value = text(name);
    if (given.has(name) && (!value || value === "true")) return { ok: false, problem: `--${name} needs a value, written as --${name}=<value>.` };
  }
  const gpu = text("gpu");
  if (gpu !== undefined && !(GPU_FLAGS as readonly string[]).includes(gpu)) return { ok: false, problem: `--gpu must be one of ${GPU_FLAGS.join(", ")}, not ${gpu}.` };
  const dir = text("dir");
  // Any value but "false" asks for a dry run; only a plain flag or "true" accepts the licence.
  const dryRun = given.has("dry-run") && given.get("dry-run") !== "false";
  const options = { dryRun, acceptModelLicence: given.get("accept-model-licence") === "true" };
  return { ok: true, options: { ...options, ...(gpu ? { gpu: gpu as GpuFlag } : {}), ...(dir ? { dir } : {}) } };
}

// --- Probing this PC ---

const envPath = (env: Env) => Object.entries(env).find(([name]) => name.toUpperCase() === "PATH")?.[1] ?? "";

/** True for any entry, also a Windows app alias (the Store's Python), which only lstat can see. */
function isEntry(file: string): boolean {
  try {
    return lstatSync(file, { throwIfNoEntry: false }) !== undefined;
  } catch {
    return false;
  }
}

/** The files called one of `names` in the folders of PATH, in order of name, then folder. */
function onPath(names: readonly string[], env: Env, platform: string): string[] {
  const { delimiter, join } = pathsOf(platform);
  const folders = envPath(env).split(delimiter).filter(Boolean);
  return names.flatMap((name) => folders.map((folder) => join(folder, name))).filter(isEntry);
}

const pythonVersion = (exe: string) =>
  new Promise<string | undefined>((done) => {
    execFile(exe, ["--version"], { timeout: 10_000, windowsHide: true }, (err, stdout) => done(err ? undefined : /Python (\d+(?:\.\d+)+)/.exec(stdout)?.[1]));
  });

const sizeOf = (file: string) => statSync(file, { throwIfNoEntry: false })?.size;

export interface ProbeRequest {
  repoRoot: string;
  options: SetupOptions;
  env: Env;
}

/** Probes this PC. With options.dryRun it only checks files and node:os. */
export async function probeSetup({ repoRoot, options, env }: ProbeRequest): Promise<SetupProbe> {
  const platform = osPlatform();
  const { join } = pathsOf(platform);
  const requested = installDirOf(repoRoot, platform, options.dir);
  const comfyRoot = comfyRootOf(requested, { platform, exists: existsSync });
  const venv = setupVenvOf(repoRoot, platform);
  const pythons = onPath(platform === "win32" ? ["python.exe", "python3.exe", "py.exe"] : ["python3", "python"], env, platform);
  let python: SetupProbe["python"] = pythons[0] === undefined ? undefined : { exe: pythons[0] };
  let nvidia = onPath([platform === "win32" ? "nvidia-smi.exe" : "nvidia-smi"], env, platform).length > 0;
  if (!options.dryRun) {
    // The first usable Python wins; the Windows Store placeholder, for example, has no version.
    for (const exe of pythons) {
      const found = { exe, version: await pythonVersion(exe) };
      if (found.version !== undefined && (python?.version === undefined || !pythonProblem(found, false))) python = found;
      if (!pythonProblem(python, false)) break;
    }
    nvidia = (await probeHardware()).gpus.length > 0;
  }
  return {
    repoRoot,
    platform,
    ...(python ? { python } : {}),
    nvidia,
    appleSilicon: platform === "darwin" && arch() === "arm64",
    ...(comfyRoot ? { comfyRoot } : {}),
    existing: {
      // Python writes pyvenv.cfg before it installs pip, so a venv without pip is a failed one.
      venv: existsSync(join(venv, "pyvenv.cfg")) && existsSync(venvExecutables(venv, platform).pip),
      comfyCli: existsSync(venvExecutables(venv, platform).comfy),
      comfyUi: comfyRoot !== undefined,
      // A file of another size is a broken or unfinished download.
      models: Object.fromEntries(MODEL_FILES.map((m) => [m.file, sizeOf(join(comfyRoot ?? requested, "models", m.folder, m.file)) === m.bytes])),
    },
  };
}

// --- The command ---

export interface MusicSetupOptions {
  argv?: readonly string[];
  /** Environment; defaults to process.env after loading .env.local and .env from the workspace root. */
  env?: Env;
  log?: (line: string) => void;
  /** Test seams. */
  probe?: (request: ProbeRequest) => Promise<SetupProbe>;
  run?: StepRunner;
}

/** Why a finished download cannot be used, or undefined. comfy-cli leaves a partial file of an earlier run as it is. */
export function downloadProblem(step: SetupStep, size: (file: string) => number | undefined): string | undefined {
  const expected = MODEL_FILES.find((m) => step.id === `model:${m.file}`)?.bytes;
  if (!step.download || size(step.download.dest) === expected) return undefined;
  return `${step.download.dest} is missing or incomplete. Delete it and run this again.`;
}

const runStep: StepRunner = async (step) => {
  const exitCode = await runInTerminal(step.command!);
  const problem = exitCode === 0 ? downloadProblem(step, sizeOf) : undefined;
  if (problem) console.error(problem);
  return { exitCode: problem ? 1 : exitCode };
};

/** Returns the process exit code: 0 after a dry run or a finished setup, 1 when the setup stopped or a step failed. */
export async function setup(options: MusicSetupOptions = {}): Promise<number> {
  const log = options.log ?? ((line: string) => console.log(line));
  const env = options.env ?? loadWorkspaceEnv();
  const args = parseSetupArgs(options.argv ?? process.argv.slice(2), env);
  if (!args.ok) {
    log(`music:setup: ${args.problem} Nothing was changed.`);
    return 1;
  }
  const address = parseLocalUrl(env.COMFYUI_HOST);
  const setupOptions: SetupOptions = { ...args.options, port: Number(new URL(address.ok ? address.url : COMFYUI_DEFAULT_URL).port) };
  const { dryRun } = setupOptions;
  const probe = await (options.probe ?? probeSetup)({ repoRoot: findWorkspaceRoot(SCRIPTS_DIR), options: setupOptions, env });
  const plan = buildSetupPlan(probe, setupOptions);

  log(dryRun ? "music:setup, dry run. Nothing is installed, downloaded or written." : "music:setup");
  if (!address.ok) log(`Warning: ${address.reason}; using ${COMFYUI_DEFAULT_URL}.`);
  for (const line of headerLines(plan)) log(line);
  for (const [i, step] of plan.steps.entries()) {
    if (plan.stop?.beforeStepId === step.id) {
      log(`   ${plan.stop.reason}`);
      if (!dryRun) return 1;
    }
    for (const line of stepLines(step, i, plan)) log(line);
    if (dryRun || !step.command || step.skipReason) continue;
    const { exitCode } = await (options.run ?? runStep)(step);
    if (exitCode !== 0) {
      log(`music:setup stopped: step ${step.id} failed with exit code ${exitCode}. Fix what it reports and run this again; finished steps are skipped.`);
      // comfy-cli clones ComfyUI before it installs what ComfyUI needs, so a failed install looks finished.
      if (step.id === "comfyui") log(`First delete ${plan.dir}, or the next run takes it for a finished ComfyUI.`);
      return 1;
    }
  }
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
  setup().then(
    (code) => {
      process.exitCode = code;
    },
    (err: unknown) => {
      console.error(`music:setup failed: ${(err as Error)?.message ?? String(err)}`);
      process.exitCode = 1;
    },
  );
}
