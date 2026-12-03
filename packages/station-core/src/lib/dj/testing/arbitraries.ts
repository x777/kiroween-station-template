// Shared fast-check generators for ai-dj-tts property tests (Req 12.6).
import fc from "fast-check";
import type { LicenseRow } from "../../licenses/types";
import type { BlockConfig, BlockId, LegacyBlockId, Playlist, PlaylistEntry } from "../../scheduler/types";
import { STATION_NAME } from "../../../test/legacy-station";
import { buildContentRules } from "../content-rules";
import type { ContentRules, CopyPrompt, Persona, PlannedKind, RequestRecord } from "../types";

/** Persona of each legacy block; indexing with any other block id gives undefined. */
export const PERSONA_IDS: Readonly<Record<LegacyBlockId, string>> & Readonly<Record<string, string>> = { evening: "evening-host", "late-night": "late-night-host" };
export const BLOCK_IDS: readonly LegacyBlockId[] = ["evening", "late-night"];
export const PLANNED_KINDS: readonly PlannedKind[] = ["intro", "back-announce", "station-ident", "hand-off"];

/** Neutral words: no banned terms, no format characters, no digits. */
export const WORDS = [
  "lantern", "velvet", "harbor", "quiet", "meadow", "ember", "willow", "silver", "hollow", "drift",
  "moth", "glass", "river", "candle", "attic", "violet", "echo", "linen", "amber", "moon",
  "slow", "warm", "soft", "little", "evening", "listen", "stay", "here", "with", "you",
  "the", "dial", "lamp", "song", "night", "window", "room", "kind", "still", "low",
] as const;

/** Banned terms and patterns used by the property tests (disjoint from WORDS). */
export const TEST_BANNED = {
  terms: ["sponsored by", "promo code", "Zorblax", "breaking news", "Quuxcorp"],
  patterns: ["\\bforecast\\b", "\\b\\d{1,2}:\\d{2}\\b"],
};
export const TEST_VOICE_RULES = "---\ninclusion: always\n---\n# DJ voice rules\nBe kind. Say less when unsure.";
/** The property tests' Content_Rules, on the legacy station's name (the one quoted phrase copy may hold). */
export const testRules = (): ContentRules => buildContentRules(TEST_VOICE_RULES, TEST_BANNED, STATION_NAME);

export const arbWord = fc.constantFrom(...WORDS);
export const arbWords = (min: number, max: number) => fc.array(arbWord, { minLength: min, maxLength: max });
export const sentence = (words: readonly string[]) => {
  const s = words.join(" ");
  return `${s.charAt(0).toUpperCase()}${s.slice(1)}.`;
};
export const arbLine = (min: number, max: number) => arbWords(min, max).map(sentence);

const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
/** Catalog-like title or artist: 1 to 4 capitalised words, no quotes. */
export const arbCatalogString = fc.array(arbWord, { minLength: 1, maxLength: 4 }).map((ws) => ws.map(cap).join(" "));

// ---------- Personas ----------

export interface PersonaShape {
  personaId: string;
  blockId: BlockId;
  maxWords: number;
  /** Words per fallback line, per kind. */
  lineWords: Partial<Record<PlannedKind, number[]>>;
}

/** Build a persona JSON object deterministically from words drawn per line. */
export function personaJson(shape: PersonaShape, words: readonly string[]): Persona {
  let k = 0;
  const take = (n: number) => {
    const out: string[] = [];
    for (let i = 0; i < n; i++) out.push(words[k++ % words.length] ?? "still");
    return sentence(out);
  };
  const fallbackLines: Persona["fallbackLines"] = {};
  for (const kind of PLANNED_KINDS) {
    const lens = shape.lineWords[kind];
    if (lens) fallbackLines[kind] = lens.map(take);
  }
  return {
    personaId: shape.personaId,
    blockId: shape.blockId,
    displayName: `Host ${cap(shape.personaId)}`,
    tone: "Warm and quiet.",
    styleRules: ["Short sentences.", "Speak to one listener.", "Be kind.", "Say less when unsure."],
    maxWords: shape.maxWords,
    fallbackLines,
    requestRead: {
      withDedication: ["{name} wrote in. They say {dedication}. Here is {title} by {artist}."],
      withoutDedication: ["{name} asked for {title} by {artist}.", "Here is {title} by {artist}, for {name}."],
      closingLine: "Thank you for keeping the request line warm. You are listening to Godwoken Air, and we are glad you stayed with us tonight.",
    },
    voices: { piper: `${shape.personaId}-piper`, cloudflare: `${shape.personaId}-cf` },
  };
}

/** Valid persona for a block: maxWords biased to the edges 20 and 112, lines of 20..maxWords words. */
export function arbPersona(blockId: BlockId, personaId: string = PERSONA_IDS[blockId] ?? `${blockId}-host`): fc.Arbitrary<Persona> {
  return fc
    .oneof(fc.constant(20), fc.constant(112), fc.integer({ min: 20, max: 112 }))
    .chain((maxWords) => {
      const lens = fc.array(fc.oneof(fc.constant(20), fc.integer({ min: 20, max: maxWords })), { minLength: 1, maxLength: 2 });
      return fc.record({
        maxWords: fc.constant(maxWords),
        intro: lens,
        back: lens,
        ident: lens,
        hand: lens,
        words: fc.array(arbWord, { minLength: 30, maxLength: 60 }),
      });
    })
    .map((g) =>
      personaJson(
        {
          personaId,
          blockId,
          maxWords: g.maxWords,
          lineWords: { intro: g.intro, "back-announce": g.back, "station-ident": g.ident, "hand-off": g.hand },
        },
        g.words,
      ),
    );
}

export const arbPersonaPair: fc.Arbitrary<Persona[]> = fc.tuple(arbPersona("evening"), arbPersona("late-night")).map(([a, b]) => [a, b]);

// ---------- Block config ----------

const arbHhMm = fc
  .record({ h: fc.integer({ min: 0, max: 23 }), m: fc.constantFrom(0, 15, 30, 45) })
  .map(({ h, m }) => `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`);

export const arbLateWindow = fc.record({ startHhMm: arbHhMm, endHhMm: arbHhMm }).filter((w) => w.startHhMm !== w.endHhMm);

export function blockConfigWith(window: { startHhMm: string; endHhMm: string }, personaIds = PERSONA_IDS): BlockConfig {
  return {
    blocks: [
      {
        blockId: "evening",
        personaId: personaIds.evening,
        beds: [{ file: "public/audio/idents/evening-ident.wav", durationMs: 4000 }],
        playlistRules: { allowDjSlots: true, minTrackGapForDj: 1 },
      },
      {
        blockId: "late-night",
        personaId: personaIds["late-night"],
        window,
        beds: [{ file: "public/audio/idents/late-ident.wav", durationMs: 4000 }],
        playlistRules: { allowDjSlots: true, minTrackGapForDj: 1 },
      },
    ],
  };
}

export const arbBlockConfig: fc.Arbitrary<BlockConfig> = arbLateWindow.map((w) => blockConfigWith(w));

export const IDENT_ROWS: LicenseRow[] = ["public/audio/idents/evening-ident.wav", "public/audio/idents/late-ident.wav"].map((file) => ({
  file,
  kind: "ident",
  title: "Ident",
  artist: "Godwoken Air",
  license: "generated",
  generator: "test-tone",
  sourceUrl: "",
  dateAdded: "2026-11-26",
  allowed: true,
}));

// ---------- Playlist and licenses ----------

export type TrackStatus = "approved" | "missing" | "disallowed" | "non-cc0" | "wrong-kind" | "not-in-playlist";

export interface CatalogCase {
  playlist: Playlist;
  assets: LicenseRow[];
  /** File -> status and block, for oracles. */
  tracks: { file: string; blockId: BlockId; status: TrackStatus; title: string; artist: string }[];
}

export const arbCatalogCase: fc.Arbitrary<CatalogCase> = fc
  .array(
    fc.record({
      status: fc.constantFrom<TrackStatus>("approved", "approved", "approved", "missing", "disallowed", "non-cc0", "wrong-kind", "not-in-playlist"),
      blockId: fc.constantFrom<BlockId>("evening", "late-night"),
      title: arbCatalogString,
      artist: arbCatalogString,
      durationMs: fc.integer({ min: 60_000, max: 300_000 }),
    }),
    { maxLength: 8 },
  )
  .map((list) => {
    const entries: PlaylistEntry[] = [];
    const assets: LicenseRow[] = [...IDENT_ROWS];
    const tracks: CatalogCase["tracks"] = [];
    list.forEach((t, i) => {
      const file = `public/audio/music/t${i}-${t.status}.mp3`;
      tracks.push({ file, blockId: t.blockId, status: t.status, title: t.title, artist: t.artist });
      if (t.status !== "not-in-playlist") entries.push({ file, blockId: t.blockId, durationMs: t.durationMs });
      const base: LicenseRow = {
        file,
        kind: "music",
        title: t.title,
        artist: t.artist,
        license: "CC0-1.0",
        sourceUrl: "https://example.org/cc0",
        dateAdded: "2026-11-26",
        allowed: true,
      };
      if (t.status === "approved" || t.status === "not-in-playlist") assets.push(base);
      if (t.status === "disallowed") assets.push({ ...base, allowed: false });
      if (t.status === "non-cc0") assets.push({ ...base, license: "CC-BY-4.0" });
      if (t.status === "wrong-kind") assets.push({ ...base, kind: "sfx" });
    });
    return { playlist: { entries }, assets, tracks };
  });

// ---------- Prompts and copy ----------

export const arbCopyPrompt: fc.Arbitrary<CopyPrompt> = fc.record({
  persona: fc.record({
    personaId: fc.constantFrom("evening-host", "late-night-host"),
    displayName: fc.constantFrom("Mara Vell", "The Night Clerk", "Host"),
    tone: fc.constantFrom("Warm.", "Quiet and kind."),
    styleRules: fc.array(fc.constantFrom("Short sentences.", "Be kind.", "Speak softly."), { minLength: 1, maxLength: 3 }),
  }),
  kind: fc.constantFrom("intro", "back-announce", "station-ident", "hand-off", "request-read"),
  allowedMentions: fc.uniqueArray(arbCatalogString, { maxLength: 4 }),
  maxWords: fc.integer({ min: 20, max: 112 }),
  contentRules: fc.constant("Be kind. Say less when unsure."),
  stationName: fc.constant(STATION_NAME),
});

/** Tokens that exercise every validator rule. */
export function arbCopyToken(mentions: readonly string[]): fc.Arbitrary<string> {
  const options: fc.Arbitrary<string>[] = [
    arbWord,
    arbWord,
    arbWord,
    fc.constantFrom(".", ",", "--", "it's", "don't", "Godwoken", "Air"),
    fc.constant('"Godwoken Air"'),
    fc.constant("\u201CGodwoken Air\u201D"),
    arbCatalogString.map((s) => `"${s}"`),
    arbCatalogString.map((s) => `\u201C${s}\u201D`),
    fc.constantFrom('"', "\u201C", "\u201D", "'", "\u2019"),
    fc.constantFrom("https://example.org/x", "www.example.com", "example.org", "mail@example.org", "<b>", "</p>", "[link](x)", "**bold**", "`code`", "# Heading"),
    fc.constantFrom(...TEST_BANNED.terms, "ZORBLAX", "Promo Code", "forecast", "12:30"),
  ];
  if (mentions.length) {
    options.push(fc.constantFrom(...mentions));
    options.push(fc.constantFrom(...mentions).map((m) => `"${m}"`));
  }
  return fc.oneof(...options);
}

export const arbCandidate = (mentions: readonly string[]) =>
  fc.array(arbCopyToken(mentions), { maxLength: 130 }).chain((tokens) =>
    fc.constantFrom(" ", "  ", "\n").map((sep) => tokens.join(sep)),
  );

// ---------- Requests ----------

/** Display name 1 to 32 characters made of neutral words. */
export const arbDisplayName = fc
  .array(arbWord, { minLength: 1, maxLength: 4 })
  .map((ws) => ws.map(cap).join(" ").slice(0, 32).trim())
  .filter((s) => s.length > 0);

/** Dedication 0 to 200 characters, sometimes long enough to force the drop. */
export const arbDedication = fc.oneof(
  fc.constant(""),
  arbWords(1, 12).map((ws) => ws.join(" ")),
  arbWords(30, 60).map((ws) => ws.join(" ").slice(0, 200).trim()),
);

export const arbRequestId = fc.stringMatching(/^[a-z0-9]{4,12}$/);

export function requestFor(trackFile: string): fc.Arbitrary<RequestRecord> {
  return fc.record({ requestId: arbRequestId, displayName: arbDisplayName, dedication: arbDedication, trackFile: fc.constant(trackFile) });
}

/** Station times over two years, biased to block boundaries is done by the caller. */
export const arbSlotStart = fc.integer({ min: Date.UTC(2026, 0, 1), max: Date.UTC(2027, 11, 31) });
