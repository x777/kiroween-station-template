// station-template task 13.15 (Req 11.2, 18.3, 18.4): the exact plan `npm run music:setup --dry-run` prints, its flags,
// and that no plan ever reaches the cloud. Nothing is installed, downloaded or started.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildSetupPlan, downloadProblem, parseSetupArgs, probeSetup, setup, type SetupProbe } from "./music-setup";
import { fakeRunner } from "./testing/setup-arbitraries";

const NOTHING_YET = { venv: false, comfyCli: false, comfyUi: false, models: {} };
const NVIDIA: SetupProbe = { repoRoot: "C:\\radio", platform: "win32", python: { exe: "C:\\Python312\\python.exe" }, nvidia: true, appleSilicon: false, existing: NOTHING_YET };
const CPU: SetupProbe = { repoRoot: "/home/radio", platform: "linux", python: { exe: "/usr/bin/python3" }, nvidia: false, appleSilicon: false, existing: NOTHING_YET };

async function run(probe: SetupProbe, argv: string[], env: Record<string, string> = {}) {
  const runner = fakeRunner();
  const lines: string[] = [];
  const code = await setup({ argv, env, log: (line) => lines.push(line), probe: async () => probe, run: runner.run });
  return { code, steps: runner.steps, text: lines.join("\n") };
}

const LICENCE_STOP =
  "Stops here without --accept-model-licence. Read the model's licence first: https://huggingface.co/MiniMaxAI/MiniMax-Music3/blob/main/LICENSE. Still to be checked: whether it allows this download and publishing the tracks (open item 1 of the station-template design).";

describe("music:setup --dry-run", () => {
  it("prints the plan for a Windows PC with an NVIDIA GPU", async () => {
    const r = await run(NVIDIA, ["--dry-run"]);
    expect(r).toMatchObject({ code: 0, steps: [] });
    expect(r.text).toBe(String.raw`music:setup, dry run. Nothing is installed, downloaded or written.
Folder: C:\radio\.tools\comfyui\ComfyUI
GPU: nvidia (nvidia-smi is on PATH)
comfy-cli stays on this machine: COMFY_WHERE=local DO_NOT_TRACK=1 COMFY_NO_TELEMETRY=1 COMFY_LOCAL_URL=http://127.0.0.1:8188

1. python: Python 3.10 or newer: C:\Python312\python.exe (version checked in the real run)
2. venv: a Python environment for ComfyUI
   C:\Python312\python.exe -m venv C:\radio\.tools\comfyui\.venv
3. comfy-cli: comfy-cli 1.29.0
   C:\radio\.tools\comfyui\.venv\Scripts\python.exe -m pip install comfy-cli==1.29.0
4. comfyui: ComfyUI
   C:\radio\.tools\comfyui\.venv\Scripts\comfy.exe --skip-prompt --workspace C:\radio\.tools\comfyui\ComfyUI --where local install --nvidia --skip-manager
5. node:none: custom nodes (skipped: none needed, ComfyUI ships the MiniMax-Music3 nodes)
   ${LICENCE_STOP}
6. model:minimax_music3_dit_fp16.safetensors: download 4.9 GB
   C:\radio\.tools\comfyui\.venv\Scripts\comfy.exe --skip-prompt --workspace C:\radio\.tools\comfyui\ComfyUI --where local model download --url https://huggingface.co/Comfy-Org/MiniMax-Music-3/resolve/main/diffusion_models/minimax_music3_dit_fp16.safetensors --relative-path models/diffusion_models
7. model:minimax_music3_text_encoder_pruned_int8_convrot.safetensors: download 9.2 GB
   C:\radio\.tools\comfyui\.venv\Scripts\comfy.exe --skip-prompt --workspace C:\radio\.tools\comfyui\ComfyUI --where local model download --url https://huggingface.co/Comfy-Org/MiniMax-Music-3/resolve/main/text_encoders/minimax_music3_text_encoder_pruned_int8_convrot.safetensors --relative-path models/text_encoders
8. model:minimax_music3_dav.safetensors: download 0.2 GB
   C:\radio\.tools\comfyui\.venv\Scripts\comfy.exe --skip-prompt --workspace C:\radio\.tools\comfyui\ComfyUI --where local model download --url https://huggingface.co/Comfy-Org/MiniMax-Music-3/resolve/main/vae/minimax_music3_dav.safetensors --relative-path models/vae
9. env: settings to add yourself
   In .env.local in the repository root:
     COMFYUI_INSTALL_PATH=C:\radio\.tools\comfyui\ComfyUI
     MUSIC_PROVIDER=comfyui
   In apps/<station>/station.config.ts: music.tier: "generated"`);
  });

  it("quotes an install folder with a #, which would start a comment in .env.local", async () => {
    const { text } = await run({ ...CPU, repoRoot: "/home/c#/radio" }, ["--dry-run"]);
    expect(text).toContain("COMFYUI_INSTALL_PATH='/home/c#/radio/.tools/comfyui/ComfyUI'");
  });

  it("prints the plan for a Linux PC without a GPU, with the licence accepted", async () => {
    const r = await run(CPU, ["--dry-run", "--accept-model-licence"]);
    expect(r).toMatchObject({ code: 0, steps: [] });
    expect(r.text).toContain("GPU: cpu (no NVIDIA GPU or Apple silicon found)");
    expect(r.text).toContain("   /home/radio/.tools/comfyui/.venv/bin/comfy --skip-prompt --workspace /home/radio/.tools/comfyui/ComfyUI --where local install --cpu --skip-manager\n5. node:none");
    expect(r.text).not.toContain("Stops here");
  });

  it("reads the dry-run flag from npm, whose -- PowerShell drops, and takes COMFYUI_HOST's port", async () => {
    const r = await run(NVIDIA, [], { npm_config_dry_run: "true", COMFYUI_HOST: "http://localhost:9100" });
    expect(r).toMatchObject({ code: 0, steps: [] });
    expect(r.text).toContain("COMFY_LOCAL_URL=http://127.0.0.1:9100");
  });

  it("keeps the default address, with one warning, when COMFYUI_HOST is another machine", async () => {
    const r = await run(NVIDIA, ["--dry-run"], { COMFYUI_HOST: "http://192.168.1.4:9100" });
    expect(r.text).toContain("COMFY_LOCAL_URL=http://127.0.0.1:8188");
    expect(r.text.match(/Warning:/g)).toHaveLength(1);
  });

  it("marks what is already there as skipped", async () => {
    const models = { "minimax_music3_dav.safetensors": true };
    const { text } = await run({ ...NVIDIA, existing: { venv: true, comfyCli: true, comfyUi: true, models } }, ["--dry-run"]);
    expect(text.match(/^\d\. \S+ .*\(skipped: already there\)$/gm)).toHaveLength(4);
  });
});

describe("buildSetupPlan", () => {
  const plan = (probe: SetupProbe, options: Partial<Parameters<typeof buildSetupPlan>[1]> = {}) =>
    buildSetupPlan(probe, { dryRun: false, acceptModelLicence: true, ...options });

  it("never holds a cloud verb, and routes every comfy command to this machine", () => {
    for (const probe of [NVIDIA, CPU]) {
      const commands = plan(probe).steps.flatMap((s) => (s.command ? [s.command] : []));
      for (const c of commands) expect(c.args.join(" ")).not.toMatch(/cloud|\bgenerate\b|model upload|ollama/);
      const comfy = commands.filter((c) => /comfy(\.exe)?$/.test(c.exe));
      expect(comfy).toHaveLength(4);
      for (const c of comfy) {
        expect(c.args.slice(0, 2)).toEqual(["--skip-prompt", "--workspace"]);
        expect(c.env).toMatchObject({ COMFY_WHERE: "local", DO_NOT_TRACK: "1", COMFY_NO_TELEMETRY: "1", COMFY_LOCAL_URL: "http://127.0.0.1:8188" });
      }
    }
  });

  it.each([
    ["apps/comfy", "python"],
    [".", "python"],
    [".tools/comfyui", "python"],
    [".tools/elsewhere", undefined],
    ["../outside", undefined],
  ])("--dir=%s stops before %s", (dir, beforeStepId) => {
    expect(plan(CPU, { dir, dryRun: true }).stop?.beforeStepId).toBe(beforeStepId);
  });

  it.each([
    [undefined, /not found/],
    [{ exe: "python" }, /could not read/i],
    [{ exe: "python", version: "3.9.18" }, /3\.9\.18/],
  ])("a real run stops before the venv for Python %j", (python, reason) => {
    const stop = plan({ ...CPU, python }).stop;
    expect(stop?.beforeStepId).toBe("venv");
    expect(stop?.reason).toMatch(reason);
  });

  it("picks the GPU: --gpu, then an NVIDIA GPU, then Apple silicon", () => {
    expect(plan(NVIDIA, { gpu: "amd" }).gpu.flag).toBe("amd");
    expect(plan(NVIDIA).gpu.flag).toBe("nvidia");
    expect(plan({ ...CPU, appleSilicon: true }).gpu.flag).toBe("m-series");
  });
});

describe("a real run that fails half way", () => {
  it("a venv without pip and a model of the wrong size do not count as there", async () => {
    const repoRoot = mkdtempSync(join(tmpdir(), "music-setup-"));
    try {
      for (const file of [".tools/comfyui/.venv/pyvenv.cfg", ".tools/comfyui/ComfyUI/main.py", ".tools/comfyui/ComfyUI/models/vae/minimax_music3_dav.safetensors"]) {
        mkdirSync(dirname(join(repoRoot, file)), { recursive: true });
        writeFileSync(join(repoRoot, file), "partial");
      }
      const { existing } = await probeSetup({ repoRoot, options: { dryRun: true, acceptModelLicence: false }, env: {} });
      expect(existing).toMatchObject({ venv: false, comfyCli: false, comfyUi: true, models: { "minimax_music3_dav.safetensors": false } });
    } finally {
      rmSync(repoRoot, { recursive: true, force: true });
    }
  });

  it("a download counts only when the file has its full size", () => {
    const step = buildSetupPlan(CPU, { dryRun: false, acceptModelLicence: true }).steps.find((s) => s.id.endsWith("dav.safetensors"))!;
    expect(downloadProblem(step, () => 216_696_128)).toBeUndefined();
    expect(downloadProblem(step, () => 4096)).toContain(step.download!.dest);
    expect(downloadProblem(step, () => undefined)).toContain(step.download!.dest);
  });

  it("says to delete a ComfyUI folder whose install failed, because it would look installed", async () => {
    const runner = fakeRunner([0, 0, 1]);
    const lines: string[] = [];
    const ready = { ...CPU, python: { exe: "python3", version: "3.12.4" } };
    expect(await setup({ argv: [], env: {}, log: (line) => lines.push(line), probe: async () => ready, run: runner.run })).toBe(1);
    expect(lines.at(-1)).toMatch(/delete \/home\/radio\/\.tools\/comfyui\/ComfyUI/i);
  });
});

describe("parseSetupArgs", () => {
  it.each(["npm_config_dryrun", "npm_config_dryRun", "npm_config_dry", "NPM_CONFIG_DRY_RUN"])("takes %s, a misspelling npm passes on, as a dry run", async (name) => {
    expect(parseSetupArgs([], { [name]: "true" })).toMatchObject({ ok: true, options: { dryRun: true } });
  });

  it.each([
    ["an unknown flag, such as a misspelt --dry-run", ["--dryrun"], {}],
    ["an unknown GPU", ["--gpu=intel"], {}],
    ["a flag without its value", ["--dir"], {}],
    ["a value npm lost", [], { npm_config_gpu: "true" }],
  ])("refuses %s, so nothing is installed", async (_name, argv, env) => {
    expect(parseSetupArgs(argv, env).ok).toBe(false);
    const r = await run(NVIDIA, argv, env as Record<string, string>);
    expect(r).toMatchObject({ code: 1, steps: [] });
  });
});
