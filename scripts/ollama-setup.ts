// npm run ollama:setup [-- --pull]
// Shows what this PC can run in local Ollama and which model DJ copy will use (local-ollama Req 3).
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  describeHardware,
  eligibility,
  formatBytes,
  isAutoModel,
  parseOllamaHost,
  selectOllamaModel,
  type OllamaPorts,
} from "@station/core/lib/providers/llm/ollama-select";
import { nodeOllamaPorts } from "./ollama-probe";

export interface SetupOptions {
  env?: Readonly<Record<string, string | undefined>>;
  argv?: readonly string[];
  log?: (line: string) => void;
  ports?: OllamaPorts;
  /** Runs `ollama pull <model>`; resolves to the exit code. */
  pull?: (model: string) => Promise<number>;
}

const pullWithCli = (model: string) =>
  new Promise<number>((done) => {
    const child = spawn("ollama", ["pull", model], { stdio: "inherit" });
    child.on("error", () => done(1));
    child.on("exit", (code) => done(code ?? 1));
  });

function loadEnv(): Readonly<Record<string, string | undefined>> {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  for (const name of [".env.local", ".env"]) {
    const p = join(root, name);
    if (existsSync(p)) process.loadEnvFile(p);
  }
  return process.env;
}

/** Returns the process exit code: 0 when a model is selected and installed. */
export async function setup(options: SetupOptions = {}): Promise<number> {
  const env = options.env ?? loadEnv();
  const log = options.log ?? ((line: string) => console.log(line));
  const ports = options.ports ?? nodeOllamaPorts;
  const wantPull = (options.argv ?? process.argv.slice(2)).includes("--pull");

  const host = parseOllamaHost(env.OLLAMA_HOST);
  if (!host.ok) {
    log(`ollama:setup: ${host.reason}.`);
    return 1;
  }
  const hw = await ports.hardware();
  log(`Hardware: ${describeHardware(hw)}`);
  const installed = await ports.listModels(host.url);
  if (!installed) {
    log(`Ollama is not reachable at ${host.url}. Install it from ollama.com and start it with "ollama serve".`);
    return 1;
  }
  const sel = selectOllamaModel(hw, installed);
  log(`Model budget: ${formatBytes(sel.budget.bytes)} on ${sel.budget.placement}`);
  log("Installed models:");
  if (!installed.length) log("  (none)");
  for (const m of [...installed].sort((a, b) => a.name.localeCompare(b.name))) {
    const e = eligibility(m);
    const fit = m.sizeBytes <= sel.budget.bytes ? "fits" : "too large";
    log(`  ${m.name.padEnd(36)} ${formatBytes(m.sizeBytes).padStart(8)}  ${e === "ok" ? fit : `skipped (${e})`}`);
  }
  if (!isAutoModel(env.OLLAMA_MODEL)) log(`Note: OLLAMA_MODEL=${env.OLLAMA_MODEL!.trim()} is set, so dj:generate uses it instead of the pick below.`);
  if (!sel.ok) {
    log(`No model selected: ${sel.reason}.`);
    return 1;
  }
  if (sel.source === "installed") {
    log(`Selected: ${sel.model} (${formatBytes(sel.sizeBytes)}, installed). Run "npm run dj:generate" with LLM_PROVIDER=ollama.`);
    if (sel.upgrade) log(`Hint: ${sel.upgrade.name} (${formatBytes(sel.upgrade.sizeBytes)}, ${sel.upgrade.license}) also fits: "ollama pull ${sel.upgrade.name}".`);
    return 0;
  }
  log(`Recommended: ${sel.model} (${formatBytes(sel.sizeBytes)}), not installed yet.`);
  if (!wantPull) {
    log(`Run "npm run ollama:setup -- --pull" or "ollama pull ${sel.model}".`);
    return 1;
  }
  const code = await (options.pull ?? pullWithCli)(sel.model);
  if (code !== 0) {
    log(`"ollama pull ${sel.model}" failed (exit ${code}).`);
    return 1;
  }
  log(`Pulled ${sel.model}. Run "npm run dj:generate" with LLM_PROVIDER=ollama.`);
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
      console.error(`ollama:setup failed: ${(err as Error)?.message ?? String(err)}`);
      process.exitCode = 1;
    },
  );
}
