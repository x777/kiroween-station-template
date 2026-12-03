// Hardware and local Ollama probes for model auto-selection (local-ollama Req 2.1, 4.2).
// All process and network I/O for the feature lives here; the parsers are pure and unit-tested.
import { execFile } from "node:child_process";
import { arch, cpus, platform, totalmem } from "node:os";
import type { HardwareProfile, InstalledModel, OllamaPorts } from "@station/core/lib/providers/llm/ollama-select";

const MIB = 2 ** 20;

/** Parse `nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits` (memory in MiB). */
export function parseNvidiaSmi(stdout: string): { name: string; vramBytes: number }[] {
  const gpus: { name: string; vramBytes: number }[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const i = line.lastIndexOf(",");
    if (i < 0) continue;
    const name = line.slice(0, i).trim();
    const mib = Number(line.slice(i + 1).trim());
    if (name && Number.isFinite(mib) && mib > 0) gpus.push({ name, vramBytes: mib * MIB });
  }
  return gpus;
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

/** Parse a `GET /api/tags` body; rows without a name or size are dropped. */
export function parseTags(json: unknown): InstalledModel[] {
  const rows = isObj(json) && Array.isArray(json.models) ? json.models : [];
  const out: InstalledModel[] = [];
  for (const r of rows) {
    if (!isObj(r)) continue;
    const name = typeof r.name === "string" ? r.name : typeof r.model === "string" ? r.model : "";
    if (!name || typeof r.size !== "number") continue;
    const caps = Array.isArray(r.capabilities) ? r.capabilities.filter((c): c is string => typeof c === "string") : undefined;
    const remote = typeof r.remote_host === "string" && r.remote_host !== "";
    out.push({ name, sizeBytes: r.size, ...(caps ? { capabilities: caps } : {}), ...(remote ? { remote } : {}) });
  }
  return out;
}

function run(cmd: string, args: string[], timeoutMs: number): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs, windowsHide: true }, (err, stdout) => resolve(err ? undefined : String(stdout)));
  });
}

export async function probeHardware(): Promise<HardwareProfile> {
  const base = { totalRamBytes: totalmem(), cpuCores: cpus().length };
  if (platform() === "darwin" && arch() === "arm64") return { ...base, gpus: [], unifiedMemory: true };
  const smi = await run("nvidia-smi", ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"], 5_000);
  return { ...base, gpus: smi ? parseNvidiaSmi(smi) : [], unifiedMemory: false };
}

export async function listOllamaModels(hostUrl: string): Promise<InstalledModel[] | undefined> {
  try {
    const res = await fetch(`${hostUrl}/api/tags`, { signal: AbortSignal.timeout(3_000) });
    if (!res.ok) return undefined;
    return parseTags(await res.json());
  } catch {
    return undefined;
  }
}

export const nodeOllamaPorts: OllamaPorts = { listModels: listOllamaModels, hardware: probeHardware };
