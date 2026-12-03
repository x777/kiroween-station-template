// Loads the root station's committed radio content for example tests (test-only helper; reads files through
// dj-content's readJson). It still reads the root app's content/ until station-template task 10 re-points it at the
// legacy fixture. It builds the programme from the legacy block-config.json as the two-block radio did, so it stays an
// independent reference for the programme createStation builds; the seed and the persona fields come from the legacy
// fixture config (station-template tasks 9.4 and 9.6).
import { radioContentFrom, type RadioContent } from "../lib/radio/content";
import { PERSONA_FILES, personaFileJson, readJson } from "./dj-content";
import { LEGACY_DIAL, LEGACY_STATION_CONFIG, STATION_NAME, STATION_SEED } from "./legacy-station";

let cached: RadioContent | undefined;

/** The radio content of the root station's files, parsed once. */
export function loadRadioContent(): RadioContent {
  cached ??= radioContentFrom({
    seed: STATION_SEED,
    licenses: readJson("content/licenses.json"),
    segments: readJson("content/dj-segments/manifest.json"),
    blockConfig: readJson("content/schedule/block-config.json"),
    playlist: readJson("content/schedule/playlist.json"),
    personas: PERSONA_FILES.map((file) => [file, personaFileJson(file)] as const),
    dial: LEGACY_DIAL,
    dialUnit: LEGACY_STATION_CONFIG.skin.copy.labels.dialUnit,
    stationName: STATION_NAME,
  });
  return cached;
}
