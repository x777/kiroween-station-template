// The ComfyUI on this machine for generate:music (station-template Req 10.4, 10.9 to 10.11): use one that runs, start
// and stop one when the station names an install, and otherwise render on the mock. All process control is behind
// ComfyProcessPort, and only a process this script started is ever stopped. Scripts only: no app or core module may
// import this file.
import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync } from "node:fs";
import { dirname, posix, resolve, win32 } from "node:path";
import type { MusicTierPlan } from "../src/lib/music/tier";

/** How often, and for how long, a ComfyUI that was just started is asked whether it answers. */
const READY_POLL_MS = 2_000;
const READY_TIMEOUT_MS = 180_000;
const PROBE_TIMEOUT_MS = 2_000;
/** The first probe waits longer: a ComfyUI that is busy must not be taken for one that is off. Nothing listening answers at once. */
const FIRST_PROBE_TIMEOUT_MS = 15_000;

export type ComfyLifecycle = "use-running" | "start-and-stop" | "mock-with-hint" | "none";

export type ComfyInstall =
  | { kind: "comfy-cli"; workspace: string; comfy: string } // a comfy executable in the venv
  | { kind: "main-py"; root: string; python: string }; // the portable build or a git install

export type StartedComfy = { kind: "comfy-cli"; workspace: string; comfy: string; port: number } | { kind: "child"; pid: number };

export interface ComfyProcessPort {
  /** True when GET <url>/system_stats answers. */
  probe(url: string, timeoutMs: number): Promise<boolean>;
  detect(installPath: string): Promise<ComfyInstall | undefined>;
  start(install: ComfyInstall, port: number, logFile: string): Promise<StartedComfy>;
  /** Only ever called with a handle that start returned. */
  stop(started: StartedComfy): Promise<void>;
}

/** What to do about ComfyUI before a render. Pure. */
export function planComfyLifecycle(input: { generation: MusicTierPlan["generation"]; reachable: boolean; installPath?: string }): ComfyLifecycle {
  if (input.generation !== "comfyui") return "none";
  if (input.reachable) return "use-running";
  return input.installPath?.trim() ? "start-and-stop" : "mock-with-hint";
}

// --- comfy-cli commands, shared with music-setup ---

const pathsOf = (platform: string) => (platform === "win32" ? win32 : posix);

/** The executables of a virtual environment. */
export function venvExecutables(venv: string, platform: string): Record<"python" | "pip" | "comfy", string> {
  const { join } = pathsOf(platform);
  const exe = (name: string) => (platform === "win32" ? join(venv, "Scripts", `${name}.exe`) : join(venv, "bin", name));
  return { python: exe("python"), pip: exe("pip"), comfy: exe("comfy") };
}

export interface CommandSpec {
  exe: string;
  args: string[];
  /** Variables to set; PATH holds only the folder to put in front (see stepEnv). */
  env: Record<string, string>;
}

/** A comfy-cli command that names its workspace, never prompts and is routed to this machine (Req 11.2). */
export function comfyCommand(at: { comfy: string; workspace: string; port: number; platform: string }, args: readonly string[]): CommandSpec {
  const path = pathsOf(at.platform);
  const bin = path.dirname(at.comfy);
  return {
    exe: at.comfy,
    args: ["--skip-prompt", "--workspace", at.workspace, "--where", "local", ...args],
    env: {
      COMFY_WHERE: "local",
      DO_NOT_TRACK: "1",
      COMFY_NO_TELEMETRY: "1",
      COMFY_LOCAL_URL: `http://127.0.0.1:${at.port}`,
      VIRTUAL_ENV: path.dirname(bin),
      PATH: bin,
    },
  };
}

/** The environment of a command: `extra` over `base`, with extra's PATH in front of base's (named Path on Windows). */
export function stepEnv(base: Readonly<Record<string, string | undefined>>, extra: Readonly<Record<string, string>>, platform: string): Record<string, string | undefined> {
  const { PATH: front, ...rest } = extra;
  const env: Record<string, string | undefined> = { ...base, ...rest };
  if (front === undefined) return env;
  const key = Object.keys(base).find((name) => name.toUpperCase() === "PATH") ?? "PATH";
  return { ...env, [key]: base[key] ? `${front}${pathsOf(platform).delimiter}${base[key]}` : front };
}

/** The folder music:setup installs into: gitignored, at the repository root (Req 11.5). */
export const toolsDirOf = (repoRoot: string, platform: string) => pathsOf(platform).join(repoRoot, ".tools");
/** The venv music:setup makes. */
export const setupVenvOf = (repoRoot: string, platform: string) => pathsOf(platform).join(toolsDirOf(repoRoot, platform), "comfyui", ".venv");

// --- Finding an install ---

export interface DetectPorts {
  platform: string;
  /** The venv music:setup makes, for an install it put in a folder of its own. */
  setupVenv: string;
  exists(file: string): boolean;
}

/** The folder that holds ComfyUI's main.py: `path` itself, or the ComfyUI folder in it. */
export function comfyRootOf(path: string, ports: Pick<DetectPorts, "platform" | "exists">): string | undefined {
  const { join } = pathsOf(ports.platform);
  return [path, join(path, "ComfyUI")].find((root) => ports.exists(join(root, "main.py")));
}

/** What is installed at `path` and how to run it, or undefined when it holds no ComfyUI. */
export function detectInstall(path: string, ports: DetectPorts): ComfyInstall | undefined {
  const { join, dirname: parentOf } = pathsOf(ports.platform);
  const root = comfyRootOf(path, ports);
  if (!root) return undefined;
  const venvs = [join(root, ".venv"), join(root, "venv")].map((venv) => venvExecutables(venv, ports.platform));
  const comfyAt = (candidates: readonly { comfy: string }[]): ComfyInstall | undefined => {
    const found = candidates.find((venv) => ports.exists(venv.comfy));
    return found && { kind: "comfy-cli", workspace: root, comfy: found.comfy };
  };
  const own = comfyAt(venvs);
  if (own) return own;
  const embedded = join(parentOf(root), "python_embeded", "python.exe");
  const python = [embedded, ...venvs.map((venv) => venv.python)].find((file) => ports.exists(file));
  if (python) return { kind: "main-py", root, python };
  return comfyAt([venvExecutables(ports.setupVenv, ports.platform)]) ?? { kind: "main-py", root, python: ports.platform === "win32" ? "python" : "python3" };
}

// --- The lifecycle around a render ---

export interface ComfyRun {
  generation: MusicTierPlan["generation"];
  /** The ComfyUI address, already checked to be on this machine. */
  url: string;
  installPath?: string;
  logFile: string;
  port: ComfyProcessPort;
  log(line: string): void;
  sleep?(ms: number): Promise<void>;
  now?(): number;
  /** Runs `stop` on Ctrl+C or SIGTERM; returns how to undo that. */
  onInterrupt?(stop: () => Promise<void>): () => void;
}

function onProcessInterrupt(stop: () => Promise<void>): () => void {
  const handler = () => void stop().finally(() => process.exit(130));
  // `on`, not `once`: a second Ctrl+C must not end the script before ComfyUI has stopped.
  process.on("SIGINT", handler);
  process.on("SIGTERM", handler);
  return () => {
    process.off("SIGINT", handler);
    process.off("SIGTERM", handler);
  };
}

/** Renders with ComfyUI when there is one to use or start, else on the mock. Returns the exit code of `render`, or 1. */
export async function withComfyUi(run: ComfyRun, render: (generation: "comfyui" | "mock") => Promise<number>): Promise<number> {
  const { port, log, url, logFile } = run;
  const sleep = run.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  const now = run.now ?? Date.now;
  const reachable = run.generation === "comfyui" && (await port.probe(url, FIRST_PROBE_TIMEOUT_MS));
  const lifecycle = planComfyLifecycle({ generation: run.generation, reachable, installPath: run.installPath });
  if (lifecycle === "none") return render("mock");
  if (lifecycle === "use-running") return render("comfyui");
  if (lifecycle === "mock-with-hint") {
    log(`Warning: no ComfyUI answers at ${url}; using the mock music.`);
    log("To render real tracks, start ComfyUI (run_nvidia_gpu.bat in the portable build, or python main.py in its folder) and run this again.");
    log("Or set COMFYUI_INSTALL_PATH in .env.local in the repository root, and this script starts and stops it. No ComfyUI yet? Run npm run music:setup --dry-run.");
    return render("mock");
  }

  const installPath = run.installPath!.trim();
  const address = new URL(url);
  if (address.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(address.hostname)) {
    log(`music:generate stopped: it can start ComfyUI only at http://127.0.0.1:${address.port}, not at ${url}. Nothing was rendered.`);
    return 1;
  }
  const install = await port.detect(installPath);
  if (!install) {
    log(`music:generate stopped: there is no ComfyUI (main.py) in ${installPath}. Nothing was rendered.`);
    return 1;
  }
  let starting: Promise<StartedComfy> | undefined;
  let stopping: Promise<void> | undefined;
  // Runs once, however often it is asked. An interrupt during the start waits for the handle, so nothing is left running.
  const stop = () =>
    (stopping ??= (async () => {
      const started = await starting?.catch(() => undefined);
      if (!started) return;
      try {
        await port.stop(started);
        log("Stopped the ComfyUI this script started.");
      } catch (e) {
        log(`Warning: could not stop the ComfyUI this script started (${(e as Error).message}).`);
      }
    })());
  const release = (run.onInterrupt ?? onProcessInterrupt)(stop);
  try {
    log(`Starting ComfyUI from ${installPath}. Its output goes to ${logFile}.`);
    starting = port.start(install, Number(address.port), logFile);
    try {
      await starting;
    } catch (e) {
      log(`music:generate stopped: ComfyUI did not start (${(e as Error).message}). See ${logFile}. Nothing was rendered.`);
      return 1;
    }
    for (const deadline = now() + READY_TIMEOUT_MS; ; ) {
      await sleep(READY_POLL_MS);
      if (await port.probe(url, PROBE_TIMEOUT_MS)) break;
      if (now() >= deadline) {
        log(`music:generate stopped: ComfyUI did not answer at ${url} within ${READY_TIMEOUT_MS / 1000} s. See ${logFile}. Nothing was rendered.`);
        return 1;
      }
    }
    return await render("comfyui");
  } finally {
    await stop();
    release();
  }
}

// --- The real processes ---

/** Runs a command to its end; resolves to the exit code, and rejects when it cannot start. */
function runToEnd(command: CommandSpec, stdio: "inherit" | ["ignore", number, number]): Promise<number> {
  return new Promise((done, fail) => {
    const env = stepEnv(process.env, command.env, process.platform) as NodeJS.ProcessEnv;
    const child = spawn(command.exe, command.args, { stdio, env, windowsHide: true });
    child.on("error", fail);
    child.on("exit", (code) => done(code ?? 1));
  });
}

/** Runs one command in this terminal (the StepRunner of music-setup). */
export const runInTerminal = (command: CommandSpec): Promise<number> => runToEnd(command, "inherit");

/** The port that starts and stops real processes. */
export function nodeComfyProcess(repoRoot: string): ComfyProcessPort {
  const platform = process.platform;
  const setupVenv = setupVenvOf(repoRoot, platform);
  // Stopping through the child object never reaches another process that got the pid of a ComfyUI that has ended.
  const children = new Map<number, ChildProcess>();
  const at = (c: { comfy: string; workspace: string }, port: number) => ({ comfy: c.comfy, workspace: c.workspace, port, platform });
  return {
    async probe(url, timeoutMs) {
      try {
        return (await fetch(`${url}/system_stats`, { signal: AbortSignal.timeout(timeoutMs) })).ok;
      } catch {
        return false;
      }
    },
    detect: async (path) => detectInstall(resolve(path), { platform, setupVenv, exists: existsSync }),
    async start(install, port, logFile) {
      mkdirSync(dirname(logFile), { recursive: true });
      const out = openSync(logFile, "a");
      const listen = ["--listen", "127.0.0.1", "--port", String(port)];
      try {
        if (install.kind === "comfy-cli") {
          // Ends once ComfyUI is up or has failed. It also fails when another background ComfyUI of comfy-cli runs,
          // and that one is not ours to stop, so there is nothing to clean up here.
          const code = await runToEnd(comfyCommand(at(install, port), ["launch", "--background", "--", ...listen]), ["ignore", out, out]);
          if (code !== 0) throw new Error(`comfy launch failed with exit code ${code}`);
          return { kind: "comfy-cli", workspace: install.workspace, comfy: install.comfy, port };
        }
        const child = spawn(install.python, ["main.py", ...listen], { cwd: install.root, stdio: ["ignore", out, out], windowsHide: true });
        await new Promise<void>((done, fail) => child.once("spawn", done).once("error", fail));
        child.unref();
        children.set(child.pid!, child);
        return { kind: "child", pid: child.pid! };
      } finally {
        closeSync(out);
      }
    },
    async stop(started) {
      if (started.kind === "comfy-cli") {
        const code = await runToEnd(comfyCommand(at(started, started.port), ["stop"]), "inherit");
        if (code !== 0) throw new Error(`comfy stop failed with exit code ${code}`);
        return;
      }
      children.get(started.pid)?.kill(); // does nothing when it has already ended
    },
  };
}
