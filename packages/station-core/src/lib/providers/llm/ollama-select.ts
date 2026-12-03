// Local Ollama model selection (local-ollama Req 1.1, 1.2, 2). Pure: hardware and server
// access come in through injected ports, so this runs in tests without Ollama or a GPU.

export const OLLAMA_DEFAULT_PORT = 11434;
export const OLLAMA_DEFAULT_HOST = `http://127.0.0.1:${OLLAMA_DEFAULT_PORT}`;

const MIB = 2 ** 20;
const GIB = 2 ** 30;
/** Share of the largest GPU's VRAM a model may take; the rest is KV cache and the driver. */
export const VRAM_USABLE_FRACTION = 0.85;
export const VRAM_RESERVE_BYTES = 512 * MIB;
/** Share of unified memory (Apple Silicon) the GPU may use for a model. */
export const UNIFIED_GPU_FRACTION = 0.6;
export const CPU_RAM_FRACTION = 0.5;
export const RAM_RESERVE_BYTES = 1 * GIB;
/** Largest model run on the CPU alone; bigger ones are too slow even for pre-generation. */
export const CPU_MAX_MODEL_BYTES = 6 * GIB;
/** An installed choice gets an upgrade hint when a fitting catalog model is this much larger. */
export const UPGRADE_FACTOR = 1.5;

export interface HardwareProfile {
  totalRamBytes: number;
  cpuCores: number;
  gpus: readonly { name: string; vramBytes: number }[];
  /** Apple Silicon: the GPU shares system RAM. */
  unifiedMemory: boolean;
}

export interface InstalledModel {
  name: string;
  sizeBytes: number;
  /** From /api/tags on current Ollama versions; undefined on older ones. */
  capabilities?: readonly string[];
  /** True for Ollama cloud models, which run on a remote host. */
  remote?: boolean;
}

export interface CatalogModel {
  name: string;
  sizeBytes: number;
  license: string;
}

/** Qwen3 ladder from the Ollama library, Apache-2.0. Sizes are the published Q4 download sizes. */
export const OLLAMA_CATALOG: readonly CatalogModel[] = [
  { name: "qwen3:0.6b", sizeBytes: 523e6, license: "Apache-2.0" },
  { name: "qwen3:1.7b", sizeBytes: 1.4e9, license: "Apache-2.0" },
  { name: "qwen3:4b", sizeBytes: 2.5e9, license: "Apache-2.0" },
  { name: "qwen3:8b", sizeBytes: 5.2e9, license: "Apache-2.0" },
  { name: "qwen3:14b", sizeBytes: 9.3e9, license: "Apache-2.0" },
  { name: "qwen3:32b", sizeBytes: 20e9, license: "Apache-2.0" },
];

export type Placement = "gpu" | "cpu";
export interface MemoryBudget {
  bytes: number;
  placement: Placement;
}

const finite = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);

export function memoryBudget(hw: HardwareProfile): MemoryBudget {
  const ram = finite(hw.totalRamBytes);
  const vram = Math.max(0, ...hw.gpus.map((g) => finite(g.vramBytes)));
  const gpu = hw.unifiedMemory
    ? Math.max(0, ram * UNIFIED_GPU_FRACTION - RAM_RESERVE_BYTES)
    : Math.max(0, vram * VRAM_USABLE_FRACTION - VRAM_RESERVE_BYTES);
  const cpu = Math.min(CPU_MAX_MODEL_BYTES, Math.max(0, ram * CPU_RAM_FRACTION - RAM_RESERVE_BYTES));
  return gpu > 0 && gpu >= cpu ? { bytes: Math.floor(gpu), placement: "gpu" } : { bytes: Math.floor(cpu), placement: "cpu" };
}

export type Eligibility = "ok" | "remote" | "not-text" | "unsafe-variant" | "bad-size";

const REMOTE_NAME = /(^|[:-])cloud$/i;
const UNSAFE_NAME = /(abliterat|heretic|uncensor|nsfw|jailbreak)/i;
const EMBED_NAME = /(embed|bge|minilm|rerank)/i;

export function eligibility(m: InstalledModel): Eligibility {
  if (m.remote || REMOTE_NAME.test(m.name)) return "remote";
  if (UNSAFE_NAME.test(m.name)) return "unsafe-variant";
  if (m.capabilities ? !m.capabilities.includes("completion") : EMBED_NAME.test(m.name)) return "not-text";
  if (!(Number.isFinite(m.sizeBytes) && m.sizeBytes > 0)) return "bad-size";
  return "ok";
}

export type OllamaSelection =
  | {
      ok: true;
      model: string;
      sizeBytes: number;
      source: "installed" | "catalog";
      budget: MemoryBudget;
      /** A clearly larger catalog model that also fits. */
      upgrade?: CatalogModel;
    }
  | { ok: false; budget: MemoryBudget; reason: string };

const bySizeThenName = (a: { name: string; sizeBytes: number }, b: { name: string; sizeBytes: number }) =>
  b.sizeBytes - a.sizeBytes || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

export function selectOllamaModel(
  hw: HardwareProfile,
  installed: readonly InstalledModel[],
  catalog: readonly CatalogModel[] = OLLAMA_CATALOG,
): OllamaSelection {
  const budget = memoryBudget(hw);
  const fits = (m: { sizeBytes: number }) => m.sizeBytes <= budget.bytes;
  const bestCatalog = catalog.filter((c) => Number.isFinite(c.sizeBytes) && c.sizeBytes > 0 && fits(c)).sort(bySizeThenName)[0];
  const local = installed.filter((m) => eligibility(m) === "ok" && fits(m)).sort(bySizeThenName)[0];
  if (local) {
    const upgrade = bestCatalog && bestCatalog.sizeBytes > local.sizeBytes * UPGRADE_FACTOR ? bestCatalog : undefined;
    return { ok: true, model: local.name, sizeBytes: local.sizeBytes, source: "installed", budget, ...(upgrade ? { upgrade } : {}) };
  }
  if (bestCatalog) return { ok: true, model: bestCatalog.name, sizeBytes: bestCatalog.sizeBytes, source: "catalog", budget };
  return { ok: false, budget, reason: `no model fits the ${formatBytes(budget.bytes)} memory budget` };
}

export function formatBytes(bytes: number): string {
  return `${(bytes / 1e9).toFixed(1)} GB`;
}

const LOOPBACK_V4 = /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/;

export type HostResult = { ok: true; url: string } | { ok: false; reason: string };

/** Normalize OLLAMA_HOST the way Ollama does and accept only this machine (Req 1.1, 1.2). */
export function parseOllamaHost(raw: string | undefined): HostResult {
  const text = (raw ?? "").trim();
  if (text === "") return { ok: true, url: OLLAMA_DEFAULT_HOST };
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`;
  let u: URL;
  try {
    u = new URL(withScheme);
  } catch {
    return { ok: false, reason: "OLLAMA_HOST is not a valid host or URL" };
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return { ok: false, reason: "OLLAMA_HOST must use http or https" };
  if (u.username || u.password) return { ok: false, reason: "OLLAMA_HOST must not contain credentials" };
  let host = u.hostname.toLowerCase();
  if (host === "0.0.0.0") host = "127.0.0.1";
  if (host === "[::]") host = "[::1]";
  const loopback = host === "localhost" || host === "[::1]" || (LOOPBACK_V4.test(host) && host.split(".").every((p) => Number(p) <= 255));
  if (!loopback) return { ok: false, reason: "OLLAMA_HOST must point at this machine (localhost, 127.x.x.x or ::1)" };
  // URL drops default ports (:80, :443); keep one the user wrote explicitly.
  const authority = withScheme.replace(/^[^:]+:\/\//, "").split(/[/?#]/)[0] ?? "";
  const explicit = /:(\d+)$/.exec(authority)?.[1];
  return { ok: true, url: `${u.protocol}//${host}:${u.port || explicit || OLLAMA_DEFAULT_PORT}` };
}

export type Env = Readonly<Record<string, string | undefined>>;

export interface OllamaPorts {
  /** GET /api/tags; undefined when the server is not reachable. */
  listModels(hostUrl: string): Promise<InstalledModel[] | undefined>;
  hardware(): Promise<HardwareProfile>;
}

export const isAutoModel = (v: string | undefined) => {
  const t = (v ?? "").trim().toLowerCase();
  return t === "" || t === "auto";
};

const withTag = (name: string) => (name.includes(":") ? name : `${name}:latest`);

export function describeHardware(hw: HardwareProfile): string {
  const gpus = hw.gpus.length ? hw.gpus.map((g) => `${g.name} ${formatBytes(g.vramBytes)}`).join(", ") : "none detected";
  return `RAM ${formatBytes(hw.totalRamBytes)}, ${hw.cpuCores} CPU cores, GPU ${gpus}${hw.unifiedMemory ? " (unified memory)" : ""}`;
}

/**
 * Pre-step for LLM_PROVIDER=ollama (Req 2.1, 2.8 to 2.10). Returns a copy of env with OLLAMA_MODEL
 * set to the model to use, or blanked so the factory falls back to the mock with its one warning.
 */
export async function resolveOllamaEnv(env: Env, log: (msg: string) => void, ports: OllamaPorts): Promise<Env> {
  if ((env.LLM_PROVIDER ?? "").trim().toLowerCase() !== "ollama") return env;
  const host = parseOllamaHost(env.OLLAMA_HOST);
  if (!host.ok) return env; // the factory reports the host problem
  const blank = { ...env, OLLAMA_MODEL: "" };
  const installed = await ports.listModels(host.url);
  if (!installed) {
    log(`Warning: Ollama is not reachable at ${host.url}; start it with "ollama serve".`);
    return blank;
  }
  const requested = (env.OLLAMA_MODEL ?? "").trim();
  if (!isAutoModel(requested)) {
    const hit = installed.find((m) => withTag(m.name) === withTag(requested));
    if (!hit) {
      log(`Warning: OLLAMA_MODEL=${JSON.stringify(requested.slice(0, 80))} is not installed; run "ollama pull ${requested.slice(0, 80)}".`);
      return blank;
    }
    log(`Ollama: using ${hit.name} (set by OLLAMA_MODEL).`);
    return { ...env, OLLAMA_MODEL: hit.name };
  }
  const hw = await ports.hardware();
  const sel = selectOllamaModel(hw, installed);
  log(`Ollama: ${describeHardware(hw)}; model budget ${formatBytes(sel.budget.bytes)} on ${sel.budget.placement}.`);
  if (!sel.ok) {
    log(`Warning: ${sel.reason}; using the mock LLM.`);
    return blank;
  }
  if (sel.source === "catalog") {
    log(`Warning: no installed Ollama model fits; recommended ${sel.model} (${formatBytes(sel.sizeBytes)}). Run "npm run ollama:setup -- --pull".`);
    return blank;
  }
  log(`Ollama: auto-selected ${sel.model} (${formatBytes(sel.sizeBytes)}), the largest installed text model that fits.`);
  if (sel.upgrade) log(`Ollama: hint: ${sel.upgrade.name} (${formatBytes(sel.upgrade.sizeBytes)}) would also fit; "ollama pull ${sel.upgrade.name}" for better copy.`);
  return { ...env, OLLAMA_MODEL: sel.model };
}
