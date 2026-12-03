// Feature: station-template, Property 11: Model licence gate
// For all non-dry runs without the --accept-model-licence acknowledgement (with a fake StepRunner), the plan stops
// before the model steps and no model:* download step is ever executed.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { buildSetupPlan, parseSetupArgs, setup } from "./music-setup";
import { fakeRunner, gpuFlag, setupDir, setupProbe } from "./testing/setup-arbitraries";

describe("music:setup without --accept-model-licence", () => {
  it("Property 11: stops before the model steps and never downloads a model", async () => {
    // Refusals, and values that are not an acknowledgement.
    const notAccepted = fc.constantFrom<{ argv: string[]; env: Record<string, string> }>(
      { argv: [], env: {} },
      { argv: ["--accept-model-licence=false"], env: {} },
      { argv: ["--accept-model-licence="], env: {} },
      { argv: [], env: { npm_config_accept_model_licence: "" } },
      { argv: [], env: { npm_config_accept_model_licence: "false" } },
    );
    await fc.assert(
      fc.asyncProperty(
        setupProbe(),
        notAccepted,
        fc.option(gpuFlag()),
        fc.option(setupDir()),
        fc.array(fc.constantFrom(0, 0, 0, 1), { maxLength: 9 }),
        async (probe, { argv: refusal, env }, gpu, dir, exitCodes) => {
          const argv = [...refusal, ...(gpu ? [`--gpu=${gpu}`] : []), ...(dir ? [`--dir=${dir}`] : [])];
          const runner = fakeRunner(exitCodes);
          const code = await setup({ argv, env, log: () => {}, probe: async () => probe, run: runner.run });
          expect(code).toBe(1);
          expect(runner.steps.filter((s) => s.id.startsWith("model:"))).toEqual([]);

          const args = parseSetupArgs(argv, env);
          if (!args.ok) throw new Error(args.problem);
          const plan = buildSetupPlan(probe, args.options);
          const ids = plan.steps.map((s) => s.id);
          expect(plan.stop).toBeDefined();
          expect(ids.indexOf(plan.stop!.beforeStepId)).toBeGreaterThanOrEqual(0);
          expect(ids.indexOf(plan.stop!.beforeStepId)).toBeLessThanOrEqual(ids.findIndex((id) => id.startsWith("model:")));
        },
      ),
      { numRuns: 200 },
    );
  });

  it("the acknowledgement is what opens the gate: with it, all three model steps run", async () => {
    const probe = {
      repoRoot: "/home/radio",
      platform: "linux",
      python: { exe: "/usr/bin/python3", version: "3.12.4" },
      nvidia: true,
      appleSilicon: false,
      existing: { venv: false, comfyCli: false, comfyUi: false, models: {} },
    };
    const runner = fakeRunner();
    expect(await setup({ argv: ["--accept-model-licence"], env: {}, log: () => {}, probe: async () => probe, run: runner.run })).toBe(0);
    expect(runner.steps.map((s) => s.id.split(":")[0])).toEqual(["venv", "comfy-cli", "comfyui", "model", "model", "model"]);
  });
});
