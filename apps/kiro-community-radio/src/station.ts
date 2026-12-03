// The one place this app hands its station to the core: station.config.ts and the committed content/ folder go through
// createStation, which validates the config, checks the content files against it and parses them. The content is
// imported as JSON, so it is bundled with the app and the server and every client compute the same Schedule. This module
// runs createStation once at import, so an invalid config or broken content stops the dev server and the build with its
// Field_Path errors before any page renders.
import { createStation, type Station } from "@station/core/config";
import config from "../station.config";
import segments from "../content/dj-segments/manifest.json";
import kiroTips from "../content/dj/lines/kiro-tips.json";
import shoutOuts from "../content/dj/lines/shout-outs.json";
import licenses from "../content/licenses.json";
import bannedTerms from "../content/personas/banned-terms.json";
import dayHost from "../content/personas/day-host.lines.json";
import nightHost from "../content/personas/night-host.lines.json";
import voices from "../content/personas/voices.json";
import moderation from "../content/requests/moderation.json";
import playlist from "../content/schedule/playlist.json";

export const station: Station = createStation({
  config,
  content: {
    // Each persona's lines file (personas[].linesFile), keyed by persona id.
    personaLines: { "day-host": dayHost, "night-host": nightHost },
    bannedTerms,
    voices,
    moderation,
    playlist,
    licenses,
    segments,
    // The lines files of segmentTypes[].linesFile, keyed by that path.
    lines: { "dj/lines/kiro-tips.json": kiroTips, "dj/lines/shout-outs.json": shoutOuts },
  },
});
