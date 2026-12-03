// Loads the root station's committed radio content for example tests (test-only helper; reads files through
// dj-content's readJson). It still reads the root app's content/ until station-template task 10 re-points it at the
// legacy fixture.
import { radioContentFrom, type RadioContent } from "../lib/radio/content";
import { STATION_SEED } from "../lib/scheduler/constants";
import { PERSONA_FILES, readJson } from "./dj-content";

let cached: RadioContent | undefined;

/** The radio content the root app builds from the same files (src/station-content.ts), parsed once. */
export function loadRadioContent(): RadioContent {
  cached ??= radioContentFrom({
    seed: STATION_SEED,
    licenses: readJson("content/licenses.json"),
    segments: readJson("content/dj-segments/manifest.json"),
    blockConfig: readJson("content/schedule/block-config.json"),
    playlist: readJson("content/schedule/playlist.json"),
    personas: PERSONA_FILES.map((file) => [file, readJson(file)] as const),
  });
  return cached;
}
