// station-template task 13.10 (Req 10.4, 10.9, 10.10, 10.11, 18.5): generate:music starts ComfyUI only when it has to
// and stops only what it started. The process port is a fake: no test starts a process or reaches the network.
import { describe, expect, it } from "vitest";
import { comfyCommand, detectInstall, planComfyLifecycle, stepEnv, withComfyUi, type ComfyInstall, type ComfyProcessPort, type StartedComfy } from "./comfy-process";

const URL_9001 = "http://127.0.0.1:9001";
const INSTALL: ComfyInstall = { kind: "main-py", root: "/opt/ComfyUI", python: "/opt/ComfyUI/venv/bin/python" };
const HANDLE: StartedComfy = { kind: "child", pid: 4242 };

interface FakeOptions {
  /** Answers of successive probes; the last one repeats. */
  reachable: boolean[];
  install?: ComfyInstall;
  startError?: string;
  stopError?: string;
}

function fakePort({ reachable, install = INSTALL, startError, stopError }: FakeOptions) {
  const calls: string[] = [];
  const stopped: StartedComfy[] = [];
  let probes = 0;
  const port: ComfyProcessPort = {
    probe: async (url) => {
      calls.push(`probe ${url}`);
      return reachable[Math.min(probes++, reachable.length - 1)]!;
    },
    detect: async (path) => {
      calls.push(`detect ${path}`);
      return path === "/nowhere" ? undefined : install;
    },
    start: async (_install, portNumber) => {
      calls.push(`start ${portNumber}`);
      if (startError) throw new Error(startError);
      return HANDLE;
    },
    stop: async (started) => {
      calls.push("stop");
      stopped.push(started);
      if (stopError) throw new Error(stopError);
    },
  };
  return { port, calls, stopped, count: (name: string) => calls.filter((c) => c.startsWith(name)).length };
}

/** Runs withComfyUi on a clock that only sleep moves. */
async function run(
  fake: ReturnType<typeof fakePort>,
  options: { generation?: "comfyui" | "mock" | "none"; installPath?: string; url?: string } = {},
  render: (generation: "comfyui" | "mock") => Promise<number> = async () => 0,
) {
  const logs: string[] = [];
  const rendered: string[] = [];
  let now = 0;
  let interrupt: (() => Promise<void>) | undefined;
  let released = false;
  const code = withComfyUi(
    {
      generation: options.generation ?? "comfyui",
      url: options.url ?? URL_9001,
      installPath: options.installPath,
      logFile: ".cache/music/comfyui.log",
      port: fake.port,
      log: (line) => logs.push(line),
      now: () => now,
      sleep: async (ms) => void (now += ms),
      onInterrupt: (stop) => {
        interrupt = stop;
        return () => void (released = true);
      },
    },
    (generation) => {
      rendered.push(generation);
      return render(generation);
    },
  );
  return { code: await code, logs, rendered, elapsed: now, interrupt, released };
}

describe("planComfyLifecycle", () => {
  it.each([
    ["comfyui", true, undefined, "use-running"],
    ["comfyui", true, "/opt/ComfyUI", "use-running"],
    ["comfyui", false, "/opt/ComfyUI", "start-and-stop"],
    ["comfyui", false, undefined, "mock-with-hint"],
    ["comfyui", false, "  ", "mock-with-hint"],
    ["none", false, "/opt/ComfyUI", "none"],
    ["mock", true, "/opt/ComfyUI", "none"],
  ] as const)("%s, reachable %s, install path %s: %s", (generation, reachable, installPath, expected) => {
    expect(planComfyLifecycle({ generation, reachable, installPath })).toBe(expected);
  });
});

describe("withComfyUi", () => {
  it("use-running renders through the running ComfyUI and neither starts nor stops one", async () => {
    const fake = fakePort({ reachable: [true] });
    expect(await run(fake, { installPath: "/opt/ComfyUI" })).toMatchObject({ code: 0, rendered: ["comfyui"] });
    expect(fake.calls).toEqual([`probe ${URL_9001}`]);
  });

  it("start-and-stop starts ComfyUI on the URL's port, waits, renders and stops its own handle", async () => {
    const fake = fakePort({ reachable: [false, false, false, true] });
    const r = await run(fake, { installPath: "/opt/ComfyUI" });
    expect(r).toMatchObject({ code: 0, rendered: ["comfyui"], elapsed: 6_000, released: true });
    expect(fake.calls.filter((c) => !c.startsWith("probe"))).toEqual(["detect /opt/ComfyUI", "start 9001", "stop"]);
    expect(fake.stopped).toEqual([HANDLE]);
  });

  it("start-and-stop stops its own handle when rendering throws", async () => {
    const fake = fakePort({ reachable: [false, true] });
    const failing = run(fake, { installPath: "/opt/ComfyUI" }, async () => Promise.reject(new Error("render failed")));
    await expect(failing).rejects.toThrow("render failed");
    expect(fake.stopped).toEqual([HANDLE]);
  });

  it("an interrupt during the render stops ComfyUI, and the end of the run does not stop it again", async () => {
    const fake = fakePort({ reachable: [false, true] });
    let stop: (() => Promise<void>) | undefined;
    const code = await withComfyUi(
      {
        generation: "comfyui",
        url: URL_9001,
        installPath: "/opt/ComfyUI",
        logFile: "comfyui.log",
        port: fake.port,
        log: () => {},
        now: () => 0,
        sleep: async () => {},
        onInterrupt: (s) => {
          stop = s;
          return () => {};
        },
      },
      async () => {
        await stop!();
        expect(fake.stopped).toEqual([HANDLE]);
        return 0;
      },
    );
    expect(code).toBe(0);
    expect(fake.count("stop")).toBe(1);
  });

  it("a ComfyUI that never answers is stopped after 180 s, and nothing renders", async () => {
    const fake = fakePort({ reachable: [false] });
    const r = await run(fake, { installPath: "/opt/ComfyUI" });
    expect(r).toMatchObject({ code: 1, rendered: [], elapsed: 180_000 });
    expect(fake.stopped).toEqual([HANDLE]);
    expect(r.logs.join("\n")).toContain(".cache/music/comfyui.log");
  });

  it("a start failure prints the log path and stops nothing it did not start", async () => {
    const fake = fakePort({ reachable: [false], startError: "spawn ENOENT" });
    const r = await run(fake, { installPath: "/opt/ComfyUI" });
    expect(r).toMatchObject({ code: 1, rendered: [] });
    expect(fake.count("stop")).toBe(0);
    expect(r.logs.join("\n")).toMatch(/spawn ENOENT[\s\S]*\.cache\/music\/comfyui\.log/);
  });

  it("an install path without ComfyUI stops the run and names the path", async () => {
    const fake = fakePort({ reachable: [false] });
    const r = await run(fake, { installPath: "/nowhere" });
    expect(r).toMatchObject({ code: 1, rendered: [] });
    expect(fake.count("start")).toBe(0);
    expect(r.logs.join("\n")).toContain("/nowhere");
  });

  it.each(["http://[::1]:8188", "https://127.0.0.1:8188"])("cannot start ComfyUI at %s, and says so at once", async (url) => {
    const fake = fakePort({ reachable: [false] });
    const r = await run(fake, { installPath: "/opt/ComfyUI", url });
    expect(r).toMatchObject({ code: 1, rendered: [], elapsed: 0 });
    expect(fake.count("start")).toBe(0);
    expect(r.logs.join("\n")).toContain("http://127.0.0.1:8188");
  });

  it("a failed stop is a warning and keeps the result of the render", async () => {
    const fake = fakePort({ reachable: [false, true], stopError: "no such process" });
    const r = await run(fake, { installPath: "/opt/ComfyUI" });
    expect(r.code).toBe(0);
    expect(r.logs.filter((l) => l.startsWith("Warning:"))).toEqual([expect.stringContaining("no such process")]);
  });

  it("mock-with-hint says how to start ComfyUI, warns once with the address and renders on the mock", async () => {
    const fake = fakePort({ reachable: [false] });
    const r = await run(fake);
    expect(r).toMatchObject({ code: 0, rendered: ["mock"] });
    expect(fake.calls).toEqual([`probe ${URL_9001}`]);
    expect(r.logs.filter((l) => l.startsWith("Warning:"))).toEqual([expect.stringContaining(URL_9001)]);
    expect(r.logs.join("\n")).toContain("npm run music:setup");
    expect(r.logs.join("\n")).toContain("COMFYUI_INSTALL_PATH");
  });

  it.each(["none", "mock"] as const)("generation %s never probes", async (generation) => {
    const fake = fakePort({ reachable: [true] });
    expect(await run(fake, { generation, installPath: "/opt/ComfyUI" })).toMatchObject({ code: 0, rendered: ["mock"] });
    expect(fake.calls).toEqual([]);
  });
});

describe("detectInstall", () => {
  const on = (platform: string, files: string[], path: string, setupVenv = "/repo/.tools/comfyui/.venv") =>
    detectInstall(path, { platform, setupVenv, exists: (file) => files.includes(file) });

  it("a comfy executable in the install's own venv is a comfy-cli workspace", () => {
    expect(on("linux", ["/c/main.py", "/c/.venv/bin/comfy"], "/c")).toEqual({ kind: "comfy-cli", workspace: "/c", comfy: "/c/.venv/bin/comfy" });
  });
  it("the portable build runs on its embedded Python, from either of its folders", () => {
    const files = ["C:\\portable\\ComfyUI\\main.py", "C:\\portable\\python_embeded\\python.exe"];
    const expected = { kind: "main-py", root: "C:\\portable\\ComfyUI", python: "C:\\portable\\python_embeded\\python.exe" };
    expect(on("win32", files, "C:\\portable")).toEqual(expected);
    expect(on("win32", files, "C:\\portable\\ComfyUI")).toEqual(expected);
  });
  it("a git install runs on its venv", () => {
    expect(on("linux", ["/c/main.py", "/c/venv/bin/python"], "/c")).toEqual({ kind: "main-py", root: "/c", python: "/c/venv/bin/python" });
  });
  it("an install without its own Python uses the comfy that music:setup installed", () => {
    const comfy = "/repo/.tools/comfyui/.venv/bin/comfy";
    expect(on("linux", ["/repo/.tools/comfyui/ComfyUI/main.py", comfy], "/repo/.tools/comfyui/ComfyUI")).toEqual({
      kind: "comfy-cli",
      workspace: "/repo/.tools/comfyui/ComfyUI",
      comfy,
    });
  });
  it("else Python comes from PATH, and a folder without main.py is no install", () => {
    expect(on("win32", ["C:\\c\\main.py"], "C:\\c")).toEqual({ kind: "main-py", root: "C:\\c", python: "python" });
    expect(on("linux", ["/c/.venv/bin/comfy"], "/c")).toBeUndefined();
  });
});

describe("comfy commands", () => {
  it("name the workspace, never prompt and stay on this machine", () => {
    const c = comfyCommand({ comfy: "/v/bin/comfy", workspace: "/c", port: 9001, platform: "linux" }, ["stop"]);
    expect(c).toEqual({
      exe: "/v/bin/comfy",
      args: ["--skip-prompt", "--workspace", "/c", "--where", "local", "stop"],
      env: { COMFY_WHERE: "local", DO_NOT_TRACK: "1", COMFY_NO_TELEMETRY: "1", COMFY_LOCAL_URL: "http://127.0.0.1:9001", VIRTUAL_ENV: "/v", PATH: "/v/bin" },
    });
  });
  it("put the venv in front of the machine's PATH, whatever its case", () => {
    expect(stepEnv({ Path: "C:\\Windows", HOME: "x" }, { PATH: "C:\\v\\Scripts", DO_NOT_TRACK: "1" }, "win32")).toEqual({
      Path: "C:\\v\\Scripts;C:\\Windows",
      HOME: "x",
      DO_NOT_TRACK: "1",
    });
    expect(stepEnv({}, { PATH: "/v/bin" }, "linux")).toEqual({ PATH: "/v/bin" });
  });
});
