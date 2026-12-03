// The radio's content, built from a station's committed JSON so client and server compute the same Schedule
// (Req 12.2). Pure: the station app imports its own JSON and hands it in, so the core never reads a station's files
// (station-template Req 1.8, 2.4). Mirrors the request handlers' content but keeps only what the radio needs.
// Every word and look value the radio shows of a station comes from its config (station-template tasks 9.9 to 9.12):
// the name and tagline, each block's theme, show name and label, the skin's copy and effects, the music credit.
import type { SkinConfig, StationConfig } from "../config/schema";
import { parsePersona } from "../dj/persona";
import { indexManifest } from "../licenses/index-manifest";
import type { ProceduralRecipe } from "../procedural/types";
import { parseBlockConfig, parseLicenseManifest, parsePlaylist, parseSegmentManifest } from "../scheduler/load-inputs";
import { defaultDialUnit, dialSpecOf, type DialSpec } from "./dial";
import type { ProgramContext } from "./program";
import type { BlockThemes, ShowText } from "./theme";

/** The parts of the skin the radio reads: skin.copy (notices, guide, labels) and skin.effects. */
export interface RadioSkin {
  copy: SkinConfig["copy"];
  effects: SkinConfig["effects"];
}

/** What the radio shows of a station besides its programme, all from the station config. */
export interface RadioLook {
  /** identity.name: on the cabinet plate, in the now-playing text, and read out by the dial when locked on. */
  stationName: string;
  /** identity.tagline, under the name on the cabinet plate. */
  tagline: string;
  /** The unit the dial prints: skin.copy.labels.dialUnit (such as "kc"), else "MHz" on FM and "kHz" on AM. */
  dialUnit: string;
  /** Each block's theme (blocks[].themeName) and the default theme (identity.theme). */
  themes: BlockThemes;
  /** Each block's show name, show label and host (blocks[].name, showLabel, personaId). */
  shows: Readonly<Record<string, ShowText>>;
  skin: RadioSkin;
  /** music.creditText: the on-air credit sentence while generated music is in the manifest. */
  creditText: string;
}

export interface RadioContent extends RadioLook {
  program: ProgramContext;
  /** personaId → fictional display name, read from the station's persona files. */
  personaNames: Readonly<Record<string, string>>;
  /** The station's dial (station-template task 9.7). */
  dial: DialSpec;
  /** Asset key → recipe of each bed and stinger the browser renders (music.procedural); absent: the station has none. */
  recipes?: Readonly<Record<string, ProceduralRecipe>>;
}

/** The radio's look of a station: every station word and look value the UI shows, from the config alone. */
export function radioLookOf(config: StationConfig): RadioLook {
  return {
    stationName: config.identity.name,
    tagline: config.identity.tagline,
    dialUnit: config.skin.copy.labels.dialUnit ?? defaultDialUnit(config.dial.band),
    themes: { byBlock: Object.fromEntries(config.blocks.map((b) => [b.id, b.themeName])), initial: config.identity.theme },
    shows: Object.fromEntries(
      config.blocks.map((b): [string, ShowText] => [b.id, { name: b.name, personaId: b.personaId, ...(b.showLabel !== undefined ? { label: b.showLabel } : {}) }]),
    ),
    skin: { copy: config.skin.copy, effects: config.skin.effects },
    creditText: config.music.creditText,
  };
}

/** The raw, already-imported JSON of one station's content folder, with the station's config. */
export interface RadioContentInputs {
  /** The station config: the scheduler seed, the dial and the radio's look. */
  config: StationConfig;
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
    ...radioLookOf(inputs.config),
    program: {
      base: { seed: inputs.config.seed, playlist, manifest, segments: parseSegmentManifest(inputs.segments), blockConfig },
      overlay: { licenses, blockConfig, playlist },
      resolve: { licenses, blockConfig },
    },
    personaNames: Object.freeze(personaNames),
    dial: dialSpecOf(inputs.config.dial),
  };
}
