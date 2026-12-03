// station-template task 1.6 (Req 1.4, 2.4): every guard reads at least one file from each folder it covers,
// wherever that folder lives. Tasks 2 to 6 move src/lib/** and src/components/** into packages/station-core and
// task 10 moves the app into apps/, so a guard whose scan folders or path filters miss the new home would pass on
// nothing; this test walks the repository as git sees it and fails instead.
//
// The gitignore guard reads only the root .gitignore, which never moves, so it needs no row here.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { GUARD_READS, LICENSE_MANIFEST, MEDIA_FOLDER, guardScanFolders, isIgnored, isMediaFile, isScannedSource } from "./guards.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const GITIGNORE = readFileSync(join(ROOT, ".gitignore"), "utf8");

/** Every folder and file of the repository that git would see: no dot folder and nothing gitignored. */
function walkRepo(): { dirs: string[]; files: string[] } {
  const dirs: string[] = [];
  const files: string[] = [];
  const visit = (dir: string) => {
    for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
      const path = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.name.startsWith(".") || isIgnored(GITIGNORE, path)) continue;
      if (entry.isDirectory()) {
        dirs.push(path);
        visit(path);
      } else if (entry.isFile()) {
        files.push(path);
      }
    }
  };
  visit("");
  return { dirs, files };
}

const REPO = walkRepo();
/** The station apps, as run-guards.mjs finds them. */
const APPS = existsSync(join(ROOT, "apps")) ? readdirSync(join(ROOT, "apps")).filter((name) => existsSync(join(ROOT, "apps", name, "package.json"))) : [];
const GUARD_SCAN_FOLDERS = guardScanFolders(APPS);

/**
 * Where a folder lives: "lib/radio" is src/lib/radio until task 6 and packages/station-core/src/lib/radio after it. Only folders
 * that hold files of the guarded kind count, so content/dj-segments/scripts (segment-script JSON) is not a scripts home.
 */
const homesOf = (folder: string, isGuarded: (path: string) => boolean = isScannedSource) =>
  REPO.dirs.filter((d) => (d === folder || d.endsWith(`/${folder}`)) && REPO.files.some((p) => p.startsWith(`${d}/`) && isGuarded(p)));

/** The files under `home` that a guard reads when it scans `scan` and keeps the paths `reads` accepts. */
function readFrom(home: string, scan: readonly string[], reads: (path: string) => boolean, isGuarded = isScannedSource) {
  const scanned = (p: string) => scan.some((d) => p.startsWith(`${d}/`));
  return REPO.files.filter((p) => p.startsWith(`${home}/`) && isGuarded(p) && scanned(p) && reads(p));
}

type SourceGuard = keyof typeof GUARD_READS;
type Reach = { guard: SourceGuard; check: string; folders: string[] };

/** The folders each check of run-guards.mjs covers. Every home of each folder must hold a file the check reads. */
const COVERS: Reach[] = [
  { guard: "dj", check: "checkDjPurity", folders: ["lib/dj", "lib/music", "lib/providers"] },
  { guard: "dj", check: "checkUiProviderImports", folders: ["app", "components"] },
  { guard: "dj", check: "checkProviderConstruction", folders: ["lib", "components", "app", "scripts"] },
  { guard: "dj", check: "checkEnvVars", folders: ["lib/providers", "scripts"] },
  { guard: "requests", check: "checkRequestPurity", folders: ["lib/requests"] },
  { guard: "requests", check: "checkRequestApiImports", folders: ["api/requests"] },
  { guard: "requests", check: "checkRequestEnv", folders: ["lib/requests", "api/requests"] },
  { guard: "radio", check: "checkRadioPurity", folders: ["lib/radio", "lib/procedural"] },
];

/** The path filter of one check; a check named in COVERS but missing from guards.mjs fails the test. */
function readsOf(guard: SourceGuard, check: string): (path: string) => boolean {
  const reads = (GUARD_READS[guard] as Record<string, ((path: string) => boolean) | undefined>)[check];
  if (typeof reads !== "function") throw new Error(`GUARD_READS.${guard}.${check} is missing from guards.mjs`);
  return reads;
}

describe("guard reach: every guard reads files wherever the folders it covers live", () => {
  it("has a row for every check that guards.mjs declares", () => {
    const declared = Object.entries(GUARD_READS).flatMap(([guard, checks]) => Object.keys(checks).map((check) => `${guard}.${check}`));
    expect(COVERS.map((c) => `${c.guard}.${c.check}`).sort()).toEqual(declared.sort());
  });

  for (const { guard, check, folders } of COVERS) {
    it(`the ${guard} guard's ${check} reads files from ${folders.join(", ")}`, () => {
      const reads = readsOf(guard, check);
      for (const folder of folders) {
        const homes = homesOf(folder);
        expect(homes, `no folder "${folder}" in the repository; update this row if it moved or went away`).not.toEqual([]);
        for (const home of homes) {
          const read = readFrom(home, GUARD_SCAN_FOLDERS[guard], reads);
          expect(read.length, `${guard}/${check} reads no file in ${home}: add its folder to GUARD_SCAN_FOLDERS.${guard} or its prefix to the path filter`).toBeGreaterThan(0);
        }
      }
    });
  }

  it("the license guard reads media from every public/audio folder and finds the manifest beside it", () => {
    const homes = homesOf("public/audio", isMediaFile);
    expect(homes).not.toEqual([]);
    for (const home of homes) {
      const media = readFrom(home, GUARD_SCAN_FOLDERS.license, () => true, isMediaFile);
      expect(media.length, `the license guard reads no media file in ${home}`).toBeGreaterThan(0);
      const manifest = `${home.slice(0, -MEDIA_FOLDER.length)}${LICENSE_MANIFEST}`;
      expect(existsSync(join(ROOT, manifest)), `${manifest} is missing`).toBe(true);
    }
  });

  it("would fail a guard whose scan folders or path filter miss a home", () => {
    const [home] = homesOf("lib/radio");
    expect(home).toBeDefined();
    const reads = readsOf("radio", "checkRadioPurity");
    const elsewhere = GUARD_SCAN_FOLDERS.radio.filter((d) => !`${home}/`.startsWith(`${d}/`));
    expect(readFrom(home!, GUARD_SCAN_FOLDERS.radio, reads).length).toBeGreaterThan(0);
    expect(readFrom(home!, elsewhere, reads)).toEqual([]);
    expect(readFrom(home!, GUARD_SCAN_FOLDERS.radio, () => false)).toEqual([]);
  });
});
