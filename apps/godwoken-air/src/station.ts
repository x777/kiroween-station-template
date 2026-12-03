// The one place this app hands its station to the core: station.config.ts and the committed content/ folder go through
// createStation, which validates the config, checks the content files against it and parses them. The content is
// imported as JSON, so it is bundled with the app and the server and every client compute the same Schedule. This module
// runs createStation once at import, so an invalid config or broken content stops the dev server and the build with its
// Field_Path errors before any page renders.
import { createStation, type Station } from "@station/core/config";
import config from "../station.config";
import segments from "../content/dj-segments/manifest.json";
import historyNotes from "../content/dj/lines/history-notes.json";
import licenses from "../content/licenses.json";
import lasstUnsErfreuen from "../content/music/procedural/lasst-uns-erfreuen.json";
import oldHundredth from "../content/music/procedural/old-hundredth.json";
import stAnne from "../content/music/procedural/st-anne.json";
import bannedTerms from "../content/personas/banned-terms.json";
import hostess from "../content/personas/hostess.lines.json";
import staffAnnouncer from "../content/personas/staff-announcer.lines.json";
import vigilKeeper from "../content/personas/vigil-keeper.lines.json";
import voices from "../content/personas/voices.json";
import moderation from "../content/requests/moderation.json";
import playlist from "../content/schedule/playlist.json";

export const station: Station = createStation({
  config,
  content: {
    // Each persona's lines file (personas[].linesFile), keyed by persona id.
    personaLines: { "staff-announcer": staffAnnouncer, hostess, "vigil-keeper": vigilKeeper },
    bannedTerms,
    voices,
    moderation,
    playlist,
    licenses,
    segments,
    // The lines files of segmentTypes[].linesFile, keyed by that path.
    lines: { "dj/lines/history-notes.json": historyNotes },
    // The tune files of music.procedural, keyed by tuneFile.
    tunes: {
      "music/procedural/old-hundredth.json": oldHundredth,
      "music/procedural/lasst-uns-erfreuen.json": lasstUnsErfreuen,
      "music/procedural/st-anne.json": stAnne,
    },
  },
});
