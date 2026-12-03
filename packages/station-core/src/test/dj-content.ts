// Loads the committed DJ content for example tests (test-only helper; uses node:fs).
// The content still belongs to the root app (content/**, with the station's voice rules in content/dj/voice-rules.md)
// until station-template task 10 re-points this helper at the legacy fixture. The persona config (display name, tone,
// style rules, maxWords, voices) lives in the legacy fixture config, and each persona file holds only its lines, so the
// personas come from the createStation merge of the two (station-template task 9.4).
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { findWorkspaceRoot } from "../../scripts/station-arg";
import { personaJson } from "../lib/config/persona-merge";
import { parseBlockConfig, parseLicenseManifest, parsePlaylist } from "../lib/scheduler/load-inputs";
import { indexManifest } from "../lib/licenses/index-manifest";
import { buildContentRules, parseBannedTerms } from "../lib/dj/content-rules";
import { parsePersona } from "../lib/dj/persona";
import type { Persona } from "../lib/dj/types";
import { LEGACY_STATION_CONFIG } from "./legacy-station";

// The walk up to the workspace root is shared with the generation scripts, which load their env files from there.
export { findWorkspaceRoot, type ReadText } from "../../scripts/station-arg";

/**
 * The repository root, found from this file rather than from process.cwd(), so the helper reads the same files
 * when Vitest starts in the repo root (`npm test`) and when it starts in a member's folder (`npm test -w`).
 */
export const ROOT = findWorkspaceRoot(dirname(fileURLToPath(import.meta.url)));
export const readJson = (rel: string): unknown => JSON.parse(readFileSync(join(ROOT, rel), "utf8"));

const LEGACY = LEGACY_STATION_CONFIG;
/** The station's voice rules (Req 7.2): content/dj/voice-rules.md, the body of the DJ voice steering. */
export const VOICE_RULES_PATH = `${LEGACY.contentDir}/dj/voice-rules.md`;
/** The persona files, one per persona of the legacy config: content/personas/<id>.json. */
export const PERSONA_FILES = LEGACY.personas.map((p) => `${LEGACY.contentDir}/${p.linesFile}`);

/**
 * A persona file as it read before the split (station-template task 9.4): the persona's part of the legacy config
 * merged with the file's lines, for the block the persona hosts, through the merge createStation runs.
 */
export function personaFileJson(file: string): Record<string, unknown> {
  const persona = LEGACY.personas.find((p) => `${LEGACY.contentDir}/${p.linesFile}` === file);
  if (!persona) throw new Error(`${file} is not a persona file of the legacy station (${PERSONA_FILES.join(", ")})`);
  const block = LEGACY.blocks.find((b) => b.personaId === persona.id);
  if (!block) throw new Error(`no block of the legacy station hosts ${persona.id}`);
  return personaJson(persona, readJson(file), block.id);
}

export function committedContent() {
  const personas: Persona[] = PERSONA_FILES.map((f) => {
    const r = parsePersona(f, personaFileJson(f), ["piper", "cloudflare"]);
    if (!r.ok) throw new Error(r.errors.map((e) => e.message).join("\n"));
    return r.persona;
  });
  const banned = parseBannedTerms(readJson("content/personas/banned-terms.json"));
  if (!banned.ok) throw new Error(banned.errors.join("\n"));
  const rules = buildContentRules(readFileSync(join(ROOT, VOICE_RULES_PATH), "utf8"), banned.value, LEGACY.identity.name);
  const blockConfig = parseBlockConfig(readJson("content/schedule/block-config.json"));
  const playlist = parsePlaylist(readJson("content/schedule/playlist.json"));
  const manifest = parseLicenseManifest(readJson("content/licenses.json"));
  return { personas, rules, blockConfig, playlist, manifest, licenses: indexManifest(manifest) };
}
