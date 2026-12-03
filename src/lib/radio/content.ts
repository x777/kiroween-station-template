// Committed content for the radio, imported as JSON so client and server compute the same Schedule
// (Req 12.2). Mirrors app/api/requests/_lib/content.ts but loads only what the radio needs.
import { parsePersona } from "@station/core/lib/dj/persona";
import { indexManifest } from "@station/core/lib/licenses/index-manifest";
import { STATION_SEED } from "@station/core/lib/scheduler/constants";
import { parseBlockConfig, parseLicenseManifest, parsePlaylist, parseSegmentManifest } from "@station/core/lib/scheduler/load-inputs";
import licensesJson from "../../../content/licenses.json";
import segmentsJson from "../../../content/dj-segments/manifest.json";
import eveningJson from "../../../content/personas/evening-host.json";
import lateNightJson from "../../../content/personas/late-night-host.json";
import blockConfigJson from "../../../content/schedule/block-config.json";
import playlistJson from "../../../content/schedule/playlist.json";
import type { ProgramContext } from "./program";

export interface RadioContent {
  program: ProgramContext;
  /** personaId → fictional display name, read from content/personas. */
  personaNames: Readonly<Record<string, string>>;
}

const PERSONA_FILES: ReadonlyArray<readonly [string, unknown]> = [
  ["content/personas/evening-host.json", eveningJson],
  ["content/personas/late-night-host.json", lateNightJson],
];

let cached: RadioContent | undefined;

/** Parse the committed content once. Throws only if committed content is broken (covered by tests). */
export function loadRadioContent(): RadioContent {
  if (cached) return cached;
  const personaNames: Record<string, string> = {};
  for (const [file, json] of PERSONA_FILES) {
    const r = parsePersona(file, json, []);
    if (!r.ok) throw new Error(r.errors.map((e) => e.message).join("\n"));
    personaNames[r.persona.personaId] = r.persona.displayName;
  }
  const manifest = parseLicenseManifest(licensesJson);
  const blockConfig = parseBlockConfig(blockConfigJson);
  const playlist = parsePlaylist(playlistJson);
  const licenses = indexManifest(manifest);
  cached = {
    program: {
      base: { seed: STATION_SEED, playlist, manifest, segments: parseSegmentManifest(segmentsJson), blockConfig },
      overlay: { licenses, blockConfig, playlist },
      resolve: { licenses, blockConfig },
    },
    personaNames: Object.freeze(personaNames),
  };
  return cached;
}
