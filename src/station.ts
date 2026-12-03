// The one place this app hands its station to the core (station-template task 9.2; Req 2.3, 4.3): station.config.ts
// and the committed content/ folder go through createStation, which validates the config, checks the content files
// against it and parses them. The content is imported as JSON, so it is bundled with the app and the server and every
// client compute the same Schedule (retro-radio-ui Req 12.2). This module runs createStation once at import, so an
// invalid config or broken content stops the dev server and the build with its Field_Path errors before any page
// renders. The core never imports a station's files (Req 1.8).
import { createStation, type Station } from "@station/core/config";
import config from "../station.config";
import segments from "../content/dj-segments/manifest.json";
import licenses from "../content/licenses.json";
import bannedTerms from "../content/personas/banned-terms.json";
import eveningHost from "../content/personas/evening-host.json";
import lateNightHost from "../content/personas/late-night-host.json";
import voices from "../content/personas/voices.json";
import moderation from "../content/requests/moderation.json";
import blockConfig from "../content/schedule/block-config.json";
import playlist from "../content/schedule/playlist.json";

/** Godwoken Air: its config, programme, personas, skin and Request_API content. */
export const station: Station = createStation({
  config,
  content: {
    // Each persona's lines file (personas[].linesFile), keyed by persona id.
    personaLines: { "evening-host": eveningHost, "late-night-host": lateNightHost },
    bannedTerms,
    voices,
    moderation,
    playlist,
    // The legacy two-block schedule file, which blocks[] of the config mirrors; the scheduler runs it normalised.
    blockConfig,
    licenses,
    segments,
    lines: {},
  },
});
