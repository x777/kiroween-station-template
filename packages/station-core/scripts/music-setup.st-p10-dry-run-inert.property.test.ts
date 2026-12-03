// Feature: station-template, Property 10: Setup dry-run is inert
// For all probe results and option combinations with dry-run set (via argv or npm_config_dry_run), running the setup
// with an injected StepRunner never calls the runner, downloads nothing and writes no file, and the printed plan lists
// every step in run order. Every function that could start a process or change a file is replaced with a recorder.
import fc from "fast-check";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildSetupPlan, parseSetupArgs, setup, type SetupProbe } from "./music-setup";
import { fakeRunner, gpuFlag, setupDir, setupProbe } from "./testing/setup-arbitraries";

const { touched, guard, WRITES } = vi.hoisted(() => {
  const WRITES = /^(write|append|mkdir|rm|unlink|rename|copy|cp|create|open|link|symlink|truncate|chmod|chown|utimes)/;
  const touched: string[] = [];
  /** The module with each function that `pattern` names replaced by a recorder that throws. */
  const guard = <T extends object>(name: string, module: T, pattern: RegExp): T => {
    const wrapped = Object.fromEntries(
      Object.entries(module).map(([key, value]) => [
        key,
        typeof value === "function" && pattern.test(key)
          ? () => {
              touched.push(`${name}.${key}`);
              throw new Error(`${name}.${key} must not run in a dry run`);
            }
          : value,
      ]),
    ) as T;
    return { ...wrapped, default: wrapped };
  };
  return { touched, guard, WRITES };
});
vi.mock("node:fs", async (original) => guard("fs", await original<typeof import("node:fs")>(), WRITES));
vi.mock("node:fs/promises", async (original) => guard("fs/promises", await original<typeof import("node:fs/promises")>(), WRITES));
vi.mock("node:child_process", async (original) => guard("child_process", await original<typeof import("node:child_process")>(), /^(spawn|exec|fork)/));

const fetches = vi.fn();
beforeEach(() => {
  touched.length = 0;
  fetches.mockClear();
  vi.stubGlobal("fetch", fetches);
});

/** The flag in each form a shell may pass it. */
const dryRun = () =>
  fc.constantFrom(
    { argv: ["--dry-run"], env: {} },
    { argv: ["--dry-run=true"], env: {} },
    { argv: [] as string[], env: { npm_config_dry_run: "true" } as Record<string, string> },
  );

async function dry(argv: string[], env: Record<string, string>, probe?: SetupProbe) {
  const runner = fakeRunner();
  const lines: string[] = [];
  const code = await setup({ argv, env, log: (line) => lines.push(line), run: runner.run, ...(probe ? { probe: async () => probe } : {}) });
  return { code, steps: runner.steps, text: lines.join("\n") };
}

describe("music:setup --dry-run", () => {
  it("Property 10: is inert and prints every step in run order", async () => {
    await fc.assert(
      fc.asyncProperty(setupProbe(), dryRun(), fc.boolean(), fc.option(gpuFlag()), fc.option(setupDir()), async (probe, flag, accept, gpu, dir) => {
        const argv = [...flag.argv, ...(accept ? ["--accept-model-licence"] : []), ...(gpu ? [`--gpu=${gpu}`] : []), ...(dir ? [`--dir=${dir}`] : [])];
        const r = await dry(argv, flag.env, probe);
        expect(r.code).toBe(0);
        expect(r.steps).toEqual([]);
        expect(touched).toEqual([]);
        expect(fetches).not.toHaveBeenCalled();

        const args = parseSetupArgs(argv, flag.env);
        if (!args.ok) throw new Error(args.problem);
        const ids = buildSetupPlan(probe, args.options).steps.map((s) => s.id);
        const printed = [...r.text.matchAll(/^\d+\. (\S+):? /gm)].map((m) => m[1]!.replace(/:$/, ""));
        expect(printed).toEqual(ids);
        expect(ids.map((id) => id.split(":")[0])).toEqual(["python", "venv", "comfy-cli", "comfyui", "node", "model", "model", "model", "env"]);
      }),
      { numRuns: 200 },
    );
  });

  it("looks at this machine without starting a process", async () => {
    const dir = join(tmpdir(), "no-comfyui-here");
    const r = await dry(["--dry-run", `--dir=${dir}`], { PATH: process.env.PATH ?? "" });
    expect(r).toMatchObject({ code: 0, steps: [] });
    expect(r.text).toContain(dir);
    expect(touched).toEqual([]);
  });
});
