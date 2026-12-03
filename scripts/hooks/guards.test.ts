import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  GUARD_SCAN_FOLDERS,
  LEGACY_FIXTURE,
  PROVIDER_FACTORY_FILES,
  checkAppIsolation,
  checkDjPurity,
  checkEnvVars,
  checkGitignoreHidesTools,
  checkGitignoreKeepsKiro,
  checkLicenses,
  checkNeutrality,
  checkProviderConstruction,
  checkRadioPurity,
  checkRequestApiImports,
  checkRequestEnv,
  checkRequestPurity,
  checkRuntimeImports,
  checkUiProviderImports,
  guardScanFolders,
  isIgnored,
  sourcePath,
  stationFolders,
} from "./guards.mjs";

const cc0Music = {
  file: "public/audio/music/a.mp3",
  kind: "music",
  title: "A",
  license: "CC0-1.0",
  sourceUrl: "https://example.org/a",
  allowed: true,
};

describe("checkLicenses", () => {
  it("passes when every media file has an allowed CC0 row", () => {
    expect(checkLicenses(["public/audio/music/a.mp3"], { assets: [cc0Music] })).toEqual([]);
  });

  it("flags a media file with no manifest row", () => {
    const problems = checkLicenses(["public/audio/music/b.mp3"], { assets: [cc0Music] });
    expect(problems.join("\n")).toContain("public/audio/music/b.mp3: no row");
  });

  it("rejects non-CC0 music", () => {
    const problems = checkLicenses(["public/audio/music/a.mp3"], {
      assets: [{ ...cc0Music, license: "CC-BY-4.0" }],
    });
    expect(problems.join("\n")).toContain("not allowed for kind");
  });

  it("requires a generator for generated DJ audio", () => {
    const problems = checkLicenses(["public/audio/dj/s1.wav"], {
      assets: [{ file: "public/audio/dj/s1.wav", kind: "dj", license: "generated", allowed: true }],
    });
    expect(problems.join("\n")).toContain("generator");
  });

  it("property: any unlisted media file is always reported", () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[a-z0-9-]{1,12}$/), (name) => {
        const file = `public/audio/music/${name}-unlisted.ogg`;
        const problems = checkLicenses([file], { assets: [cc0Music] });
        return problems.some((p) => p.startsWith(file));
      }),
    );
  });
});

describe("gitignore .kiro guard", () => {
  it("accepts the project .gitignore patterns", () => {
    const gi = ["node_modules", ".next", ".env", ".env.local", "kiro-logs/", "out", "coverage"].join("\n");
    expect(checkGitignoreKeepsKiro(gi)).toEqual([]);
  });

  it.each([".kiro", ".kiro/", "/.kiro/hooks", ".kiro/**", ".*", "**/steering/"])(
    "flags pattern %s",
    (pattern) => {
      expect(checkGitignoreKeepsKiro(`node_modules\n${pattern}\n`).length).toBeGreaterThan(0);
    },
  );

  it("honours negation (last match wins)", () => {
    expect(isIgnored(".*\n!.kiro\n", ".kiro")).toBe(false);
  });
});

describe("ai-dj-tts guards", () => {
  const f = (path: string, text: string) => ({ path, text });

  it("checkDjPurity: passes pure DJ code, flags fs, React and browser globals", () => {
    expect(checkDjPurity([f("src/lib/dj/a.ts", 'import { x } from "@/lib/scheduler/prng";\n// window.alert is only a comment\n')])).toEqual([]);
    expect(checkDjPurity([f("src/lib/dj/a.ts", 'import { readFileSync } from "node:fs";')]).join()).toContain("node:fs");
    expect(checkDjPurity([f("src/lib/providers/llm/types.ts", 'import React from "react";')]).join()).toContain("react");
    expect(checkDjPurity([f("src/lib/dj/b.ts", "const s = window.speechSynthesis;")]).join()).toContain("window");
    expect(checkDjPurity([f("src/lib/providers/tts/piper.ts", 'import { spawn } from "node:child_process";')])).toEqual([]);
  });

  it("checkUiProviderImports: UI may use src/lib but not providers", () => {
    expect(checkUiProviderImports([f("src/components/radio/x.ts", 'import { speechStartAt } from "@/lib/dj/speech-offset";')])).toEqual([]);
    expect(checkUiProviderImports([f("app/page.tsx", 'import { createLlmProvider } from "@/lib/providers/llm/factory";')]).length).toBe(1);
    expect(checkUiProviderImports([f("src/components/a.ts", 'import x from "../../lib/providers/tts/mock";')]).length).toBe(1);
  });

  it("checkProviderConstruction: only the factories construct providers", () => {
    expect(checkProviderConstruction([f("src/lib/providers/llm/factory.ts", "return new GroqLlmProvider(cfg);")])).toEqual([]);
    expect(checkProviderConstruction([f("src/lib/providers/llm/mock.test.ts", "new MockLlmProvider()")])).toEqual([]);
    expect(checkProviderConstruction([f("scripts/dj-generate.ts", "const tts = new PiperTtsProvider(cfg);")]).length).toBe(1);
  });

  it("checkEnvVars: every env read is in .env.example and providers use no NEXT_PUBLIC_", () => {
    const example = "LLM_PROVIDER=mock\nGROQ_API_KEY=\n";
    expect(checkEnvVars([f("src/lib/providers/llm/factory.ts", 'env.LLM_PROVIDER; const req = ["GROQ_API_KEY"];')], example)).toEqual([]);
    expect(checkEnvVars([f("scripts/x.ts", "process.env.SECRET_THING")], example).join()).toContain("SECRET_THING");
    expect(checkEnvVars([f("src/lib/providers/llm/factory.ts", 'const k = ["GROQ_MODEL"];')], example).join()).toContain("GROQ_MODEL");
    expect(checkEnvVars([f("src/lib/providers/llm/x.ts", "env.NEXT_PUBLIC_GROQ_KEY")], "NEXT_PUBLIC_GROQ_KEY=\n").join()).toContain("NEXT_PUBLIC_");
  });
});

describe("listener-requests guards", () => {
  const f = (path: string, text: string) => ({ path, text });

  it("checkRequestPurity: passes pure request code, flags crypto, fs, React, Next.js, providers and browser globals", () => {
    expect(checkRequestPurity([f("src/lib/requests/a.ts", 'import { catalogTracks } from "@/lib/dj/catalog";\nimport type { Schedule } from "@/lib/scheduler/types";')])).toEqual([]);
    for (const spec of ["node:crypto", "crypto", "node:fs", "react", "next/server", "@/lib/providers/llm/factory"]) {
      expect(checkRequestPurity([f("src/lib/requests/a.ts", `import x from "${spec}";`)]).join()).toContain(spec);
    }
    expect(checkRequestPurity([f("src/lib/requests/b.ts", "const s = localStorage.getItem('t');")]).join()).toContain("localStorage");
    // The route handlers may use node:crypto.
    expect(checkRequestPurity([f("app/api/requests/_lib/crypto-port.ts", 'import { createHmac } from "node:crypto";')])).toEqual([]);
  });

  it("checkRequestApiImports: the Request_API may use src/lib/requests but no provider", () => {
    expect(checkRequestApiImports([f("app/api/requests/route.ts", 'import { submitRequest } from "@/lib/requests/submit";')])).toEqual([]);
    expect(checkRequestApiImports([f("app/api/requests/[id]/route.ts", 'import { createTtsProvider } from "@/lib/providers/tts/factory";')]).length).toBe(1);
  });

  it("checkRequestEnv: both variables are listed and no NEXT_PUBLIC_ name is used", () => {
    const example = "REQUESTS_HASH_SALT=\nREQUEST_STORE=memory\n";
    expect(checkRequestEnv([f("app/api/requests/_lib/context.ts", "env.REQUESTS_HASH_SALT")], example)).toEqual([]);
    expect(checkRequestEnv([], "REQUEST_STORE=memory\n").join()).toContain("REQUESTS_HASH_SALT");
    expect(checkRequestEnv([f("src/lib/requests/x.ts", "process.env.NEXT_PUBLIC_REQUESTS_HASH_SALT")], example).join()).toContain("NEXT_PUBLIC_");
  });
});
describe("retro-radio-ui guards", () => {
  const f = (path: string, text: string) => ({ path, text });

  it("checkRadioPurity: passes a clean Radio_Model file", () => {
    expect(checkRadioPurity([f("src/lib/radio/dial.ts", 'import { DEAD_AIR_BOUND_MS } from "@/lib/scheduler/constants";\n// window.alert in a comment is fine\nexport const x = 1;')])).toEqual([]);
  });

  it("checkRadioPurity: flags React, Next.js, fs, providers and browser globals", () => {
    for (const spec of ["react", "next/navigation", "node:fs", "@/lib/providers/llm/factory"]) {
      expect(checkRadioPurity([f("src/lib/radio/a.ts", `import x from "${spec}";`)]).join()).toContain(spec);
    }
    for (const code of ["const w = window.innerWidth;", "localStorage.getItem('k');", "fetch('/api/time');", "crypto.getRandomValues(b);", "new Audio('x');"]) {
      expect(checkRadioPurity([f("src/lib/radio/b.ts", code)]).length).toBe(1);
    }
    // The session layer in src/components/radio may use browser APIs.
    expect(checkRadioPurity([f("src/components/radio/browser-ports.ts", "window.localStorage.getItem('k');")])).toEqual([]);
  });

  it("checkUiProviderImports covers src/components/radio and app/page.tsx", () => {
    expect(checkUiProviderImports([f("src/components/radio/station-session.ts", 'import { createTtsProvider } from "@/lib/providers/tts/factory";')]).length).toBe(1);
    expect(checkUiProviderImports([f("app/page.tsx", 'import { programAt } from "@/lib/radio/program";')])).toEqual([]);
  });
});

// station-template task 1.5 (Req 1.4, 2.4): tasks 2 to 6 move src/lib/** and src/components/** into
// packages/station-core with relative imports, and task 5 moves the generation scripts, so every guard must
// read the core's copy of a folder the way it reads the root app's copy.
describe("station-template: guards read the root app and packages/station-core alike", () => {
  const f = (path: string, text: string) => ({ path, text });
  const CORE = "packages/station-core/";

  it("scans both homes of the moved code", () => {
    expect(GUARD_SCAN_FOLDERS.dj).toEqual(expect.arrayContaining(["src", "app", "scripts", `${CORE}src`, `${CORE}scripts`]));
    expect(GUARD_SCAN_FOLDERS.requests).toEqual(expect.arrayContaining(["src", "app", `${CORE}src`]));
    expect(GUARD_SCAN_FOLDERS.radio).toEqual(expect.arrayContaining(["src", `${CORE}src`]));
    expect(GUARD_SCAN_FOLDERS.license).toEqual(["public/audio"]);
  });

  it("sourcePath strips either source root and leaves other paths out", () => {
    expect(sourcePath("src/lib/dj/persona.ts")).toBe("lib/dj/persona.ts");
    expect(sourcePath(`${CORE}src/lib/dj/persona.ts`)).toBe("lib/dj/persona.ts");
    expect(sourcePath("app/page.tsx")).toBeUndefined();
    expect(sourcePath(`${CORE}scripts/dj-generate.ts`)).toBeUndefined();
  });

  it("the purity checks flag the same imports and globals in the core's lib", () => {
    expect(checkDjPurity([f(`${CORE}src/lib/dj/a.ts`, 'import { readFileSync } from "node:fs";')]).join()).toContain("node:fs");
    expect(checkDjPurity([f(`${CORE}src/lib/music/a.ts`, "const s = window.speechSynthesis;")]).join()).toContain("window");
    expect(checkDjPurity([f(`${CORE}src/lib/providers/llm/types.ts`, 'import React from "react";')]).join()).toContain("react");
    expect(checkDjPurity([f(`${CORE}src/lib/providers/tts/piper.ts`, 'import { spawn } from "node:child_process";')])).toEqual([]);
    for (const spec of ["node:crypto", "node:fs", "react", "next/server"]) {
      expect(checkRequestPurity([f(`${CORE}src/lib/requests/a.ts`, `import x from "${spec}";`)]).join()).toContain(spec);
    }
    expect(checkRadioPurity([f(`${CORE}src/lib/radio/a.ts`, "localStorage.getItem('k');")]).length).toBe(1);
    expect(checkRadioPurity([f(`${CORE}src/lib/radio/a.ts`, 'import { DEAD_AIR_BOUND_MS } from "../scheduler/constants";')])).toEqual([]);
  });

  it("a relative import of the providers from inside the core's lib is a provider import", () => {
    for (const spec of ["../providers/llm/factory", "../../providers/tts/mock", "./providers/music/factory", "../providers"]) {
      expect(checkRequestPurity([f(`${CORE}src/lib/requests/server/a.ts`, `import x from "${spec}";`)]).join()).toContain(spec);
      expect(checkRadioPurity([f(`${CORE}src/lib/radio/a.ts`, `import x from "${spec}";`)]).join()).toContain(spec);
    }
    expect(checkRequestPurity([f(`${CORE}src/lib/requests/a.ts`, 'import { catalogTracks } from "../dj/catalog";')])).toEqual([]);
  });

  it("the UI and Request_API checks catch providers through @station/core and from the core's components", () => {
    expect(checkUiProviderImports([f(`${CORE}src/components/radio/a.ts`, 'import x from "../../lib/providers/tts/mock";')]).length).toBe(1);
    expect(checkUiProviderImports([f("app/page.tsx", 'import { createLlmProvider } from "@station/core/lib/providers/llm/factory";')]).length).toBe(1);
    expect(checkUiProviderImports([f(`${CORE}src/components/radio/b.ts`, 'import { speechStartAt } from "../../lib/dj/speech-offset";')])).toEqual([]);
    expect(checkRequestApiImports([f("app/api/requests/route.ts", 'import x from "@station/core/lib/providers/tts/factory";')]).length).toBe(1);
    expect(checkRequestApiImports([f("app/api/requests/route.ts", 'import { submitRequest } from "@station/core/lib/requests/submit";')])).toEqual([]);
  });

  it("the core's factories, tests, testing/ helpers and src/test/ are exempt like their root copies", () => {
    expect(PROVIDER_FACTORY_FILES).toEqual(expect.arrayContaining(["src/lib/providers/llm/factory.ts", `${CORE}src/lib/providers/llm/factory.ts`]));
    expect(checkProviderConstruction([f(`${CORE}src/lib/providers/tts/factory.ts`, "return new PiperTtsProvider(cfg);")])).toEqual([]);
    expect(checkProviderConstruction([f(`${CORE}src/test/dj-content.ts`, "new MockLlmProvider()")])).toEqual([]);
    expect(checkProviderConstruction([f(`${CORE}src/lib/dj/generate.test.ts`, "new MockLlmProvider()")])).toEqual([]);
    expect(checkProviderConstruction([f(`${CORE}src/lib/dj/generate.ts`, "new MockLlmProvider()")]).length).toBe(1);
    expect(checkProviderConstruction([f(`${CORE}scripts/dj-generate.ts`, "const tts = new PiperTtsProvider(cfg);")]).length).toBe(1);
    expect(checkRadioPurity([f(`${CORE}src/lib/radio/testing/fakes.ts`, "window.alert('x');")])).toEqual([]);
  });

  it("checkEnvVars and checkRequestEnv read the core's providers, scripts and request code", () => {
    const example = "LLM_PROVIDER=mock\nREQUESTS_HASH_SALT=\nREQUEST_STORE=memory\n";
    expect(checkEnvVars([f(`${CORE}scripts/dj-generate.ts`, "process.env.SECRET_THING")], example).join()).toContain("SECRET_THING");
    expect(checkEnvVars([f(`${CORE}src/lib/providers/llm/factory.ts`, 'const k = ["GROQ_MODEL"];')], example).join()).toContain("GROQ_MODEL");
    expect(checkEnvVars([f(`${CORE}src/lib/providers/llm/x.ts`, "env.NEXT_PUBLIC_GROQ_KEY")], "NEXT_PUBLIC_GROQ_KEY=\n").join()).toContain("NEXT_PUBLIC_");
    expect(checkEnvVars([f(`${CORE}scripts/dj-generate.test.ts`, "process.env.SECRET_THING")], example)).toEqual([]);
    expect(checkRequestEnv([f(`${CORE}src/lib/requests/x.ts`, "process.env.NEXT_PUBLIC_REQUESTS_HASH_SALT")], example).join()).toContain("NEXT_PUBLIC_");
  });

  // station-template task 4.3 (Req 2.4, 8.4): the route context moved into lib/requests/server, which alone may hash
  // with node:crypto and read process.env; files and providers stay banned there too.
  it("node:crypto and process.env pass only under lib/requests/server, in either home", () => {
    for (const root of ["src/", `${CORE}src/`]) {
      const server = `${root}lib/requests/server/crypto-port.ts`;
      expect(checkRequestPurity([f(server, 'import { createHmac, randomBytes } from "node:crypto";\nconst env = deps.env ?? process.env;')])).toEqual([]);
      expect(checkRequestPurity([f(`${root}lib/requests/server/deep/a.ts`, 'import { createHash } from "crypto";')])).toEqual([]);
      for (const path of [`${root}lib/requests/a.ts`, `${root}lib/requests/testing/a.ts`, `${root}lib/requests/server.ts`, `${root}lib/requests/serverless/a.ts`]) {
        for (const spec of ["node:crypto", "crypto"]) {
          expect(checkRequestPurity([f(path, `import { createHmac } from "${spec}";`)]).join(), `${spec} in ${path}`).toContain(`"${spec}"`);
        }
        expect(checkRequestPurity([f(path, "const salt = process.env.REQUESTS_HASH_SALT;")]).join(), path).toContain("process.env");
        expect(checkRequestPurity([f(path, "// process.env stays with the server context\nconst salt = env.REQUESTS_HASH_SALT;")]), path).toEqual([]);
      }
      for (const spec of ["node:fs", "fs/promises", "node:child_process", "react", "next/server", "../../providers/tts/factory", "@station/core/lib/providers/llm/factory"]) {
        expect(checkRequestPurity([f(server, `import x from "${spec}";`)]).join(), `${spec} in ${server}`).toContain(spec);
      }
      expect(checkRequestPurity([f(server, "localStorage.getItem('salt');")]).join()).toContain("localStorage");
    }
  });
});

// station-template task 10.10 (Req 12.1, 13.5): every station is an app folder, so each guard reads apps/<app>/ paths by
// the rules of the folder inside the app, and each station's media is checked against its own manifest.
describe("station-template: guards read every app", () => {
  const f = (path: string, text: string) => ({ path, text });
  const APP = "apps/some-station/";

  it("scans each app's own folders, and the license guard each station folder", () => {
    const scan = guardScanFolders(["one", "two"]);
    expect(scan.dj).toEqual(expect.arrayContaining(["apps/one/src", "apps/one/app", "apps/two/src", "apps/two/app", "packages/station-core/src"]));
    expect(scan.radio).toEqual(expect.arrayContaining(["apps/one/src", "apps/two/src"]));
    expect(stationFolders(["one"])).toEqual(["", "apps/one/", LEGACY_FIXTURE]);
    expect(scan.license).toEqual(["public/audio", "apps/one/public/audio", "apps/two/public/audio", `${LEGACY_FIXTURE}public/audio`]);
  });

  it("applies the UI, Request_API, purity and env checks inside an app", () => {
    expect(sourcePath(`${APP}src/lib/dj/a.ts`)).toBe("lib/dj/a.ts");
    expect(checkDjPurity([f(`${APP}src/lib/dj/a.ts`, 'import { readFileSync } from "node:fs";')]).join()).toContain("node:fs");
    for (const path of [`${APP}app/page.tsx`, `${APP}src/station.ts`]) expect(checkUiProviderImports([f(path, 'import x from "@station/core/lib/providers/llm/factory";')]).length, path).toBe(1);
    expect(checkRequestApiImports([f(`${APP}app/api/requests/route.ts`, 'import x from "@station/core/lib/providers/tts/factory";')]).length).toBe(1);
    expect(checkProviderConstruction([f(`${APP}src/station.ts`, "new MockLlmProvider()")]).length).toBe(1);
    const example = "REQUESTS_HASH_SALT=\nREQUEST_STORE=memory\n";
    expect(checkRequestEnv([f(`${APP}app/api/requests/a.ts`, "process.env.NEXT_PUBLIC_X")], example).join()).toContain("NEXT_PUBLIC_");
  });
});

// station-template tasks 14.7 to 14.9 (Req 1.4, 2.1, 2.2, 11.5, 13.1, 13.3, 13.5).
describe("station-template: the core stays neutral and the apps stay apart", () => {
  const f = (path: string, text: string) => ({ path, text });
  const CORE = "packages/station-core/src/";
  const stations = [{ app: "one", literals: { strings: ["Night Owl", "~/owl", "day-host"], numbers: [1110] } }];
  const hits = (path: string, text: string) => checkNeutrality([f(path, text)], stations);

  it("checkNeutrality names the file, the line, the literal and its app, comments included", () => {
    expect(hits(`${CORE}lib/a.ts`, "const x = 1;\n// the Night Owl show\n")).toEqual([`${CORE}lib/a.ts:2: holds "Night Owl", which belongs to apps/one`]);
    for (const text of ["night-owl:", "NIGHT_OWL", "nightOwl", '"day host"', "dayHost", "~/owl", "const dial = 1110;"]) expect(hits(`${CORE}lib/a.ts`, text), text).toHaveLength(1);
    expect(hits(`${CORE}components/radio/a.css`, ".night-owl {}")).toHaveLength(1);
  });

  it("checkNeutrality matches whole words and numbers, and short words in their exact case", () => {
    for (const text of ["nightowls", "today-hosting", "~/OWL", "11100", "x1110", "3.1110", "1110.5"]) expect(hits(`${CORE}lib/a.ts`, text), text).toEqual([]);
  });

  it("checkNeutrality skips tests, test helpers and everything outside the core, and wants each app's literals", () => {
    for (const path of [`${CORE}lib/a.test.ts`, `${CORE}lib/dj/testing/a.ts`, `${CORE}test/legacy-station.ts`, "apps/one/station.config.ts", "README.md"]) expect(hits(path, "Night Owl"), path).toEqual([]);
    expect(checkNeutrality([], [{ app: "two", literals: undefined }]).join()).toContain("npm run station:literals");
  });

  it("checkAppIsolation: a relative import stays inside its app", () => {
    const from = (spec: string) => checkAppIsolation([f("apps/one/src/station.ts", `import x from "${spec}";`)]);
    for (const spec of ["../station.config", "./a", "@/station", "@station/core/config", "react"]) expect(from(spec), spec).toEqual([]);
    for (const spec of ["../../two/station.config", "../../../packages/station-core/src/lib/config", "../../one-more/x"]) expect(from(spec), spec).toHaveLength(1);
  });

  it("checkRuntimeImports: apps and components load no build-time module, process or test helper", () => {
    for (const spec of ["@station/core/test/skin-css", "node:child_process", "../../scripts/ollama-probe", "@station/core/lib/providers/llm/ollama-select"]) {
      expect(checkRuntimeImports([f("apps/one/app/page.tsx", `import x from "${spec}";`)]), spec).toHaveLength(1);
      expect(checkRuntimeImports([f("apps/one/app/page.test.ts", `import x from "${spec}";`)]), spec).toEqual([]);
    }
    expect(checkRuntimeImports([f(`${CORE}components/radio/a.ts`, 'import x from "node:child_process";')])).toHaveLength(1);
    expect(checkRuntimeImports([f("apps/one/app/page.tsx", 'import x from "@station/core/lib/radio/program";')])).toEqual([]);
  });

  it("checkGitignoreHidesTools: .tools/ is ignored", () => {
    expect(checkGitignoreHidesTools(".tools/\n")).toEqual([]);
    expect(checkGitignoreHidesTools("node_modules\n")).toHaveLength(1);
  });
});
