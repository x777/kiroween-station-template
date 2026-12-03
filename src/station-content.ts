// The root station's committed content for the radio, imported as JSON so it is bundled with the app and client and
// server compute the same Schedule (retro-radio-ui Req 12.2). The core's radioContentFrom parses it; the core never
// imports a station's files (station-template Req 1.8). Station-template task 9 replaces this module with src/station.ts.
import { radioContentFrom, type RadioContent } from "@station/core/lib/radio/content";
import { STATION_SEED } from "@station/core/lib/scheduler/constants";
import segmentsJson from "../content/dj-segments/manifest.json";
import licensesJson from "../content/licenses.json";
import eveningJson from "../content/personas/evening-host.json";
import lateNightJson from "../content/personas/late-night-host.json";
import blockConfigJson from "../content/schedule/block-config.json";
import playlistJson from "../content/schedule/playlist.json";

let cached: RadioContent | undefined;

/** Parse the committed content once. Throws only if committed content is broken (covered by tests). */
export function loadRadioContent(): RadioContent {
  cached ??= radioContentFrom({
    seed: STATION_SEED,
    licenses: licensesJson,
    segments: segmentsJson,
    blockConfig: blockConfigJson,
    playlist: playlistJson,
    personas: [
      ["content/personas/evening-host.json", eveningJson],
      ["content/personas/late-night-host.json", lateNightJson],
    ],
  });
  return cached;
}
