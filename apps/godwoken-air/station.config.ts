// Godwoken Air: a 1930s American AM station for All Hallows' Eve and All Saints' Day. Every value the core reads about
// the station is here; its prose (persona lines, history notes, voice rules) is in content/. src/station.ts hands both to
// createStation, which stops the dev server, the build and the scripts on a broken value and names its Field_Path.
import { defineStation } from "@station/core/config";

const BASE_KINDS = ["intro", "back-announce", "station-ident", "request-read"];
/** A hymn tune of content/music/procedural/, played by the browser. */
const hymn = (id: string, tune: string, voice: "organ" | "parlor-piano", bpm: number) => ({
  id,
  style: "tune" as const,
  tuneFile: `music/procedural/${tune}.json`,
  voice,
  bpm,
  level: 0.45,
});
/** The beds between programs: the length of a procedural bed is its recipe's, and createStation checks it. */
const CHIME = { file: "procedural:chime-stinger", durationMs: 3400 };
const OLD_HUNDREDTH = { file: "procedural:old-hundredth-organ", durationMs: 32848 };
const LASST_UNS_ERFREUEN = { file: "procedural:lasst-uns-erfreuen-piano", durationMs: 35200 };
const ST_ANNE = { file: "procedural:st-anne-organ", durationMs: 27120 };

export default defineStation({
  identity: {
    name: "Godwoken Air",
    callSign: "W9XGA",
    tagline: "Hymns and parlor music for All Hallows' Eve",
    era: "1930s American AM",
    theme: "walnut",
  },
  // The 1930s broadcast band in kilocycles, on 10 kc channels.
  dial: { band: "AM", min: 550, max: 1500, step: 10, page: 100, station: 1110, lockOnHalfWidth: 20 },
  seed: "godwoken-air",
  // Starts are UTC; each falls on the US Eastern hour in its comment.
  blocks: [
    {
      id: "morning-hymnal", // 6 am
      name: "Morning Hymnal",
      personaId: "staff-announcer",
      start: "11:00",
      themeName: "walnut",
      showLabel: "Morning Hymnal with {persona}",
      beds: [CHIME, OLD_HUNDREDTH],
      playlistRules: { allowDjSlots: true, minTrackGapForDj: 2 },
      segmentKinds: BASE_KINDS,
      requestCadence: 1,
    },
    {
      id: "afternoon-parlor", // noon
      name: "Afternoon Parlor",
      personaId: "hostess",
      start: "17:00",
      themeName: "walnut",
      showLabel: "Afternoon Parlor with {persona}",
      beds: [CHIME, LASST_UNS_ERFREUEN],
      playlistRules: { allowDjSlots: true, minTrackGapForDj: 3 },
      segmentKinds: BASE_KINDS,
      requestCadence: 2,
    },
    {
      id: "hearthside-evening", // 5 pm
      name: "Hearthside Evening",
      personaId: "staff-announcer",
      start: "22:00",
      themeName: "walnut",
      showLabel: "Hearthside Evening with {persona}",
      beds: [CHIME, LASST_UNS_ERFREUEN],
      playlistRules: { allowDjSlots: true, minTrackGapForDj: 2 },
      segmentKinds: [...BASE_KINDS, "history-note"],
      requestCadence: 3,
    },
    {
      id: "all-hallows-eve", // 8 pm
      name: "All Hallows' Eve",
      personaId: "hostess",
      start: "01:00",
      themeName: "walnut",
      showLabel: "All Hallows' Eve with {persona}",
      handOffIn: true,
      beds: [CHIME, ST_ANNE],
      playlistRules: { allowDjSlots: true, minTrackGapForDj: 2 },
      segmentKinds: ["hand-off", ...BASE_KINDS, "history-note"],
      requestCadence: 3,
    },
    {
      id: "the-vigil", // 11 pm
      name: "The Vigil",
      personaId: "vigil-keeper",
      start: "04:00",
      themeName: "candlelight",
      showLabel: "The Vigil, kept by {persona}",
      handOffIn: true,
      beds: [ST_ANNE],
      playlistRules: { allowDjSlots: true, minTrackGapForDj: 2 },
      segmentKinds: ["hand-off", "intro", "station-ident", "request-read"],
      requestCadence: 42,
    },
  ],
  // Kokoro voices (Apache-2.0, reviewed in content/personas/voices.json) speak the pre-generated segments. Piper and
  // Workers AI voices join after their own licence review; the browser speaks any segment without audio.
  personas: [
    {
      id: "staff-announcer",
      displayName: "Clement Hale",
      character: "A courteous 1930s staff announcer: measured, warm and plain-spoken; reverent about the hymns, never preachy.",
      promptStyle: {
        maxWords: 70,
        styleRules: [
          "Speak to one listener at home, as a 1930s announcer would.",
          "Name the program and the tune plainly.",
          "No slang or technology from after the 1930s.",
          "Lead gently into the music.",
        ],
      },
      voice: { kokoro: "am_michael@0.95", speechSynthesis: { rate: 0.9, pitch: 0.85 } },
      linesFile: "personas/staff-announcer.lines.json",
    },
    {
      id: "hostess",
      displayName: "Ruth Ellery",
      character: "A gracious 1930s program hostess who reads the listeners' letters: kind, unhurried and glad of company.",
      promptStyle: {
        maxWords: 70,
        styleRules: [
          "Welcome the listener as a guest in the front parlor.",
          "Speak of home, neighbors and music, with respect for the season.",
          "No slang or technology from after the 1930s.",
          "Keep each thought short, then let the music play.",
        ],
      },
      voice: { kokoro: "af_heart@0.95", speechSynthesis: { rate: 0.92, pitch: 0.95 } },
      linesFile: "personas/hostess.lines.json",
    },
    {
      id: "vigil-keeper",
      displayName: "Amos Whitlock",
      character: "The keeper of the late vigil: few words, gentle, hopeful and at peace.",
      promptStyle: {
        maxWords: 50,
        styleRules: ["Speak quietly, in short sentences.", "Offer comfort and hope, never fear.", "Leave room for silence before the hymn."],
      },
      voice: { kokoro: "am_onyx@0.9", speechSynthesis: { rate: 0.85, pitch: 0.8 } },
      linesFile: "personas/vigil-keeper.lines.json",
    },
  ],
  segmentTypes: [
    { kind: "intro", source: "llm", placement: { betweenTracks: true, minTrackGap: 2 } },
    { kind: "back-announce", source: "llm", placement: { betweenTracks: true, minTrackGap: 2 } },
    { kind: "station-ident", source: "llm", placement: { betweenTracks: true, minTrackGap: 3 } },
    { kind: "hand-off", source: "llm", placement: { blocks: ["all-hallows-eve", "the-vigil"], atBlockStart: true } },
    { kind: "request-read", source: "llm", placement: { betweenTracks: true, minTrackGap: 3 } },
    {
      kind: "history-note",
      source: "lines",
      linesFile: "dj/lines/history-notes.json",
      placement: { blocks: ["hearthside-evening", "all-hallows-eve"], betweenTracks: true, minTrackGap: 4 },
    },
  ],
  music: {
    tier: "generated",
    houseBand: "Godwoken Air House Band",
    creditText: "Some music on Godwoken Air is machine-generated by the station{model}.",
    briefs: {
      "morning-hymnal": {
        style: "public-domain hymn tunes on church organ and harmonium, slow and reverent",
        bpm: [56, 76],
        moods: ["reverent", "hopeful", "bright and thankful"],
        instruments: [["pipe organ", "chimes"], ["harmonium", "pipe organ"]],
        titleWords: { adjectives: ["Early", "Golden", "Thankful"], nouns: ["Chapel", "Morning", "Steeple"], patterns: ["{A} {N}", "{N} Hymn"] },
        fallbackSuffix: "Morning",
        count: 4,
      },
      "afternoon-parlor": {
        style: "1930s parlor piano and string-trio pieces",
        bpm: [72, 104],
        moods: ["gracious", "cheerful", "at ease"],
        instruments: [["parlor piano"], ["violin", "viola", "cello"], ["parlor piano", "violin"]],
        titleWords: { adjectives: ["Gentle", "Sunlit", "Lace"], nouns: ["Parlor", "Teacup", "Garden"], patterns: ["{A} {N}", "{A} {N} Waltz"] },
        fallbackSuffix: "Afternoon",
        count: 4,
      },
      "hearthside-evening": {
        style: "soft swing-era dance-band instrumentals",
        bpm: [88, 120],
        moods: ["warm", "neighborly", "easy"],
        instruments: [["clarinet", "muted trumpet", "upright bass", "brushed drums"], ["tenor saxophone", "piano", "upright bass"]],
        titleWords: { adjectives: ["Fireside", "Copper", "Homeward"], nouns: ["Hearth", "Lantern", "Porch"], patterns: ["{A} {N}", "{N} Serenade"] },
        fallbackSuffix: "Evening",
        count: 4,
      },
      "all-hallows-eve": {
        style: "hymn tunes for All Saints on organ and strings",
        bpm: [60, 84],
        moods: ["reverent", "grateful", "glad"],
        instruments: [["pipe organ", "violin", "cello"], ["string quartet"]],
        titleWords: { adjectives: ["Faithful", "Candlelit", "Blessed"], nouns: ["Company", "Doorway", "Bells"], patterns: ["{A} {N}", "{N} for All Saints"] },
        fallbackSuffix: "Eve",
        count: 4,
      },
      "the-vigil": {
        style: "quiet organ and string-trio hymn meditations",
        bpm: [48, 66],
        moods: ["peaceful", "hopeful", "still"],
        instruments: [["pipe organ"], ["violin", "viola", "cello"]],
        titleWords: { adjectives: ["Quiet", "Patient", "Silver"], nouns: ["Candle", "Watch", "Dawn"], patterns: ["{A} {N}", "{N} at Rest"] },
        fallbackSuffix: "Vigil",
        count: 4,
      },
    },
    // Beds and stingers the browser makes itself, so they need no media file.
    procedural: {
      beds: [
        hymn("old-hundredth-organ", "old-hundredth", "organ", 66),
        hymn("lasst-uns-erfreuen-piano", "lasst-uns-erfreuen", "parlor-piano", 84),
        hymn("st-anne-organ", "st-anne", "organ", 60),
      ],
      // G5, D5, G4: the station's own three notes.
      stingers: [{ id: "chime-stinger", style: "stinger", notes: [79, 74, 67], noteMs: 600, voice: "chime", level: 0.35 }],
    },
    comfyui: { url: "http://127.0.0.1:8188", installPath: "" },
  },
  skin: {
    themes: {
      walnut: {
        background: "#1f140c",
        surface: "#38251a",
        text: "#f6e8cc",
        mutedText: "#d9c19a",
        accent: "#f2a93b",
        outline: "#f2a93b",
        lampOn: "#e4572e",
        lampOff: "#5c4331",
      },
      candlelight: {
        background: "#120c07",
        surface: "#21160d",
        text: "#f4e3c1",
        mutedText: "#cdb48c",
        accent: "#e8c060",
        outline: "#e8c060",
        lampOn: "#f4b942",
        lampOff: "#4a3826",
      },
    },
    fonts: {
      display: `"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif`,
      type: `"American Typewriter", "Courier New", Courier, monospace`,
    },
    effects: { tubeGlow: true, grain: true, crackle: true },
    copy: {
      notices: {
        "audio-blocked": { opening: "The set is warm, but silent.", plain: "Your browser kept the sound off. Press Tune in again to bring it up." },
        "empty-frequency": { opening: "Only a soft hiss on this channel.", plain: "No station broadcasts here. Turn the dial back, or press Back to Godwoken Air." },
        "dead-air": { opening: "One moment, please.", plain: "The signal dropped out on this radio. It tries again by itself every few seconds." },
        "no-legal-audio": { opening: "The organist is turning the page.", plain: "No record is ready just now. The next one will play shortly." },
        "clock-degraded": { opening: "The studio clock needs winding.", plain: "Your radio keeps its own time and may run a little early or late. It will set itself right." },
        "request-network": { opening: "Your letter did not reach the station.", plain: "Please check your connection and post it again." },
        "request-retry-later": { opening: "The mail desk is full just now.", plain: "Your letter is still here. Please post it again in a little while." },
        "request-not-found": { opening: "We have no such letter on file.", plain: "The station no longer holds this request. You are welcome to write a new one." },
        unknown: { opening: "A tube has come loose.", plain: "The radio met a fault it did not expect. Press Retune to start it again." },
      },
      guide: {
        name: "Percy",
        steps: [
          { id: "tune-in", text: "Welcome, friend! I'm Percy, the station page. Press Tune in and I'll show you to a good seat by the set." },
          { id: "dial", text: "Turn the dial or use the arrow keys. A hiss means an empty channel. The lamp glows when you reach Godwoken Air at 1110." },
          { id: "request", text: "Would you like a hymn or a tune? Write a letter to the station below. The host may read your name on the air." },
        ],
      },
      labels: { backHome: "Back to Godwoken Air", dialStatic: "hiss", dialUnit: "kc", send: "Post the letter" },
    },
  },
  site: {
    title: "Godwoken Air · W9XGA 1110 kc",
    description: "A 1930s American radio station for All Hallows' Eve and All Saints' Day: hymns, parlor music and letters read on the air.",
    disclaimer: "Godwoken Air, its call letters and its hosts are fictional. The hymn tunes are in the public domain.",
  },
  requests: {
    limits: {
      displayNameMax: 32,
      dedicationMax: 200,
      ttlMs: 3_600_000,
      airLeadMs: 180_000,
      perListener: 2,
      perNetwork: 6,
      windowMs: 3_600_000,
      queueCapacity: 12,
    },
    moderationFile: "requests/moderation.json",
    cadence: 2,
  },
  contentDir: "content",
});
