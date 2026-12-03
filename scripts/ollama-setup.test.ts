import { describe, expect, it } from "vitest";
import type { HardwareProfile, InstalledModel, OllamaPorts } from "@station/core/lib/providers/llm/ollama-select";
import { setup } from "./ollama-setup";

const hw: HardwareProfile = { totalRamBytes: 8 * 2 ** 30, cpuCores: 8, gpus: [], unifiedMemory: false };
const ports = (models: InstalledModel[] | undefined): OllamaPorts => ({ listModels: async () => models, hardware: async () => hw });

async function run(models: InstalledModel[] | undefined, argv: string[] = [], pullCode = 0) {
  const logs: string[] = [];
  const pulls: string[] = [];
  const code = await setup({
    env: {},
    argv,
    log: (l) => logs.push(l),
    ports: ports(models),
    pull: async (m) => (pulls.push(m), pullCode),
  });
  return { code, logs: logs.join("\n"), pulls };
}

describe("ollama:setup (local-ollama Req 3)", () => {
  it("prints hardware, budget, models and an installed selection", async () => {
    const r = await run([
      { name: "qwen3:4b", sizeBytes: 2.5e9, capabilities: ["completion"] },
      { name: "bge-m3:latest", sizeBytes: 1.2e9, capabilities: ["embedding"] },
    ]);
    expect(r.code).toBe(0);
    expect(r.logs).toMatch(/Hardware: RAM 8\.6 GB, 8 CPU cores, GPU none detected/);
    expect(r.logs).toMatch(/Model budget: .* on cpu/);
    expect(r.logs).toMatch(/bge-m3:latest .*skipped \(not-text\)/);
    expect(r.logs).toMatch(/Selected: qwen3:4b/);
    expect(r.pulls).toEqual([]);
  });
  it("only prints the pull command without --pull", async () => {
    const r = await run([]);
    expect(r.code).toBe(1);
    expect(r.logs).toMatch(/Recommended: qwen3:4b/);
    expect(r.pulls).toEqual([]);
  });
  it("pulls the recommended model with --pull", async () => {
    const ok = await run([], ["--pull"]);
    expect(ok).toMatchObject({ code: 0, pulls: ["qwen3:4b"] });
    expect((await run([], ["--pull"], 1)).code).toBe(1);
  });
  it("fails with a hint when Ollama is not running", async () => {
    const r = await run(undefined);
    expect(r.code).toBe(1);
    expect(r.logs).toMatch(/ollama serve/);
  });
});
