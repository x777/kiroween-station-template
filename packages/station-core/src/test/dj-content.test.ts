// station-template tasks 9.3 and 10.2 (Req 7.2, 17.5): the DJ content helper reads the frozen legacy station, with its own
// voice rules, from its fixture folder rather than from process.cwd() or a live app.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { findWorkspaceRoot, type ReadText } from "../../scripts/station-arg";
import { stripFrontMatter } from "../lib/dj/content-rules";
import { ROOT, VOICE_RULES_PATH, committedContent } from "./dj-content";

describe("dj-content reads the station's own voice rules (station-template task 9.3, Req 7.2)", () => {
  it("from content/dj/voice-rules.md, which holds no steering front matter", () => {
    const text = readFileSync(join(ROOT, VOICE_RULES_PATH), "utf8");
    expect(VOICE_RULES_PATH).toBe("content/dj/voice-rules.md");
    expect(text.startsWith("# DJ voice rules\n")).toBe(true);
    const { rules } = committedContent();
    expect(rules.voiceRules).toBe(stripFrontMatter(text));
    expect(rules.stationName).toBe("Godwoken Air");
  });
});

/** A fake file system: absolute path -> file text. */
const filesAt = (files: Record<string, string>): ReadText => (file) => files[file];

describe("the legacy station folder and the workspace root", () => {
  it("ROOT is the fixture's station folder, with its content and audio", () => {
    expect(ROOT).toBe(join(dirname(fileURLToPath(import.meta.url)), "fixtures", "legacy-station"));
    for (const rel of ["station.config.ts", "content/licenses.json", "public/audio/music"]) expect(existsSync(join(ROOT, rel)), rel).toBe(true);
  });

  it("walks up past a member's package.json and an unparsable one to the workspaces root", () => {
    const root = resolve("/repo");
    const member = join(root, "packages", "station-core");
    const read = filesAt({
      [join(root, "package.json")]: '\uFEFF{ "name": "station-template", "workspaces": ["packages/*", "apps/*"] }',
      [join(member, "package.json")]: '{ "name": "@station/core" }',
      [join(member, "src", "package.json")]: "{ not json",
    });
    expect(findWorkspaceRoot(join(member, "src", "test"), read)).toBe(root);
    expect(findWorkspaceRoot(root, read)).toBe(root);
  });

  it("names the start folder when no package.json declares workspaces", () => {
    const start = join(resolve("/repo"), "packages", "station-core", "src", "test");
    const read = filesAt({ [join(resolve("/repo"), "package.json")]: '{ "name": "no-workspaces", "workspaces": "packages/*" }' });
    expect(() => findWorkspaceRoot(start, read)).toThrow(`No package.json that declares "workspaces" at or above ${start}.`);
  });
});
