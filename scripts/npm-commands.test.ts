// Every `npm run <name>` the scripts print, the core names or the guides show must exist, in the root package or in
// every app (station-template task 10.8 renamed the generation commands).
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = (file: string) => readFileSync(join(ROOT, file), "utf8");
const scriptsOf = (file: string) => Object.keys((JSON.parse(read(file)) as { scripts: Record<string, string> }).scripts);
const sourcesIn = (dir: string) =>
  readdirSync(join(ROOT, dir), { recursive: true, encoding: "utf8" })
    .map((file) => `${dir}/${file.replaceAll("\\", "/")}`)
    .filter((file) => /\.(ts|tsx|mjs)$/.test(file) && !/\.test\.ts$|\/test\/|\/testing\//.test(file));

/** The baseline test of music-generate wants the old name, so its hint mentions it as the command that was replaced. */
const REPLACED = 'this replaced "npm run dj:generate"';

it("names only npm scripts that exist", () => {
  const apps = readdirSync(join(ROOT, "apps")).map((app) => scriptsOf(`apps/${app}/package.json`));
  // "npm run x" stands for any script.
  const known = new Set(["x", ...scriptsOf("package.json"), ...apps[0]!.filter((name) => apps.every((scripts) => scripts.includes(name)))]);
  const files = ["README.md", "docs/05-MAKE-YOUR-OWN-STATION.md", ...sourcesIn("packages/station-core/scripts"), ...sourcesIn("packages/station-core/src"), ...sourcesIn("scripts")];
  const named = files.flatMap((file) => [...read(file).replaceAll(REPLACED, "").matchAll(/npm run ([a-z][\w-]*(?::[\w-]+)*)/g)].map((m) => ({ file, name: m[1]! })));
  expect(named.length).toBeGreaterThan(10);
  expect(named.filter(({ name }) => !known.has(name))).toEqual([]);
});
