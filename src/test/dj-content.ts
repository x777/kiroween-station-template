// Loads the committed DJ content for example tests (test-only helper; uses node:fs).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseBlockConfig, parseLicenseManifest, parsePlaylist } from "@/lib/scheduler/load-inputs";
import { indexManifest } from "@/lib/licenses/index-manifest";
import { buildContentRules, parseBannedTerms } from "@/lib/dj/content-rules";
import { parsePersona } from "@/lib/dj/persona";
import type { Persona } from "@/lib/dj/types";

/** Vitest runs from the repository root. */
export const ROOT = process.cwd();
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
