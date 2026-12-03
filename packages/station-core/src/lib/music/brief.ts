// Track briefs (generated-music Req 1): the LLM writes what each instrumental track is; anything it
// gets wrong falls back to a deterministic template brief. Pure apart from the injected provider.
// Each block's style, tempo range, moods, instruments and title words are music.briefs.<block> of the station
// config (station-template task 9.9; Req 2.1, 3.7): the core holds no station's word bank.
import type { MusicBriefConfig } from "../config/schema";
import { termMatcher } from "../dj/copy-validator";
import { bannedSummary } from "../dj/content-rules";
import type { ContentRules, Persona } from "../dj/types";
import type { LlmProvider } from "../providers/llm/types";
import { createRng, hashSeed } from "../scheduler/prng";
import type { BlockId } from "../scheduler/types";
import {
  BPM_MAX,
  BPM_MIN,
  BRIEF_ATTEMPTS,
  BRIEF_MAX_TOKENS,
  GENERATED_ID_PREFIX,
  INSTRUMENT_MAX_CHARS,
  INSTRUMENT_MAX_WORDS,
  INSTRUMENTS_MAX,
  MAX_TRACKS_PER_BLOCK,
  MOOD_MAX_CHARS,
  MOOD_MAX_WORDS,
  TITLE_MAX_CHARS,
  TITLE_MAX_WORDS,
} from "./constants";
import type { BriefCode, TrackBrief, TrackSlot } from "./types";

/** music.briefs of a station config, keyed by block id: each block's style, tempo range, moods, instruments and title words. */
export type MusicBriefs = Readonly<Record<BlockId, MusicBriefConfig>>;

/** The brief of a block. Tracks are planned only for blocks with a brief, so a missing one is the caller's error. */
export function briefOf(briefs: MusicBriefs, blockId: BlockId): MusicBriefConfig {
  const brief = Object.hasOwn(briefs, blockId) ? briefs[blockId] : undefined;
  if (!brief) throw new Error(`no music brief for block "${blockId}"; add music.briefs["${blockId}"] to the station config`);
  return brief;
}

/** "gen-<block>-NN" (Req 1.1). */
export function trackIdFor(blockId: BlockId, index: number): string {
  return `${GENERATED_ID_PREFIX}${blockId}-${String(index).padStart(2, "0")}`;
}

/**
 * Planned tracks per block, in the order `counts` names the blocks (the script names them in music.briefs order),
 * with seeds derived from the run seed. Deterministic.
 */
export function planTracks(counts: Readonly<Partial<Record<BlockId, number>>>, seed: string): TrackSlot[] {
  const out: TrackSlot[] = [];
  for (const [blockId, count] of Object.entries(counts)) {
    const n = Math.max(0, Math.min(MAX_TRACKS_PER_BLOCK, Math.floor(count ?? 0)));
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
  /** music.briefs of the station config: each block's tempo range, style and template word bank. */
  briefs: MusicBriefs;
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
  const [lo, hi] = briefOf(ctx.briefs, blockId).bpm;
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

/** Rendered prompt asking for one brief as a JSON object (Req 1.2), in the style and tempo range of the slot's block. */
export function briefRequest(slot: TrackSlot, persona: Persona | undefined, ctx: BriefContext): { system: string; user: string; maxTokens: number } {
  const brief = briefOf(ctx.briefs, slot.blockId);
  const [lo, hi] = brief.bpm;
  const avoid = [...ctx.usedTitles].slice(-30);
  const avoidWords = usedTitleWords(ctx.usedTitles);
  const hint = slotHints(slot, brief);
  const system = [
    ctx.rules.stationName !== undefined
      ? `You name and describe instrumental tracks for ${ctx.rules.stationName}, a fictional radio station.`
      : "You name and describe instrumental tracks for a fictional radio station.",
    `This track plays in the ${slot.blockId} show${persona ? `, hosted by ${persona.displayName}. Host tone: ${persona.tone}` : "."}`,
    `Style: ${brief.style}.`,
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

const SUFFIXES = ["", " Again", " Revisited", " Reprise", " Once More"];

/** Per-slot nudges so a small model does not write the same brief fourteen times, from the block's brief. Deterministic. */
export function slotHints(slot: TrackSlot, brief: MusicBriefConfig): { theme: string; lead: string; tempo: number } {
  const { adjectives, nouns } = brief.titleWords;
  const rng = createRng("music-hint", `${slot.seed}:${slot.trackId}`);
  const [lo, hi] = brief.bpm;
  const leads = [...new Set(brief.instruments.flat())];
  return {
    theme: `${adjectives[rng.pickIndex(adjectives.length)]!.toLowerCase()} ${nouns[rng.pickIndex(nouns.length)]!.toLowerCase()}`,
    lead: leads[rng.pickIndex(leads.length)]!,
    tempo: lo + rng.pickIndex(hi - lo + 1),
  };
}

/**
 * A brief built only from the block's word bank (its moods, instrument sets and title words), unique against
 * ctx.usedTitles. Deterministic per slot (Req 1.3).
 */
export function templateBrief(slot: TrackSlot, ctx: BriefContext): TrackBrief {
  const bank = briefOf(ctx.briefs, slot.blockId);
  const { adjectives, nouns, patterns } = bank.titleWords;
  const rng = createRng("music-brief", `${slot.seed}:${slot.trackId}`);
  const pick = <T>(xs: readonly T[]) => xs[rng.pickIndex(xs.length)]!;
  const [lo, hi] = bank.bpm;
  const mood = pick(bank.moods);
  const instruments = [...pick(bank.instruments)];
  const tempoBpm = lo + rng.pickIndex(hi - lo + 1);
  const make = (title: string): TrackBrief => ({ trackId: slot.trackId, blockId: slot.blockId, title, mood, tempoBpm, instruments, source: "template" });
  for (const suffix of SUFFIXES) {
    for (let attempt = 0; attempt < 24; attempt++) {
      const title = pick(patterns).replace("{A}", pick(adjectives)).replace("{N}", pick(nouns)) + suffix;
      const brief = make(title);
      if (briefViolations(brief, slot.blockId, ctx).length === 0) return brief;
    }
  }
  // Exhaustive walk: still letters only, so always well-formed, and unique for any realistic catalog.
  for (const a of adjectives) for (const n of nouns) for (const p of patterns) for (const suffix of SUFFIXES) {
    const brief = make(p.replace("{A}", a).replace("{N}", n) + suffix);
    if (briefViolations(brief, slot.blockId, ctx).length === 0) return brief;
  }
  return make(`${adjectives[0]} ${nouns[0]} ${bank.fallbackSuffix}`);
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
