// The root station as createStation takes it, for the config tests (test-only helper; reads files through
// dj-content's readJson). The config is the legacy fixture config, which the root app's station.config.ts equals
// (src/station.test.ts); the content is the root app's content/ folder until station-template task 10 re-points the
// helpers at the fixture's frozen copy.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { StationConfig, StationContent } from "../lib/config/schema";
import { ROOT, VOICE_RULES_PATH, readJson } from "./dj-content";
import { LEGACY_STATION_CONFIG, legacyStationConfig } from "./legacy-station";

/** A valid StationConfig for the root station. A new object on every call, so a test may change it freely. */
export function rootStationConfig(): StationConfig {
  return legacyStationConfig();
}

/**
 * The root station's content as an app hands it to createStation, without the legacy block-config.json, so
 * createStation runs the config's grid. Each persona's lines file comes from the file its config names.
 */
export function rootStationContent(): StationContent {
  const { contentDir, personas, requests } = LEGACY_STATION_CONFIG;
  const content = (rel: string) => readJson(`${contentDir}/${rel}`);
  return {
    personaLines: Object.fromEntries(personas.map((p) => [p.id, content(p.linesFile)])),
    bannedTerms: content("personas/banned-terms.json"),
    voices: content("personas/voices.json"),
    moderation: content(requests.moderationFile),
    voiceRules: readFileSync(join(ROOT, VOICE_RULES_PATH), "utf8"),
    playlist: content("schedule/playlist.json"),
    licenses: content("licenses.json"),
    segments: content("dj-segments/manifest.json"),
    lines: {},
  };
}
