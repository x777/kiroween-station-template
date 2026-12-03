// fast-check generators for the Config_Validator properties (station-template task 7.5; Req 4.4, 18.2).
// arbStationConfig only builds configs that satisfy every check: 1 to 8 blocks with unique starts, personas and themes
// the blocks name, palettes that pass contrast by construction, declared segment kinds, positive limits and valid
// briefs. Each invalid case is one of those configs plus one recorded single-field break, so both outcomes always run
// and the Field_Path the validator must name is known.
import fc from "fast-check";
import { MAX_WORDS_FOR_SEGMENT, MIN_WORDS_FOR_SEGMENT } from "../../dj/constants";
import { INSTRUMENTS_MAX, MAX_TRACKS_PER_BLOCK } from "../../music/constants";
import { GUIDE_STEP_MAX, HAUNTED_MESSAGE_MAX } from "../../radio/constants";
import { GUIDE_ORDER } from "../../radio/guide";
import { HAUNTED_CODES } from "../../radio/haunted-messages";
import type {
  BlockGridEntry,
  DialBand,
  DialConfig,
  MusicBriefConfig,
  MusicConfig,
  PaletteTokens,
  PersonaConfig,
  ProceduralPreset,
  ProceduralVoice,
  RequestLimitsConfig,
  RequestRulesConfig,
  SegmentTypeConfig,
  SiteCopy,
  SkinConfig,
  StationConfig,
} from "../schema";

export const BASE_KINDS = ["intro", "back-announce", "station-ident", "hand-off", "request-read"] as const;
export const STATION_KINDS = ["tip", "shout-out", "history-note"] as const;
export const LIMIT_FIELDS: readonly (keyof RequestLimitsConfig)[] = [
  "displayNameMax", "dedicationMax", "ttlMs", "airLeadMs", "perListener", "perNetwork", "windowMs", "queueCapacity",
];

/** Words of at most seven letters, so generated copy stays inside the notice and guide limits. */
const WORDS = ["amber", "lantern", "harbor", "quiet", "signal", "porch", "velvet", "morning", "candle", "focus", "kettle", "window", "river", "cedar", "maple", "copper", "silver", "meadow", "violet", "orchard"];
const arbWord = fc.constantFrom(...WORDS);
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const arbPhrase = (min: number, max: number) => fc.array(arbWord, { minLength: min, maxLength: max }).map((ws) => capitalize(ws.join(" ")));
const arbSentence = (min: number, max: number) => arbPhrase(min, max).map((s) => `${s}.`);
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const byKey = <T>(keys: readonly string[], values: readonly T[]): Record<string, T> => Object.fromEntries(keys.map((k, i) => [k, values[i]!]));

/** "HH:MM" for a minute of the day. */
export const hhmm = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

const hex2 = (n: number) => n.toString(16).padStart(2, "0");
const arbColour = (lo: number, hi: number) =>
  fc.tuple(fc.integer({ min: lo, max: hi }), fc.integer({ min: lo, max: hi }), fc.integer({ min: lo, max: hi })).map(([r, g, b]) => `#${hex2(r)}${hex2(g)}${hex2(b)}`);

/**
 * A palette that passes the contrast check by construction: dark grounds (every channel at most 0x30) under light ink
 * (every channel at least 0xb0) reach 6.0:1 or more, and light grounds (0xd8 or more) under dark ink (0x40 or less)
 * reach 7.2:1 or more, above both the 4.5:1 and the 3:1 minimum.
 */
export const arbPalette: fc.Arbitrary<PaletteTokens> = fc.boolean().chain((dark) => {
  const ground = dark ? arbColour(0x00, 0x30) : arbColour(0xd8, 0xff);
  const ink = dark ? arbColour(0xb0, 0xff) : arbColour(0x00, 0x40);
  const lamp = arbColour(0x00, 0xff);
  return fc.record({ background: ground, surface: ground, text: ink, mutedText: ink, accent: ink, outline: ink, lampOn: lamp, lampOff: lamp });
});

/** A dial whose station lies strictly inside the band and every position is a whole number of steps from min. */
export const arbDial: fc.Arbitrary<DialConfig> = fc
  .tuple(fc.constantFrom<DialBand>("AM", "FM"), fc.constantFrom(1, 2, 5, 10), fc.integer({ min: 1, max: 200 }), fc.integer({ min: 2, max: 300 }))
  .chain(([band, step, origin, span]) =>
    fc.record(
      {
        band: fc.constant(band),
        min: fc.constant(step * origin),
        max: fc.constant(step * (origin + span)),
        step: fc.constant(step),
        page: fc.integer({ min: 1, max: 20 }).map((k) => k * step),
        station: fc.integer({ min: 1, max: span - 1 }).map((k) => step * (origin + k)),
        lockOnHalfWidth: fc.integer({ min: 0, max: 50 }),
      },
      { requiredKeys: ["band", "min", "max", "step", "station", "lockOnHalfWidth"] },
    ),
  );

const arbBed = fc.record({
  file: fc.oneof(arbWord.map((w) => `public/audio/idents/${w}.wav`), arbWord.map((w) => `procedural:${w}-bed`)),
  durationMs: fc.integer({ min: 1000, max: 60_000 }),
});

function arbBlock(id: string, start: string, personaIds: readonly string[], themes: readonly string[], kinds: readonly string[]): fc.Arbitrary<BlockGridEntry> {
  return fc.record(
    {
      id: fc.constant(id),
      name: arbPhrase(1, 3),
      personaId: fc.constantFrom(...personaIds),
      start: fc.constant(start),
      themeName: fc.constantFrom(...themes),
      showLabel: arbPhrase(1, 3).map((s) => `${s} with {persona}`),
      handOffIn: fc.boolean(),
      overrunMs: fc.integer({ min: 0, max: 900_000 }),
      beds: fc.array(arbBed, { maxLength: 2 }),
      playlistRules: fc.record({ allowDjSlots: fc.boolean(), minTrackGapForDj: fc.integer({ min: 0, max: 6 }) }, { requiredKeys: ["allowDjSlots"] }),
      segmentKinds: fc.subarray([...kinds]),
      requestCadence: fc.integer({ min: 1, max: 12 }),
    },
    { requiredKeys: ["id", "name", "personaId", "start", "themeName", "beds", "playlistRules", "segmentKinds"] },
  );
}

function arbPersona(id: string): fc.Arbitrary<PersonaConfig> {
  return fc.record({
    id: fc.constant(id),
    displayName: arbPhrase(2, 2),
    character: arbSentence(3, 8),
    promptStyle: fc.record({
      styleRules: fc.array(arbSentence(3, 6), { minLength: 1, maxLength: 3 }),
      maxWords: fc.integer({ min: MIN_WORDS_FOR_SEGMENT, max: MAX_WORDS_FOR_SEGMENT }),
    }),
    voice: fc.record(
      {
        piper: fc.constantFrom("en_US-ljspeech-high", "en_GB-alan-low"),
        cloudflare: fc.constant("en"),
        speechSynthesis: fc.record(
          { rate: fc.double({ min: 0.5, max: 2, noNaN: true }), pitch: fc.double({ min: 0, max: 2, noNaN: true }) },
          { requiredKeys: [] },
        ),
      },
      { requiredKeys: [] },
    ),
    linesFile: fc.constant(`personas/${id}.lines.json`),
  });
}

function arbSegmentType(kind: string, blockIds: readonly string[]): fc.Arbitrary<SegmentTypeConfig> {
  const handOff = kind === "hand-off";
  const placement = fc.record(
    { blocks: fc.subarray([...blockIds]), atBlockStart: fc.constant(handOff), betweenTracks: fc.constant(!handOff), minTrackGap: fc.integer({ min: 0, max: 5 }) },
    { requiredKeys: [] },
  );
  const lines = (STATION_KINDS as readonly string[]).includes(kind);
  return placement.map((p): SegmentTypeConfig => (lines ? { kind, source: "lines", linesFile: `dj/lines/${kind}.json`, placement: p } : { kind, source: "llm", placement: p }));
}

const arbBrief: fc.Arbitrary<MusicBriefConfig> = fc.record(
  {
    style: arbPhrase(3, 8),
    bpm: fc.tuple(fc.integer({ min: 40, max: 140 }), fc.integer({ min: 0, max: 40 })).map(([lo, d]) => [lo, lo + d] as const),
    moods: fc.array(arbPhrase(1, 3), { minLength: 1, maxLength: 3 }),
    instruments: fc.array(fc.array(arbPhrase(1, 2), { minLength: 1, maxLength: INSTRUMENTS_MAX }), { minLength: 1, maxLength: 3 }),
    titleWords: fc.record({
      adjectives: fc.array(arbWord.map(capitalize), { minLength: 1, maxLength: 4 }),
      nouns: fc.array(arbWord.map(capitalize), { minLength: 1, maxLength: 4 }),
      patterns: fc.array(fc.constantFrom("{A} {N}", "{N} at Dusk", "The {A} {N}", "{A} Waltz", "Under the {N}"), { minLength: 1, maxLength: 3 }),
    }),
    fallbackSuffix: arbPhrase(1, 1),
    count: fc.integer({ min: 0, max: MAX_TRACKS_PER_BLOCK }),
  },
  { requiredKeys: ["style", "bpm", "moods", "instruments", "titleWords", "fallbackSuffix"] },
);

const arbVoice = fc.constantFrom<ProceduralVoice>("organ", "parlor-piano", "chime", "lofi-keys", "soft-synth");
const arbLevel = fc.double({ min: 0.05, max: 1, noNaN: true });
const arbMidi = fc.integer({ min: 0, max: 127 });
const arbBedPreset = (id: string): fc.Arbitrary<ProceduralPreset> =>
  fc.oneof(
    fc.record({ id: fc.constant(id), style: fc.constant("tune" as const), tuneFile: fc.constant(`music/procedural/${id}.json`), voice: arbVoice, bpm: fc.integer({ min: 40, max: 180 }), level: arbLevel }),
    fc.record({
      id: fc.constant(id),
      style: fc.constant("loop" as const),
      chords: fc.array(fc.array(arbMidi, { minLength: 1, maxLength: 5 }), { minLength: 1, maxLength: 4 }),
      beatsPerChord: fc.integer({ min: 1, max: 8 }),
      bpm: fc.integer({ min: 40, max: 180 }),
      durationMs: fc.integer({ min: 1000, max: 60_000 }),
      voice: arbVoice,
      level: arbLevel,
    }),
  );
const arbStingerPreset = (id: string): fc.Arbitrary<ProceduralPreset> =>
  fc.record({ id: fc.constant(id), style: fc.constant("stinger" as const), notes: fc.array(arbMidi, { minLength: 1, maxLength: 4 }), noteMs: fc.integer({ min: 50, max: 1000 }), voice: arbVoice, level: arbLevel });
const arbProcedural = fc
  .tuple(fc.integer({ min: 0, max: 3 }), fc.integer({ min: 0, max: 2 }))
  .chain(([beds, stingers]) =>
    fc.record({ beds: fc.tuple(...range(beds).map((i) => arbBedPreset(`bed-${i}`))), stingers: fc.tuple(...range(stingers).map((i) => arbStingerPreset(`stinger-${i}`))) }),
  );

function arbMusic(blockIds: readonly string[]): fc.Arbitrary<MusicConfig> {
  return fc.record(
    {
      tier: fc.constantFrom("bundled" as const, "generated" as const),
      houseBand: arbPhrase(2, 3).map((s) => `${s} House Band`),
      creditText: fc.tuple(arbPhrase(2, 5), fc.constantFrom("", " today")).map(([a, b]) => `${a}{model}${b}.`),
      briefs: fc.subarray([...blockIds]).chain((ids) => fc.tuple(...ids.map(() => arbBrief)).map((briefs) => byKey(ids, briefs))),
      procedural: arbProcedural,
      comfyui: fc.record(
        { url: fc.constantFrom("http://127.0.0.1:8188", "http://localhost:8188", "127.0.0.1:8188", "http://[::1]:8188", "https://127.5.0.1"), installPath: fc.constant("") },
        { requiredKeys: [] },
      ),
    },
    { requiredKeys: ["houseBand", "creditText", "briefs"] },
  );
}

function arbSkin(themes: readonly string[]): fc.Arbitrary<SkinConfig> {
  return fc.record({
    themes: fc.tuple(...themes.map(() => arbPalette)).map((palettes) => byKey(themes, palettes)),
    fonts: fc.record({
      display: fc.constantFrom(`Georgia, "Times New Roman", serif`, `ui-monospace, Menlo, monospace`),
      type: fc.constantFrom(`"Courier New", Courier, monospace`, `system-ui, sans-serif`),
    }),
    effects: fc.record({ tubeGlow: fc.boolean(), crackle: fc.boolean(), grain: fc.boolean(), cursorBlink: fc.boolean(), scanlines: fc.boolean() }, { requiredKeys: [] }),
    copy: fc.record({
      notices: fc.tuple(...HAUNTED_CODES.map(() => fc.record({ opening: arbSentence(2, 6), plain: arbSentence(4, 10) }))).map((notices) => byKey(HAUNTED_CODES, notices)),
      guide: fc.record({
        name: arbPhrase(1, 1),
        steps: fc.shuffledSubarray([...GUIDE_ORDER], { minLength: GUIDE_ORDER.length }).chain((ids) => fc.tuple(...ids.map((id) => arbSentence(4, 12).map((text) => ({ id, text }))))),
      }),
      labels: fc.record({ backHome: arbPhrase(2, 4), send: arbPhrase(1, 3), dialUnit: fc.constantFrom("kc", "kHz", "MHz") }, { requiredKeys: [] }),
    }),
  });
}

const arbSite: fc.Arbitrary<SiteCopy> = fc.record(
  { title: arbPhrase(1, 4), description: arbSentence(4, 12), footer: arbSentence(2, 6), disclaimer: arbSentence(4, 10) },
  { requiredKeys: ["title", "description"] },
);

const arbRequests: fc.Arbitrary<RequestRulesConfig> = fc.record(
  {
    limits: fc.record(
      {
        displayNameMax: fc.integer({ min: 1, max: 64 }),
        dedicationMax: fc.integer({ min: 1, max: 400 }),
        ttlMs: fc.integer({ min: 1, max: 7_200_000 }),
        airLeadMs: fc.integer({ min: 1, max: 600_000 }),
        perListener: fc.integer({ min: 1, max: 20 }),
        perNetwork: fc.integer({ min: 1, max: 50 }),
        windowMs: fc.integer({ min: 1, max: 7_200_000 }),
        queueCapacity: fc.integer({ min: 1, max: 100 }),
      },
      { requiredKeys: [] },
    ),
    moderationFile: fc.constant("requests/moderation.json"),
    cadence: fc.integer({ min: 1, max: 12 }),
  },
  { requiredKeys: ["moderationFile"] },
);

/** A Station_Config that passes every check of validateStationConfig. */
export const arbStationConfig: fc.Arbitrary<StationConfig> = fc
  .record({
    themeNumbers: fc.uniqueArray(fc.integer({ min: 0, max: 99 }), { minLength: 1, maxLength: 3 }),
    personaNumbers: fc.uniqueArray(fc.integer({ min: 0, max: 99 }), { minLength: 1, maxLength: 3 }),
    startMinutes: fc.uniqueArray(fc.integer({ min: 0, max: 1439 }), { minLength: 1, maxLength: 8 }),
    stationKinds: fc.subarray([...STATION_KINDS]),
  })
  .chain(({ themeNumbers, personaNumbers, startMinutes, stationKinds }) => {
    const themes = themeNumbers.map((n) => `theme-${n}`);
    const personaIds = personaNumbers.map((n) => `host-${n}`);
    const blockIds = startMinutes.map((_, i) => `block-${i}`);
    const kinds = [...BASE_KINDS, ...stationKinds];
    return fc.record({
      identity: fc.record({
        name: arbPhrase(1, 3),
        callSign: fc.constantFrom("W9XGA", "~/kcr", "WQRZ"),
        tagline: arbPhrase(2, 6),
        era: arbPhrase(1, 4),
        theme: fc.constantFrom(...themes),
      }),
      dial: arbDial,
      seed: arbPhrase(1, 3).map((s) => s.toLowerCase().replace(/ /g, "-")),
      blocks: fc.tuple(...startMinutes.map((minute, i) => arbBlock(blockIds[i]!, hhmm(minute), personaIds, themes, kinds))),
      personas: fc.tuple(...personaIds.map(arbPersona)),
      segmentTypes: fc.tuple(...kinds.map((kind) => arbSegmentType(kind, blockIds))),
      music: arbMusic(blockIds),
      skin: arbSkin(themes),
      site: arbSite,
      requests: arbRequests,
      contentDir: fc.constant("content"),
    });
  });

// ---------- Single-field breaks ----------

export interface BrokenConfig {
  config: StationConfig;
  /** The Field_Path the validator must name. */
  path: string;
}

export interface ConfigBreak {
  name: string;
  /** False when the config has nothing to break this way (one block cannot repeat a start). */
  applies: (config: StationConfig) => boolean;
  /** A copy of the config with exactly one field broken, and that field's Field_Path. */
  break: (config: StationConfig) => fc.Arbitrary<BrokenConfig>;
}

const anyIndex = (length: number) => fc.integer({ min: 0, max: length - 1 });
const always = () => true;

/** The catalogue of single-field invalid mutations (design Property 2), each with its expected Field_Path. */
export const CONFIG_BREAKS: readonly ConfigBreak[] = [
  {
    name: "dial station outside the band",
    applies: always,
    break: (c) =>
      fc.tuple(fc.boolean(), fc.integer({ min: 1, max: 50 })).map(([above, k]) => {
        const config = structuredClone(c);
        config.dial.station = above ? c.dial.max + k * c.dial.step : c.dial.min - k * c.dial.step;
        return { config, path: "dial.station" };
      }),
  },
  {
    name: "dial step that cannot reach the station",
    applies: always,
    break: (c) =>
      fc.integer({ min: 1, max: 5 }).map((extra) => {
        const config = structuredClone(c);
        config.dial.step = c.dial.station - c.dial.min + extra;
        return { config, path: "dial.step" };
      }),
  },
  {
    name: "block start that is not HH:MM",
    applies: always,
    break: (c) =>
      fc.tuple(anyIndex(c.blocks.length), fc.constantFrom("24:00", "7:00", "12:60", "noon", "", "23:5", "-1:00", "12:00 UTC", "25:30")).map(([i, start]) => {
        const config = structuredClone(c);
        config.blocks[i]!.start = start;
        return { config, path: `blocks[${i}].start` };
      }),
  },
  {
    name: "two blocks with the same start",
    applies: (c) => c.blocks.length >= 2,
    break: (c) =>
      fc.uniqueArray(anyIndex(c.blocks.length), { minLength: 2, maxLength: 2 }).map(([a, b]) => {
        const [first, later] = a! < b! ? [a!, b!] : [b!, a!];
        const config = structuredClone(c);
        config.blocks[later]!.start = c.blocks[first]!.start;
        return { config, path: `blocks[${later}].start` };
      }),
  },
  {
    name: "block persona that personas does not define",
    applies: always,
    break: (c) =>
      anyIndex(c.blocks.length).map((i) => {
        const config = structuredClone(c);
        config.blocks[i]!.personaId = "no-such-host";
        return { config, path: `blocks[${i}].personaId` };
      }),
  },
  {
    name: "theme that skin.themes does not define",
    applies: always,
    break: (c) =>
      fc.option(anyIndex(c.blocks.length), { nil: undefined }).map((i): BrokenConfig => {
        const config = structuredClone(c);
        if (i === undefined) {
          config.identity.theme = "no-such-theme";
          return { config, path: "identity.theme" };
        }
        config.blocks[i]!.themeName = "no-such-theme";
        return { config, path: `blocks[${i}].themeName` };
      }),
  },
  {
    name: "segment kind that segmentTypes does not declare",
    applies: always,
    break: (c) =>
      anyIndex(c.blocks.length).map((i) => {
        const config = structuredClone(c);
        const kinds = config.blocks[i]!.segmentKinds;
        kinds.push("undeclared-kind");
        return { config, path: `blocks[${i}].segmentKinds[${kinds.length - 1}]` };
      }),
  },
  {
    name: "colour pair below the contrast minimum",
    applies: always,
    break: (c) =>
      fc
        .tuple(
          fc.constantFrom(...Object.keys(c.skin.themes)),
          fc.constantFrom<keyof PaletteTokens>("text", "mutedText", "accent", "outline"),
          fc.constantFrom<keyof PaletteTokens>("background", "surface"),
        )
        .map(([theme, fg, bg]) => {
          const config = structuredClone(c);
          const palette = config.skin.themes[theme]!;
          palette[fg] = palette[bg];
          return { config, path: `skin.themes.${theme}` };
        }),
  },
  {
    name: "request limit that is not positive",
    applies: always,
    break: (c) =>
      fc.tuple(fc.constantFrom(...LIMIT_FIELDS), fc.constantFrom(0, -1, -3_600_000)).map(([field, value]) => {
        const config = structuredClone(c);
        config.requests.limits = { ...config.requests.limits, [field]: value };
        return { config, path: `requests.limits.${field}` };
      }),
  },
  {
    name: "ComfyUI url off this machine",
    applies: always,
    break: (c) =>
      fc.constantFrom("http://192.168.1.20:8188", "http://example.com:8188", "https://10.0.0.5", "http://comfy.local:8188", "http://128.0.0.1:8188", "http://user:pw@127.0.0.1:8188").map((url) => {
        const config = structuredClone(c);
        config.music.comfyui = { ...config.music.comfyui, url };
        return { config, path: "music.comfyui.url" };
      }),
  },
  {
    name: "notice longer than the notice limit",
    applies: always,
    break: (c) =>
      fc.tuple(fc.constantFrom(...HAUNTED_CODES), fc.integer({ min: 1, max: 40 })).map(([code, extra]) => {
        const config = structuredClone(c);
        const notice = config.skin.copy.notices[code]!;
        notice.plain = "a".repeat(HAUNTED_MESSAGE_MAX + extra - notice.opening.length - 1);
        return { config, path: `skin.copy.notices.${code}` };
      }),
  },
  {
    name: "guide step longer than the step limit",
    applies: always,
    break: (c) =>
      fc.tuple(anyIndex(c.skin.copy.guide.steps.length), fc.integer({ min: 1, max: 60 })).map(([i, extra]) => {
        const config = structuredClone(c);
        config.skin.copy.guide.steps[i]!.text = "a".repeat(GUIDE_STEP_MAX + extra);
        return { config, path: `skin.copy.guide.steps[${i}].text` };
      }),
  },
];

/** A valid config with one break from the catalogue applied, named and with its expected Field_Path. */
export const arbInvalidCase: fc.Arbitrary<BrokenConfig & { name: string }> = arbStationConfig.chain((config) => {
  const breaks = CONFIG_BREAKS.filter((b) => b.applies(config));
  return fc.constantFrom(...breaks).chain((b) => b.break(config).map((broken) => ({ name: b.name, ...broken })));
});

type Key = string | number;

/** Every path into a JSON-like value, to the leaves. */
function pathsOf(value: unknown, prefix: Key[] = [], out: Key[][] = []): Key[][] {
  if (Array.isArray(value)) {
    value.forEach((v, i) => {
      out.push([...prefix, i]);
      pathsOf(v, [...prefix, i], out);
    });
  } else if (typeof value === "object" && value !== null) {
    for (const [k, v] of Object.entries(value)) {
      out.push([...prefix, k]);
      pathsOf(v, [...prefix, k], out);
    }
  }
  return out;
}

/** A valid config with one field, at any depth, replaced by an arbitrary JSON value or removed. */
export const arbFieldReplacement: fc.Arbitrary<unknown> = arbStationConfig.chain((config) =>
  fc.tuple(fc.constantFrom(...pathsOf(config)), fc.option(fc.jsonValue(), { nil: undefined })).map(([path, value]) => {
    const copy: unknown = structuredClone(config);
    let parent = copy as Record<Key, unknown>;
    for (const key of path.slice(0, -1)) parent = parent[key] as Record<Key, unknown>;
    const last = path[path.length - 1]!;
    if (value !== undefined) parent[last] = value;
    else if (Array.isArray(parent)) parent.splice(last as number, 1);
    else delete parent[last];
    return copy;
  }),
);
