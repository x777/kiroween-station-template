// The radio's content, built from a station's committed JSON so client and server compute the same Schedule
// (Req 12.2). Pure: the station app imports its own JSON and hands it in, so the core never reads a station's files
// (station-template Req 1.8, 2.4). Mirrors the request handlers' content but keeps only what the radio needs.
import { parsePersona } from "../dj/persona";
import { indexManifest } from "../licenses/index-manifest";
import { parseBlockConfig, parseLicenseManifest, parsePlaylist, parseSegmentManifest } from "../scheduler/load-inputs";
import type { ProgramContext } from "./program";

export interface RadioContent {
  program: ProgramContext;
  /** personaId → fictional display name, read from the station's persona files. */
  personaNames: Readonly<Record<string, string>>;
}

/** The raw, already-imported JSON of one station's content folder. */
export interface RadioContentInputs {
  /** The scheduler seed: same date, seed and inputs give the same Schedule. */
  seed: string | number;
  /** content/licenses.json */
  licenses: unknown;
  /** content/dj-segments/manifest.json */
  segments: unknown;
  /** content/schedule/block-config.json */
  blockConfig: unknown;
  /** content/schedule/playlist.json */
  playlist: unknown;
  /** Each persona file as [content-relative path, JSON]; the path names the file in parse errors. */
  personas: ReadonlyArray<readonly [file: string, json: unknown]>;
}

/** Parse a station's content into the radio's program and persona names. Throws when the content is broken. */
export function radioContentFrom(inputs: RadioContentInputs): RadioContent {
  const personaNames: Record<string, string> = {};
  for (const [file, json] of inputs.personas) {
    const r = parsePersona(file, json, []);
    if (!r.ok) throw new Error(r.errors.map((e) => e.message).join("\n"));
    personaNames[r.persona.personaId] = r.persona.displayName;
  }
  const manifest = parseLicenseManifest(inputs.licenses);
  const blockConfig = parseBlockConfig(inputs.blockConfig);
  const playlist = parsePlaylist(inputs.playlist);
  const licenses = indexManifest(manifest);
  return {
    program: {
      base: { seed: inputs.seed, playlist, manifest, segments: parseSegmentManifest(inputs.segments), blockConfig },
      overlay: { licenses, blockConfig, playlist },
      resolve: { licenses, blockConfig },
    },
    personaNames: Object.freeze(personaNames),
  };
}
