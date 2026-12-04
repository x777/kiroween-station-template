// Kiro Community Radio: an unofficial lofi and focus station for the Kiro.dev developer community. Every value the core
// reads about the station is here; its prose (persona lines, tips, shout-outs, voice rules) is in content/. src/station.ts
// hands both to createStation, which stops the dev server, the build and the scripts on a broken value.
import { defineStation } from "@station/core/config";

const MONO = `ui-monospace, "Cascadia Mono", "SF Mono", Menlo, Consolas, "Liberation Mono", monospace`;
const TALK = ["intro", "back-announce", "station-ident", "request-read"];
/** A chord loop the browser plays, filling exactly its duration. */
const loop = (id: string, chords: number[][], bpm: number, durationMs: number) => ({ id, style: "loop" as const, chords, beatsPerChord: 4, bpm, durationMs, voice: "lofi-keys" as const, level: 0.35 });
const DAY_BEDS = [
  { file: "procedural:build-passed", durationMs: 1400 },
  { file: "procedural:lofi-loop-a", durationMs: 24000 },
];
const FOCUS_BEDS = [{ file: "procedural:lofi-loop-b", durationMs: 25600 }];

export default defineStation({
  identity: {
    name: "Kiro Community Radio",
    callSign: "~/kcr",
    tagline: "Lofi, focus and community, around the clock",
    era: "present-day community radio",
    theme: "daylight",
  },
  // 87.5 to 108.0 MHz in tenths.
  dial: { band: "FM", min: 875, max: 1080, step: 1, page: 10, station: 1042, lockOnHalfWidth: 2 },
  seed: "kiro-community-radio",
  // Starts are UTC.
  blocks: [
    {
      id: "morning-standup",
      name: "Morning Standup",
      personaId: "day-host",
      start: "06:00",
      themeName: "daylight",
      showLabel: "Morning Standup with {persona}",
      beds: DAY_BEDS,
      playlistRules: { allowDjSlots: true, minTrackGapForDj: 2 },
      segmentKinds: [...TALK, "tip", "shout-out"],
      requestCadence: 6,
    },
    {
      id: "deep-focus",
      name: "Deep Focus",
      personaId: "day-host",
      start: "08:00",
      themeName: "daylight",
      showLabel: "Deep Focus: less talk, more flow",
      beds: FOCUS_BEDS,
      playlistRules: { allowDjSlots: true, minTrackGapForDj: 2 },
      segmentKinds: ["station-ident", "request-read"],
      requestCadence: 24,
    },
    {
      id: "lunch-and-learn",
      name: "Lunch and Learn",
      personaId: "day-host",
      start: "12:00",
      themeName: "daylight",
      showLabel: "Lunch and Learn with {persona}",
      beds: DAY_BEDS,
      playlistRules: { allowDjSlots: true, minTrackGapForDj: 2 },
      segmentKinds: [...TALK, "tip"],
      requestCadence: 6,
    },
    {
      id: "afternoon-flow",
      name: "Afternoon Flow",
      personaId: "day-host",
      start: "13:00",
      themeName: "daylight",
      showLabel: "Afternoon Flow with {persona}",
      beds: DAY_BEDS,
      playlistRules: { allowDjSlots: true, minTrackGapForDj: 3 },
      segmentKinds: [...TALK, "tip"],
      requestCadence: 6,
    },
    {
      id: "community-hour",
      name: "Community Hour",
      personaId: "day-host",
      start: "17:00",
      themeName: "daylight",
      showLabel: "Community Hour with {persona}",
      beds: DAY_BEDS,
      playlistRules: { allowDjSlots: true, minTrackGapForDj: 1 },
      segmentKinds: [...TALK, "shout-out"],
      requestCadence: 12,
    },
    {
      id: "night-build",
      name: "Night Build",
      personaId: "night-host",
      start: "18:00",
      themeName: "nightshift",
      showLabel: "Night Build with {persona}",
      beds: FOCUS_BEDS,
      playlistRules: { allowDjSlots: true, minTrackGapForDj: 1 },
      segmentKinds: TALK,
      requestCadence: 72,
    },
  ],
  // Kokoro voices (Apache-2.0, reviewed in content/personas/voices.json) speak the pre-generated segments. Piper and
  // Workers AI voices join after their own licence review; the browser speaks any segment without audio.
  personas: [
    {
      id: "day-host",
      displayName: "Remy Lark",
      character: "An upbeat community host for developers: friendly, quick and practical; celebrates the community, one tip at a time.",
      promptStyle: {
        maxWords: 60,
        styleRules: ["Speak to one developer at their desk.", "Short and upbeat, no hype.", "Name no product or brand other than Kiro.", "Hand back to the music fast."],
      },
      voice: { kokoro: "af_bella", speechSynthesis: { rate: 1.05, pitch: 1.05 } },
      linesFile: "personas/day-host.lines.json",
    },
    {
      id: "night-host",
      displayName: "Theo Quill",
      character: "A calm night host for late coding sessions: low-key, kind and brief.",
      promptStyle: { maxWords: 45, styleRules: ["Speak softly and briefly.", "One idea per segment."] },
      voice: { kokoro: "am_fenrir@0.95", speechSynthesis: { rate: 0.95, pitch: 0.95 } },
      linesFile: "personas/night-host.lines.json",
    },
  ],
  segmentTypes: [
    { kind: "intro", source: "llm", placement: { betweenTracks: true, minTrackGap: 3 } },
    { kind: "back-announce", source: "llm", placement: { betweenTracks: true, minTrackGap: 3 } },
    { kind: "station-ident", source: "llm", placement: { betweenTracks: true, minTrackGap: 4 } },
    { kind: "request-read", source: "llm", placement: { betweenTracks: true, minTrackGap: 1 } },
    {
      kind: "tip",
      source: "lines",
      linesFile: "dj/lines/kiro-tips.json",
      placement: { blocks: ["morning-standup", "lunch-and-learn", "afternoon-flow"], betweenTracks: true, minTrackGap: 3 },
    },
    {
      kind: "shout-out",
      source: "lines",
      linesFile: "dj/lines/shout-outs.json",
      placement: { blocks: ["morning-standup", "community-hour"], betweenTracks: true, minTrackGap: 2 },
    },
  ],
  music: {
    tier: "generated",
    houseBand: "Kiro Community Radio House Band",
    creditText: "Some tracks on this station are machine-generated{model}.",
    briefs: {
      "morning-standup": {
        style: "bright lofi with warm keys",
        bpm: [78, 90],
        moods: ["fresh", "awake"],
        instruments: [["electric piano", "soft drums", "bass"]],
        titleWords: { adjectives: ["First", "Clean", "Early"], nouns: ["Commit", "Branch", "Coffee"], patterns: ["{A} {N}"] },
        fallbackSuffix: "Morning",
        count: 4,
      },
      "deep-focus": {
        style: "minimal ambient lofi without a lead melody",
        bpm: [64, 76],
        moods: ["steady", "clear"],
        instruments: [["soft pads", "electric piano", "muted drums"]],
        titleWords: { adjectives: ["Single", "Long", "Quiet"], nouns: ["Thread", "Tab", "Loop"], patterns: ["{A} {N}"] },
        fallbackSuffix: "Focus",
        count: 6,
      },
      "lunch-and-learn": {
        style: "easy jazzy lofi",
        bpm: [80, 92],
        moods: ["relaxed", "curious"],
        instruments: [["guitar", "upright bass", "brushed drums"]],
        titleWords: { adjectives: ["Open", "Short", "Sunny"], nouns: ["Notebook", "Bench", "Window"], patterns: ["{A} {N}", "{N} Break"] },
        fallbackSuffix: "Lunch",
        count: 3,
      },
      "afternoon-flow": {
        style: "steady chillhop",
        bpm: [82, 96],
        moods: ["flowing", "confident"],
        instruments: [["electric piano", "bass", "drums"]],
        titleWords: { adjectives: ["Smooth", "Green", "Passing"], nouns: ["Build", "Merge", "Current"], patterns: ["{A} {N}"] },
        fallbackSuffix: "Afternoon",
        count: 4,
      },
      "community-hour": {
        style: "upbeat lofi house groove",
        bpm: [96, 112],
        moods: ["friendly", "bright"],
        instruments: [["synth chords", "bass", "house drums"]],
        titleWords: { adjectives: ["Shared", "Happy", "Open"], nouns: ["Room", "Channel", "Table"], patterns: ["{A} {N}"] },
        fallbackSuffix: "Hour",
        count: 4,
      },
      "night-build": {
        style: "slow, clean lofi hip-hop with soft keys and brushed drums, no vinyl noise",
        bpm: [60, 72],
        moods: ["calm", "focused"],
        instruments: [["electric piano", "brushed drums", "upright bass"]],
        titleWords: { adjectives: ["Late", "Dim", "Patient"], nouns: ["Terminal", "Cursor", "Desk"], patterns: ["{A} {N}", "{N} Light"] },
        fallbackSuffix: "Night",
        count: 4,
      },
    },
    // Beds and stingers the browser makes itself, so they need no media file.
    procedural: {
      beds: [
        loop("lofi-loop-a", [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]], 80, 24000),
        loop("lofi-loop-b", [[57, 60, 64, 67], [50, 54, 57, 60, 64], [55, 59, 62, 66], [48, 52, 55, 59]], 75, 25600),
      ],
      stingers: [{ id: "build-passed", style: "stinger", notes: [72, 79], noteMs: 180, voice: "soft-synth", level: 0.4 }],
    },
    comfyui: { url: "http://127.0.0.1:8188", installPath: "" },
  },
  skin: {
    themes: {
      daylight: {
        background: "#f5f7f6",
        surface: "#ffffff",
        text: "#14201b",
        mutedText: "#4b5b54",
        accent: "#0a7a5f",
        outline: "#0a7a5f",
        lampOn: "#c8382a",
        lampOff: "#c3ccc8",
      },
      nightshift: {
        background: "#0e1214",
        surface: "#161c20",
        text: "#e4ebe7",
        mutedText: "#9fb0a8",
        accent: "#7ad69b",
        outline: "#7ad69b",
        lampOn: "#ff6f5e",
        lampOff: "#34403b",
      },
    },
    fonts: { display: MONO, type: MONO },
    effects: { cursorBlink: true },
    copy: {
      notices: {
        "audio-blocked": { opening: "Permission denied: audio.", plain: "Your browser kept the sound off. Press Tune in again to allow it." },
        "empty-frequency": { opening: "404: no station here.", plain: "Nothing broadcasts on this frequency. Turn the dial back, or press Back to Kiro Community Radio." },
        "dead-air": { opening: "Signal dropped, retrying.", plain: "The radio lost the audio and tries again by itself every few seconds." },
        "no-legal-audio": { opening: "Queue empty.", plain: "No playable track is ready right now. The next one starts soon." },
        "clock-degraded": { opening: "Clock drift detected.", plain: "Your radio keeps its own time and may run a little early or late. It syncs again by itself." },
        "request-network": { opening: "Request timed out.", plain: "It did not reach the station. Check your connection and send it again." },
        "request-retry-later": { opening: "429: the request line is busy.", plain: "Your request is still here. Send it again in a moment." },
        "request-not-found": { opening: "Request not found.", plain: "The station no longer has this request. Fill in a new one if you like." },
        unknown: { opening: "Unhandled exception.", plain: "The radio hit a fault it did not expect. Press Retune to restart it." },
      },
      guide: {
        name: "Tilde",
        steps: [
          { id: "tune-in", text: "Hi, I'm Tilde. Press Tune in to join the broadcast. Everyone hears the same track at the same moment." },
          { id: "dial", text: "Turn the dial or use the arrow keys. Static means no station. The lamp lights up on Kiro Community Radio at 104.2." },
          { id: "request", text: "Want a track or a shout-out? Fill in the request form. The host may read your handle on air." },
        ],
      },
      labels: { backHome: "Back to Kiro Community Radio", send: "Send request", dialUnit: "MHz" },
    },
  },
  site: {
    title: "Kiro Community Radio · ~/kcr 104.2",
    description: "Lofi and focus music for the Kiro developer community, with tips, shout-outs and listener requests.",
    disclaimer: "Kiro Community Radio is an unofficial community station. It is not affiliated with or endorsed by Kiro or Amazon Web Services.",
  },
  requests: {
    limits: {
      displayNameMax: 32,
      dedicationMax: 200,
      ttlMs: 1_800_000,
      airLeadMs: 60_000,
      perListener: 5,
      perNetwork: 15,
      windowMs: 3_600_000,
      queueCapacity: 40,
    },
    moderationFile: "requests/moderation.json",
    cadence: 6,
  },
  contentDir: "content",
});
