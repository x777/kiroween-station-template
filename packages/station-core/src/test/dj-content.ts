// Loads the committed DJ content for example tests (test-only helper; uses node:fs).
// The content still belongs to the root app (content/**, and .kiro/steering/dj-voice.md as the voice rules) until
// station-template tasks 9 and 10 move the voice rules into content/ and re-point this helper at the legacy fixture.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { findWorkspaceRoot } from "../../scripts/station-arg";
import { parseBlockConfig, parseLicenseManifest, parsePlaylist } from "../lib/scheduler/load-inputs";
import { indexManifest } from "../lib/licenses/index-manifest";
import { buildContentRules, parseBannedTerms } from "../lib/dj/content-rules";
import { parsePersona } from "../lib/dj/persona";
import type { Persona } from "../lib/dj/types";

// The walk up to the workspace root is shared with the generation scripts, which load their env files from there.
export { findWorkspaceRoot, type ReadText } from "../../scripts/station-arg";

/**
 * The repository root, found from this file rather than from process.cwd(), so the helper reads the same files
 * when Vitest starts in the repo root (`npm test`) and when it starts in a member's folder (`npm test -w`).
 */
export const ROOT = findWorkspaceRoot(dirname(fileURLToPath(import.meta.url)));
export const readJson = (rel: string): unknown => JSON.parse(readFileSync(join(ROOT, rel), "utf8"));
export const PERSONA_FILES = ["content/personas/evening-host.json", "content/personas/late-night-host.json"];

export function committedContent() {
  const personas: Persona[] = PERSONA_FILES.map((f) => {
    const r = parsePersona(f, readJson(f), ["piper", "cloudflare"]);
    if (!r.ok) throw new Error(r.errors.map((e) => e.message).join("\n"));
    return r.persona;
  });
  const banned = parseBannedTerms(readJson("content/personas/banned-terms.json"));
  if (!banned.ok) throw new Error(banned.errors.join("\n"));
  const rules = buildContentRules(readFileSync(join(ROOT, ".kiro/steering/dj-voice.md"), "utf8"), banned.value);
  const blockConfig = parseBlockConfig(readJson("content/schedule/block-config.json"));
  const playlist = parsePlaylist(readJson("content/schedule/playlist.json"));
  const manifest = parseLicenseManifest(readJson("content/licenses.json"));
  return { personas, rules, blockConfig, playlist, manifest, licenses: indexManifest(manifest) };
}
