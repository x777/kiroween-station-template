// Committed content for the Request_API, imported as JSON so it is bundled with the server build.
// The RequestContent shape belongs to the core's request handlers (@station/core/lib/requests/server/handlers).
import { buildContentRules, parseBannedTerms } from "@station/core/lib/dj/content-rules";
import { parsePersona } from "@station/core/lib/dj/persona";
import { indexManifest } from "@station/core/lib/licenses/index-manifest";
import { loadModerationRules } from "@station/core/lib/requests/moderation";
import type { RequestContent } from "@station/core/lib/requests/server/handlers";
import { STATION_SEED } from "@station/core/lib/scheduler/constants";
import { parseBlockConfig, parseLicenseManifest, parsePlaylist, parseSegmentManifest } from "@station/core/lib/scheduler/load-inputs";
import licensesJson from "../../../../content/licenses.json";
import bannedJson from "../../../../content/personas/banned-terms.json";
import eveningJson from "../../../../content/personas/evening-host.json";
import lateNightJson from "../../../../content/personas/late-night-host.json";
import moderationJson from "../../../../content/requests/moderation.json";
import segmentsJson from "../../../../content/dj-segments/manifest.json";
import blockConfigJson from "../../../../content/schedule/block-config.json";
import playlistJson from "../../../../content/schedule/playlist.json";

export type { RequestContent };

export function loadCommittedContent(): RequestContent {
  const personas = [["content/personas/evening-host.json", eveningJson], ["content/personas/late-night-host.json", lateNightJson]].map(([file, json]) => {
    const r = parsePersona(file as string, json, []);
    if (!r.ok) throw new Error(r.errors.map((e) => e.message).join("\n"));
    return r.persona;
  });
  const banned = parseBannedTerms(bannedJson);
  if (!banned.ok) throw new Error(banned.errors.join("\n"));
  const manifest = parseLicenseManifest(licensesJson);
  const blockConfig = parseBlockConfig(blockConfigJson);
  const playlist = parsePlaylist(playlistJson);
  return {
    personas,
    rules: buildContentRules("", banned.value),
    moderation: loadModerationRules(moderationJson, bannedJson),
    blockConfig,
    playlist,
    licenses: indexManifest(manifest),
    base: { seed: STATION_SEED, playlist, manifest, segments: parseSegmentManifest(segmentsJson), blockConfig },
  };
}
