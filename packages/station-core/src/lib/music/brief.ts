// Track briefs (generated-music Req 1): the LLM writes what each instrumental track is; anything it
// gets wrong falls back to a deterministic template brief. Pure apart from the injected provider.
import { termMatcher } from "../dj/copy-validator";
import { bannedSummary } from "../dj/content-rules";
import type { ContentRules, Persona } from "../dj/types";
import type { LlmProvider } from "../providers/llm/types";
import { createRng, hashSeed } from "../scheduler/prng";
import type { BlockId, LegacyBlockId } from "../scheduler/types";
import {
  bpmRangeFor,
  BPM_MAX,
  BPM_MIN,
  BRIEF_ATTEMPTS,
  BRIEF_MAX_TOKENS,
  GENERATED_ID_PREFIX,
  INSTRUMENT_MAX_CHARS,
  INSTRUMENT_MAX_WORDS,
  INSTRUMENTS_MAX,
  legacyMusicBlock,
  MAX_TRACKS_PER_BLOCK,
  MOOD_MAX_CHARS,
  MOOD_MAX_WORDS,
  TITLE_MAX_CHARS,
  TITLE_MAX_WORDS,
} from "./constants";
import type { BriefCode, TrackBrief, TrackSlot } from "./types";

/** The music pipeline plans tracks for the two legacy blocks until station-template task 9.9 reads music.briefs. */
const BLOCKS: readonly LegacyBlockId[] = ["evening", "late-night"];

/** "gen-<block>-NN" (Req 1.1). */
export function trackIdFor(blockId: BlockId, index: number): string {
  return `${GENERATED_ID_PREFIX}${blockId}-${String(index).padStart(2, "0")}`;
}

/** Planned tracks per block, in block order, with seeds derived from the run seed. Deterministic. */
export function planTracks(counts: Readonly<Partial<Record<BlockId, number>>>, seed: string): TrackSlot[] {
  const out: TrackSlot[] = [];
  for (const blockId of BLOCKS) {
    const n = Math.max(0, Math.min(MAX_TRACKS_PER_BLOCK, Math.floor(counts[blockId] ?? 0)));
    for (let index = 1; index <= n; index++) {
      const trackId = trackIdFor(blockId, index);
      out.push({ trackId, blockId, index, seed: hashSeed(`${seed}|${trackId}`) >>> 0 });
    }
  }
  return out;
}

// ---------- Validation ----------

/** Letters with spaces, apostrophes and hyphens; commas only where `commas` is true. No digits or quotes. */
const textShape = (commas: boolean) => (commas ? /^\p{L}[\p{L} '’,-]*$/u : /^\p{L}[\p{L} '’-]*$/u);
const words = (s: string) => s.split(/\s+/).filter(Boolean);
const tidy = (s: unknown) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "");
const titleKey = (s: string) => s.toLowerCase().replace(/[^\p{L}]+/gu, " ").trim();

export interface BriefContext {
  rules: ContentRules;
  /** Display names that must not be used as or inside titles. */
  reservedNames: readonly string[];
  /** Lower-cased title keys already used in this catalog; the caller adds each accepted title. */
  usedTitles: Set<string>;
}

export interface BriefCandidate {
  title: string;
  mood: string;
  tempoBpm: number;
  instruments: string[];
}

function hasBanned(text: string, rules: ContentRules): boolean {
  return rules.bannedTerms.some((t) => termMatcher(t).test(text)) || rules.bannedPatterns.some((p) => p.test(text));
}

/** Codes for every rule the candidate breaks; empty when it is a valid brief for the slot (Req 1.4). */
export function briefViolations(c: BriefCandidate, blockId: BlockId, ctx: BriefContext): BriefCode[] {
  const codes = new Set<BriefCode>();
  const t = c.title;
  // The station's own name (ContentRules.stationName) is never a title, nor are the hosts' names.
  const reserved = [ctx.rules.stationName ?? "", ...ctx.reservedNames].map(titleKey).filter((n) => n !== "");
  const titleWords = ` ${titleKey(t ?? "")} `;
  if (
    !t ||
    t.length > TITLE_MAX_CHARS ||
    words(t).length > TITLE_MAX_WORDS ||
    !textShape(false).test(t) ||
    reserved.some((n) => titleWords.includes(` ${n} `))
  ) {
    codes.add("bad-title");
  } else if (ctx.usedTitles.has(titleKey(t))) codes.add("duplicate-title");
  const m = c.mood;
  if (!m || m.length > MOOD_MAX_CHARS || words(m).length > MOOD_MAX_WORDS || !textShape(true).test(m)) codes.add("bad-mood");
  const [lo, hi] = bpmRangeFor(blockId);
  if (!Number.isInteger(c.tempoBpm) || c.tempoBpm < Math.max(BPM_MIN, lo - 10) || c.tempoBpm > Math.min(BPM_MAX, hi + 20)) codes.add("bad-tempo");
  if (
    !Array.isArray(c.instruments) ||
    c.instruments.length < 1 ||
    c.instruments.length > INSTRUMENTS_MAX ||
    c.instruments.some((i) => !i || i.length > INSTRUMENT_MAX_CHARS || words(i).length > INSTRUMENT_MAX_WORDS || !textShape(false).test(i)) ||
    new Set(c.instruments.map((i) => i.toLowerCase())).size !== c.instruments.length
  ) {
    codes.add("bad-instruments");
  }
  if ([t, m, ...(Array.isArray(c.instruments) ? c.instruments : [])].some((s) => typeof s === "string" && hasBanned(s, ctx.rules))) codes.add("banned-term");
  return [...codes];
}

/** The JSON object in an LLM reply, tolerating code fences and chatter around it (Req 1.2). */
export function parseBrief(text: string): BriefCandidate | undefined {
  if (typeof text !== "string") return undefined;
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return undefined;
  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch {
    return undefined;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>;
  const tempo = typeof o.tempoBpm === "number" ? o.tempoBpm : typeof o.tempoBpm === "string" ? Number(o.tempoBpm.trim()) : NaN;
  const instruments = Array.isArray(o.instruments)
    ? o.instruments.map(tidy)
    : typeof o.instruments === "string"
      ? o.instruments.split(",").map(tidy)
      : [];
  const title = titleCase(tidy(o.title).replace(/^["'“”‘’]+|["'“”‘’.]+$/g, ""));
  return { title, mood: tidy(o.mood), tempoBpm: Number.isFinite(tempo) ? Math.round(tempo) : NaN, instruments };
}

const SMALL_WORDS = new Set(["a", "an", "and", "at", "by", "for", "in", "of", "on", "or", "the", "to", "under", "with"]);

/** "soft amber drift" -> "Soft Amber Drift"; small words stay lower case except first. */
export function titleCase(s: string): string {
  return s
    .split(" ")
    .map((w, i) => (w && (i === 0 || !SMALL_WORDS.has(w.toLowerCase())) ? w.charAt(0).toUpperCase() + w.slice(1) : w.toLowerCase()))
    .join(" ");
}

const STOP_WORDS = new Set([...SMALL_WORDS, "is", "my", "your", "our"]);

/** Words already used in titles, most frequent first, so the LLM can avoid repeating them. */
function usedTitleWords(used: ReadonlySet<string>): string[] {
  const n = new Map<string, number>();
  for (const t of used) for (const w of t.split(" ")) if (w.length > 2 && !STOP_WORDS.has(w)) n.set(w, (n.get(w) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 24).map(([w]) => w);
}

// ---------- Prompt ----------

export const BLOCK_STYLE: Readonly<Record<LegacyBlockId, string>> = {
  evening: "warm instrumental lounge for an evening radio show: soft jazz, lo-fi and light piano",
  "late-night": "quiet instrumental ambient for a late-night radio show: slow piano, drones and music-box textures, uncanny but calm",
};

/** BLOCK_STYLE for any block id (a block the table does not name reads its evening entry). */
export function blockStyleFor(blockId: BlockId): string {
  return BLOCK_STYLE[legacyMusicBlock(blockId)];
}

/** Rendered prompt asking for one brief as a JSON object (Req 1.2). */
export function briefRequest(slot: TrackSlot, persona: Persona | undefined, ctx: BriefContext): { system: string; user: string; maxTokens: number } {
  const [lo, hi] = bpmRangeFor(slot.blockId);
  const avoid = [...ctx.usedTitles].slice(-30);
  const avoidWords = usedTitleWords(ctx.usedTitles);
  const hint = slotHints(slot);
  const system = [
    ctx.rules.stationName !== undefined
      ? `You name and describe instrumental tracks for ${ctx.rules.stationName}, a fictional radio station.`
      : "You name and describe instrumental tracks for a fictional radio station.",
    `This track plays in the ${slot.blockId} show${persona ? `, hosted by ${persona.displayName}. Host tone: ${persona.tone}` : "."}`,
    `Style: ${blockStyleFor(slot.blockId)}.`,
    "",
    "Content rules:",
    bannedSummary(ctx.rules),
  ].join("\n");
  const user = [
    "Invent one original instrumental track. Reply with one JSON object and nothing else:",
    `{"title": "...", "mood": "...", "tempoBpm": ${lo}, "instruments": ["...", "..."]}`,
    `- title: 2 to 5 words, original and fictional. Not a real song, artist, brand, place or person. No numbers, no quotes, not the station name.`,
    "- mood: a few plain words.",
    `- tempoBpm: an integer from ${lo} to ${hi}.`,
    "- instruments: 2 to 4 instruments. No vocals, no singing.",
    `- For variety, build this one around: ${hint.theme}. Lead instrument: ${hint.lead}. Aim for about ${hint.tempo} BPM.`,
    avoid.length ? `- Do not reuse these titles: ${avoid.join("; ")}.` : "",
    avoidWords.length ? `- Do not use these words in the title: ${avoidWords.join(", ")}.` : "",
  ]
    .filter(Boolean)
    .join("\n");
  return { system, user, maxTokens: BRIEF_MAX_TOKENS };
}

// ---------- Template fallback ----------

interface WordBank {
  adjectives: string[];
  nouns: string[];
  patterns: string[];
  moods: string[];
  instruments: string[][];
}

const BANK: Readonly<Record<LegacyBlockId, WordBank>> = {
  evening: {
    adjectives: ["Amber", "Velvet", "Slow", "Warm", "Golden", "Gentle", "Copper", "Lamplit", "Honey", "Quiet", "Soft", "Kindly"],
    nouns: ["Lantern", "Harbor", "Kettle", "Window", "Porch", "Tram", "Teacup", "Cardigan", "Streetlamp", "Bookshop", "Rooftop", "Armchair"],
    patterns: ["{A} {N}", "{N} at Dusk", "The {A} {N}", "{N} After Rain", "{A} {N} Waltz", "Under the {N}"],
    moods: ["warm and easy", "gently upbeat", "cozy and unhurried", "soft and glowing", "relaxed and friendly", "bright but sleepy"],
    instruments: [
      ["Rhodes piano", "upright bass", "brushed drums"],
      ["nylon guitar", "soft piano", "shaker"],
      ["muted trumpet", "Rhodes piano", "upright bass"],
      ["vibraphone", "warm pads", "brushed drums"],
      ["clarinet", "piano", "upright bass"],
      ["lo-fi piano", "vinyl crackle", "soft drums"],
    ],
  },
  "late-night": {
    adjectives: ["Pale", "Hollow", "Distant", "Silver", "Fading", "Unlit", "Midnight", "Sleepless", "Faint", "Drifting", "Hushed", "Velvet"],
    nouns: ["Hallway", "Moth", "Candle", "Lighthouse", "Attic", "Fog", "Clocktower", "Stairwell", "Orchard", "Mirror", "Corridor", "Lantern"],
    patterns: ["{A} {N}", "The {N} Hours", "{N} in the Fog", "Where the {N} Sleeps", "{A} {N} Lullaby", "Behind the {N}"],
    moods: ["calm and a little uncanny", "slow and dreamlike", "hushed and patient", "soft, strange and kind", "still, with a faint unease", "lonely but warm"],
    instruments: [
      ["felt piano", "music box", "drone pad"],
      ["bowed strings", "soft synth pad", "tape hiss"],
      ["celesta", "low cello", "distant bells"],
      ["glass harmonica", "warm drone", "sparse piano"],
      ["vibraphone", "reverb guitar", "soft pads"],
    ],
  },
};

/** The template word bank for any block id (a block the table does not name reads its evening entry). */
function bankFor(blockId: BlockId): WordBank {
  return BANK[legacyMusicBlock(blockId)];
}

const SUFFIXES = ["", " Again", " Revisited", " Reprise", " Once More"];

/** Per-slot nudges so a small model does not write the same brief fourteen times. Deterministic. */
export function slotHints(slot: TrackSlot): { theme: string; lead: string; tempo: number } {
  const bank = bankFor(slot.blockId);
  const rng = createRng("music-hint", `${slot.seed}:${slot.trackId}`);
  const [lo, hi] = bpmRangeFor(slot.blockId);
  const leads = [...new Set(bank.instruments.flat())];
  return {
    theme: `${bank.adjectives[rng.pickIndex(bank.adjectives.length)]!.toLowerCase()} ${bank.nouns[rng.pickIndex(bank.nouns.length)]!.toLowerCase()}`,
    lead: leads[rng.pickIndex(leads.length)]!,
    tempo: lo + rng.pickIndex(hi - lo + 1),
  };
}

/** A brief built only from the word bank, unique against ctx.usedTitles. Deterministic per slot (Req 1.3). */
export function templateBrief(slot: TrackSlot, ctx: BriefContext): TrackBrief {
  const bank = bankFor(slot.blockId);
  const rng = createRng("music-brief", `${slot.seed}:${slot.trackId}`);
  const pick = <T>(xs: readonly T[]) => xs[rng.pickIndex(xs.length)]!;
  const [lo, hi] = bpmRangeFor(slot.blockId);
  const mood = pick(bank.moods);
  const instruments = [...pick(bank.instruments)];
  const tempoBpm = lo + rng.pickIndex(hi - lo + 1);
  const make = (title: string): TrackBrief => ({ trackId: slot.trackId, blockId: slot.blockId, title, mood, tempoBpm, instruments, source: "template" });
  for (const suffix of SUFFIXES) {
    for (let attempt = 0; attempt < 24; attempt++) {
      const title = pick(bank.patterns).replace("{A}", pick(bank.adjectives)).replace("{N}", pick(bank.nouns)) + suffix;
      const brief = make(title);
      if (briefViolations(brief, slot.blockId, ctx).length === 0) return brief;
    }
  }
  // Exhaustive walk: still letters only, so always well-formed, and unique for any realistic catalog.
  for (const a of bank.adjectives) for (const n of bank.nouns) for (const p of bank.patterns) for (const suffix of SUFFIXES) {
    const brief = make(p.replace("{A}", a).replace("{N}", n) + suffix);
    if (briefViolations(brief, slot.blockId, ctx).length === 0) return brief;
  }
  return make(`${bank.adjectives[0]} ${bank.nouns[0]} ${slot.blockId === "evening" ? "Evening" : "Night"}`);
}

/**
 * Brief for one slot: up to BRIEF_ATTEMPTS LLM tries, then the template (Req 1.2, 1.3). The accepted
 * title is added to ctx.usedTitles.
 */
export async function resolveBrief(
  slot: TrackSlot,
  persona: Persona | undefined,
  ctx: BriefContext,
  llm: LlmProvider,
  signal: AbortSignal,
): Promise<{ brief: TrackBrief; codes: BriefCode[] }> {
  const codes: BriefCode[] = [];
  const accept = (brief: TrackBrief) => {
    ctx.usedTitles.add(titleKey(brief.title));
    return { brief, codes };
  };
  if (!llm.complete) {
    codes.push("llm-unavailable");
  } else {
    for (let attempt = 0; attempt < BRIEF_ATTEMPTS; attempt++) {
      let res;
      try {
        res = await llm.complete(briefRequest(slot, persona, ctx), signal);
      } catch {
        res = { ok: false as const, code: "llm-error" as const };
      }
      if (!res.ok) {
        codes.push("llm-failed");
        continue;
      }
      const c = parseBrief(res.text);
      if (!c) {
        codes.push("unparsable");
        continue;
      }
      const v = briefViolations(c, slot.blockId, ctx);
      if (v.length === 0) return accept({ trackId: slot.trackId, blockId: slot.blockId, ...c, source: llm.name });
      codes.push(...v);
    }
  }
  return accept(templateBrief(slot, ctx));
}

export { titleKey };
