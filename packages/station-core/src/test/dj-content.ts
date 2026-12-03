// Loads the legacy station's DJ content for example tests (test-only helper; uses node:fs). The content is the frozen
// copy in fixtures/legacy-station/ (content/**, with the station's voice rules in content/dj/voice-rules.md), never a
// live app's, so re-theming a station changes no test (station-template task 10.2; Req 17.5). The persona config
// (display name, tone, style rules, maxWords, voices) lives in the fixture's station.config.ts, and each persona file
// holds only its lines, so the personas come from the createStation merge of the two (station-template task 9.4).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { personaJson } from "../lib/config/persona-merge";
import { parseBlockConfig, parseLicenseManifest, parsePlaylist } from "../lib/scheduler/load-inputs";
import { indexManifest } from "../lib/licenses/index-manifest";
import { buildContentRules, parseBannedTerms } from "../lib/dj/content-rules";
import { parsePersona } from "../lib/dj/persona";
import type { Persona } from "../lib/dj/types";
import { LEGACY_FIXTURE_DIR, LEGACY_STATION_CONFIG } from "./legacy-station";

/**
 * The legacy station's folder: its content/ and public/audio/ as a station folder has them. Found from the fixture's own
 * file rather than from process.cwd(), so it is the same folder wherever Vitest starts.
 */
export const ROOT = LEGACY_FIXTURE_DIR;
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
