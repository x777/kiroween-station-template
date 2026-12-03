// station-template tasks 1.4 and 10.9 (Req 1.5, 2.4): every purity block of eslint.config.mjs lists both an app's src/
// and packages/station-core/src/, so its rules hold wherever the code sits, and the app alias @/* fails anywhere under
// packages/station-core/. Lints sample text against the real config; no file is written.
import { ESLint } from "eslint";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const CORE = "packages/station-core/";
const APP = "apps/godwoken-air/";

let eslint: ESLint;
beforeAll(() => {
  eslint = new ESLint({ cwd: ROOT });
});

/** The rule ids of the errors (not warnings) ESLint reports for `code` at `filePath`. */
async function errorRules(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).filter((m) => m.severity === 2).map((m) => m.ruleId ?? "(parse error)");
}

// Each row breaks one purity rule; the same text must fail at an app's path and at the core's.
const PURITY_CASES: [string, string, string][] = [
  ["lib/clock/a.ts", 'import React from "react";\nexport { React };', "no-restricted-imports"],
  ["lib/radio/a.ts", "export const width = window.innerWidth;", "no-restricted-globals"],
  ["lib/dj/a.ts", 'import { readFileSync } from "node:fs";\nexport { readFileSync };', "no-restricted-imports"],
  ["lib/providers/llm/types.ts", 'import { spawn } from "node:child_process";\nexport { spawn };', "no-restricted-imports"],
  ["lib/requests/a.ts", 'import { createHash } from "node:crypto";\nexport { createHash };', "no-restricted-imports"],
  ["lib/requests/a.ts", 'import { createLlmProvider } from "../providers/llm/factory";\nexport { createLlmProvider };', "no-restricted-imports"],
  ["lib/requests/server/a.ts", 'import { createTtsProvider } from "../../providers/tts/factory";\nexport { createTtsProvider };', "no-restricted-imports"],
  ["components/radio/a.ts", 'import { MockTtsProvider } from "../../lib/providers/tts/mock";\nexport { MockTtsProvider };', "no-restricted-imports"],
];

const ALIAS_IMPORT = 'import { hashSeed } from "@/lib/scheduler/prng";\nexport { hashSeed };';
const ALIAS_RULE = "@typescript-eslint/no-restricted-imports";

describe("eslint.config.mjs follows code into packages/station-core", () => {
  for (const [path, code, rule] of PURITY_CASES) {
    it(`${rule} fails ${path} in ${APP}src/ and in ${CORE}src/: ${code.split("\n")[0]}`, async () => {
      expect(await errorRules(`${APP}src/${path}`, code)).toContain(rule);
      expect(await errorRules(`${CORE}src/${path}`, code)).toContain(rule);
    });
  }

  it("the app alias @/* fails anywhere under packages/station-core and stays allowed in an app", async () => {
    for (const path of ["src/lib/scheduler/a.ts", "src/components/radio/a.tsx", "src/test/a.ts", "scripts/a.ts", "vitest.config.mts", "scripts/b.mjs"]) {
      expect(await errorRules(`${CORE}${path}`, ALIAS_IMPORT), `${CORE}${path}`).toContain(ALIAS_RULE);
    }
    expect(await errorRules(`${APP}src/lib/scheduler/a.ts`, ALIAS_IMPORT)).toEqual([]);
  });

  it("the alias ban and a purity rule both report on one core file", async () => {
    const code = 'import { readFileSync } from "node:fs";\nimport { hashSeed } from "@/lib/scheduler/prng";\nexport { readFileSync, hashSeed };';
    expect(await errorRules(`${CORE}src/lib/dj/a.ts`, code)).toEqual(expect.arrayContaining(["no-restricted-imports", ALIAS_RULE]));
  });

  it("relative imports between core modules pass", async () => {
    expect(await errorRules(`${CORE}src/lib/requests/a.ts`, 'import { catalogTracks } from "../dj/catalog";\nexport { catalogTracks };')).toEqual([]);
    expect(await errorRules(`${CORE}src/components/radio/a.ts`, 'import { speechStartAt } from "../../lib/dj/speech-offset";\nexport { speechStartAt };')).toEqual([]);
  });

  // station-template task 4.3 (Req 2.4, 8.4): lib/requests/server, the Request_API's server context, alone may import
  // node:crypto and read process.env; files and providers stay banned there.
  it("node:crypto and process.env pass only under lib/requests/server, in an app and in the core", async () => {
    const crypto = 'import { createHmac } from "node:crypto";\nexport { createHmac };';
    const env = "export const salt = process.env.REQUESTS_HASH_SALT;";
    for (const root of [`${APP}src/`, `${CORE}src/`]) {
      expect(await errorRules(`${root}lib/requests/server/crypto-port.ts`, crypto), root).toEqual([]);
      expect(await errorRules(`${root}lib/requests/server/handlers.ts`, env), root).toEqual([]);
      for (const path of ["lib/requests/a.ts", "lib/requests/testing/a.ts", "lib/requests/server.ts"]) {
        expect(await errorRules(`${root}${path}`, crypto), `${root}${path}`).toContain("no-restricted-imports");
        expect(await errorRules(`${root}${path}`, env), `${root}${path}`).toContain("no-restricted-properties");
      }
      expect(await errorRules(`${root}lib/requests/server/a.ts`, 'import { readFileSync } from "node:fs";\nexport { readFileSync };')).toContain("no-restricted-imports");
      expect(await errorRules(`${root}lib/requests/server/a.ts`, 'import React from "react";\nexport { React };')).toContain("no-restricted-imports");
    }
  });
});
