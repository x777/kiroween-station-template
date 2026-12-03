// station-template task 3.3 (Req 17.4, 17.5): the DJ content helper finds the repository root by walking up from its
// own file to the package.json that declares `workspaces`, not from process.cwd(), so the core's tests read the same
// content whether Vitest starts in the repo root or in packages/station-core.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { stripFrontMatter } from "../lib/dj/content-rules";
import { ROOT, VOICE_RULES_PATH, committedContent, findWorkspaceRoot, readJson, type ReadText } from "./dj-content";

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

describe("dj-content finds the workspace root from its own file", () => {
  it("ROOT is the folder whose package.json declares the workspaces, above the core package", () => {
    expect(readJson("package.json")).toMatchObject({ workspaces: expect.arrayContaining(["packages/*", "apps/*"]) });
    expect(existsSync(join(ROOT, "packages/station-core/package.json"))).toBe(true);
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
