import { describe, expect, it } from "vitest";
import {
  CPU_MAX_MODEL_BYTES,
  eligibility,
  memoryBudget,
  parseOllamaHost,
  resolveOllamaEnv,
  selectOllamaModel,
  type HardwareProfile,
  type InstalledModel,
  type OllamaPorts,
} from "./ollama-select";

const GIB = 2 ** 30;
const MIB = 2 ** 20;
const rtx4060: HardwareProfile = { totalRamBytes: 96 * GIB, cpuCores: 16, gpus: [{ name: "RTX 4060", vramBytes: 8188 * MIB }], unifiedMemory: false };
const cpuOnly = (ramGib: number): HardwareProfile => ({ totalRamBytes: ramGib * GIB, cpuCores: 8, gpus: [], unifiedMemory: false });

// A trimmed copy of a real /api/tags listing on the development PC.
const installed: InstalledModel[] = [
  { name: "nemotron3.5-bolt-e4b:latest", sizeBytes: 6_180_446_405, capabilities: ["completion", "tools", "thinking"] },
  { name: "lfm3-1.7b:latest", sizeBytes: 1_846_238_722, capabilities: ["completion"] },
  { name: "qwen3.5-9b-ds4pro-heretic:latest", sizeBytes: 6.4e9, capabilities: ["completion"] },
  { name: "qwen3.5-9b:latest", sizeBytes: 6.9e9, capabilities: ["completion", "thinking"] },
  { name: "qwen3.8-27b-abliterated:latest", sizeBytes: 18e9, capabilities: ["completion"] },
  { name: "bge-m3:latest", sizeBytes: 1.2e9, capabilities: ["embedding"] },
  { name: "mistral:7b-instruct", sizeBytes: 4.4e9, capabilities: ["completion"] },
  { name: "qwen3:8b", sizeBytes: 5.2e9, capabilities: ["completion", "thinking"] },
  { name: "gpt-oss:120b-cloud", sizeBytes: 384, capabilities: ["completion"], remote: true },
];

describe("memoryBudget (Req 2.2)", () => {
  it("uses 85% of VRAM minus 512 MiB on a discrete GPU", () => {
    expect(memoryBudget(rtx4060)).toEqual({ bytes: Math.floor(8188 * MIB * 0.85 - 512 * MIB), placement: "gpu" });
  });
  it("uses half the RAM minus 1 GiB on the CPU, capped", () => {
    expect(memoryBudget(cpuOnly(8))).toEqual({ bytes: 3 * GIB, placement: "cpu" });
    expect(memoryBudget(cpuOnly(64))).toEqual({ bytes: CPU_MAX_MODEL_BYTES, placement: "cpu" });
  });
  it("uses 60% of unified memory minus 1 GiB on Apple Silicon", () => {
    expect(memoryBudget({ totalRamBytes: 16 * GIB, cpuCores: 10, gpus: [], unifiedMemory: true })).toEqual({ bytes: Math.floor(16 * GIB * 0.6 - GIB), placement: "gpu" });
  });
  it("prefers the CPU budget when a tiny GPU would allow less", () => {
    expect(memoryBudget({ ...cpuOnly(32), gpus: [{ name: "small", vramBytes: 2 * GIB }] }).placement).toBe("cpu");
  });
});

describe("eligibility (Req 2.4)", () => {
  it.each([
    ["gpt-oss:120b-cloud", undefined, "remote"],
    ["qwen3.8-27b-abliterated:latest", ["completion"], "unsafe-variant"],
    ["bge-m3:latest", ["embedding"], "not-text"],
    ["nomic-embed-text:latest", undefined, "not-text"],
    ["mistral:7b-instruct", undefined, "ok"],
  ] as const)("%s is %s", (name, capabilities, expected) => {
    expect(eligibility({ name, sizeBytes: 1e9, ...(capabilities ? { capabilities } : {}) })).toBe(expected);
  });
});

describe("selectOllamaModel (Req 2.3 to 2.6)", () => {
  it("picks the largest eligible installed model that fits an 8 GB GPU", () => {
    const sel = selectOllamaModel(rtx4060, installed);
    expect(sel).toMatchObject({ ok: true, model: "nemotron3.5-bolt-e4b:latest", source: "installed" });
  });
  it("recommends a catalog model to pull when nothing installed fits", () => {
    expect(selectOllamaModel(cpuOnly(8), [])).toMatchObject({ ok: true, model: "qwen3:4b", source: "catalog" });
  });
  it("adds an upgrade hint when only a small model is installed", () => {
    const sel = selectOllamaModel(rtx4060, [{ name: "qwen3:1.7b", sizeBytes: 1.4e9 }]);
    expect(sel).toMatchObject({ ok: true, model: "qwen3:1.7b", upgrade: { name: "qwen3:8b" } });
  });
  it("returns no selection on a machine too small for any model", () => {
    const sel = selectOllamaModel(cpuOnly(1), installed);
    expect(sel.ok).toBe(false);
  });
});

describe("parseOllamaHost (Req 1.1, 1.2)", () => {
  it.each([
    [undefined, "http://127.0.0.1:11434"],
    ["", "http://127.0.0.1:11434"],
    ["0.0.0.0", "http://127.0.0.1:11434"],
    ["127.0.0.1:8080", "http://127.0.0.1:8080"],
    ["http://localhost:11434/", "http://localhost:11434"],
    ["https://[::1]", "https://[::1]:11434"],
  ])("%s -> %s", (raw, url) => {
    expect(parseOllamaHost(raw)).toEqual({ ok: true, url });
  });
  it.each(["192.168.1.10", "http://example.com:11434", "ftp://localhost", "http://user:pw@localhost"])("rejects %s", (raw) => {
    expect(parseOllamaHost(raw).ok).toBe(false);
  });
});

describe("resolveOllamaEnv (Req 2.1, 2.8 to 2.10)", () => {
  const ports = (models: InstalledModel[] | undefined, hw: HardwareProfile = rtx4060): OllamaPorts & { calls: string[] } => {
    const calls: string[] = [];
    return {
      calls,
      listModels: async (url) => (calls.push(url), models),
      hardware: async () => hw,
    };
  };
  const run = async (env: Record<string, string | undefined>, p: OllamaPorts) => {
    const logs: string[] = [];
    const out = await resolveOllamaEnv(env, (m) => logs.push(m), p);
    return { out, logs };
  };

  it("does nothing for other providers", async () => {
    const p = ports(installed);
    const env = { LLM_PROVIDER: "groq" };
    expect((await run(env, p)).out).toBe(env);
    expect(p.calls).toEqual([]);
  });
  it("auto-selects from the installed models", async () => {
    const p = ports(installed);
    const { out, logs } = await run({ LLM_PROVIDER: "ollama", OLLAMA_MODEL: "auto" }, p);
    expect(out.OLLAMA_MODEL).toBe("nemotron3.5-bolt-e4b:latest");
    expect(p.calls).toEqual(["http://127.0.0.1:11434"]);
    expect(logs.join("\n")).toMatch(/auto-selected nemotron3\.5-bolt-e4b:latest/);
  });
  it("blanks the model with a warning when Ollama is not running", async () => {
    const { out, logs } = await run({ LLM_PROVIDER: "ollama" }, ports(undefined));
    expect(out.OLLAMA_MODEL).toBe("");
    expect(logs).toEqual([expect.stringMatching(/not reachable.*ollama serve/)]);
  });
  it("blanks the model and names the setup command when a pull is needed", async () => {
    const { out, logs } = await run({ LLM_PROVIDER: "ollama" }, ports([], cpuOnly(16)));
    expect(out.OLLAMA_MODEL).toBe("");
    expect(logs.at(-1)).toMatch(/ollama:setup -- --pull/);
  });
  it("keeps an installed explicit model and matches a missing :latest tag", async () => {
    const { out } = await run({ LLM_PROVIDER: "ollama", OLLAMA_MODEL: "lfm3-1.7b" }, ports(installed));
    expect(out.OLLAMA_MODEL).toBe("lfm3-1.7b:latest");
  });
  it("warns about an explicit model that is not installed", async () => {
    const { out, logs } = await run({ LLM_PROVIDER: "ollama", OLLAMA_MODEL: "qwen3:14b" }, ports(installed));
    expect(out.OLLAMA_MODEL).toBe("");
    expect(logs).toEqual([expect.stringContaining('ollama pull qwen3:14b')]);
  });
  it("leaves a non-loopback host for the factory to report", async () => {
    const p = ports(installed);
    const env = { LLM_PROVIDER: "ollama", OLLAMA_HOST: "10.0.0.5" };
    expect((await run(env, p)).out).toBe(env);
    expect(p.calls).toEqual([]);
  });
});
