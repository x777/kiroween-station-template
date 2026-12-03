// Probes and runners for the music:setup property tests (station-template tasks 13.13, 13.14). Nothing here touches the
// machine: a probe is plain data and a runner only records the steps it is given.
import fc from "fast-check";
import { MODEL_FILES, type GpuFlag, type SetupProbe, type SetupStep, type StepRunner } from "../music-setup";

const ROOTS = { win32: "C:\\radio", linux: "/home/radio", darwin: "/Users/radio" } as const;

/** Any machine: each system, with or without Python, a GPU and parts of an earlier setup. */
export const setupProbe = (): fc.Arbitrary<SetupProbe> =>
  fc.constantFrom("win32", "linux", "darwin").chain((platform) =>
    fc.record(
      {
        repoRoot: fc.constant(ROOTS[platform as keyof typeof ROOTS]),
        platform: fc.constant<string>(platform),
        python: fc.record({ exe: fc.constantFrom("python", "/usr/bin/python3"), version: fc.constantFrom(undefined, "2.7.18", "3.9.1", "3.10.0", "3.12.4") }),
        nvidia: fc.boolean(),
        appleSilicon: fc.boolean(),
        existing: fc.record({
          venv: fc.boolean(),
          comfyCli: fc.boolean(),
          comfyUi: fc.boolean(),
          models: fc.record(Object.fromEntries(MODEL_FILES.map((m) => [m.file, fc.boolean()]))),
        }),
      },
      { requiredKeys: ["repoRoot", "platform", "nvidia", "appleSilicon", "existing"] },
    ),
  );

export const gpuFlag = () => fc.constantFrom<GpuFlag>("nvidia", "amd", "m-series", "cpu");
/** Folders that are allowed (under .tools/ or outside the repository) and one that is not (apps/). */
export const setupDir = () => fc.constantFrom(".tools/comfyui/ComfyUI", ".tools/other", "../elsewhere", "apps/comfy");

/** Records every step; a step answers the next exit code, and 0 after the last one. */
export function fakeRunner(exitCodes: readonly number[] = []): { run: StepRunner; steps: SetupStep[] } {
  const steps: SetupStep[] = [];
  return { steps, run: async (step) => ({ exitCode: exitCodes[steps.push(step) - 1] ?? 0 }) };
}
