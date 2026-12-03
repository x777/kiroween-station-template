// Today's two-block model, frozen as the test-only oracle of the legacy-equivalence property (station-template task
// 8.1, Property 5; Req 5.5, 17.4). The bodies are verbatim copies taken before the N-block grid replaced them:
// resolveBlockIntervals from scheduler/blocks.ts, lateWindow and lateOccurrence from scheduler/testing/helpers.ts,
// and buildSchedule with its helpers from scheduler/build-schedule.ts. Only names and type annotations changed
// (a `legacy` prefix, LegacyBlockId where a record is keyed by the two blocks). Never edit them to follow the engine:
// a difference from the engine is what the property is there to find. legacyAsGrid at the end is a converter for the
// property, not a copy.
import { indexManifest } from "../../licenses/index-manifest";
import type { LicenseIndex } from "../../licenses/types";
import { DAY_MS, findBlock, intervalAt, lateNightWindow, midnightUtc, type BlockInterval } from "../blocks";
import { DEAD_AIR_BOUND_MS, LATE_NIGHT_OVERRUN_MS } from "../constants";
import { chooseSegment, findHandOff, hasApprovedAudio, hasStoredText, isValidSegment } from "../dj-slots";
import { partitionPlaylist, type ApprovedTrack } from "../playlist";
import { createRng, type Rng } from "../prng";
import type {
  BlockConfig,
  BlockDefinition,
  BlockId,
  BlockOccurrence,
  BuildResult,
  ItemType,
  LegacyBlockId,
  ScheduleInputs,
  ScheduleItem,
  SegmentRow,
} from "../types";

// ---------- resolveBlockIntervals (scheduler/blocks.ts) ----------

/**
 * Absolute block intervals around a date: from midnight of the previous day to midnight
 * two days later, so a late-night window that crosses midnight is one whole interval.
 * `evening` is the complement of `late-night`. Every instant in range maps to one block.
 */
export function legacyResolveBlockIntervals(date: string, config: BlockConfig): BlockInterval[] {
  const dayStart = midnightUtc(date);
  const from = dayStart - DAY_MS;
  const to = dayStart + 2 * DAY_MS;
  const w = lateNightWindow(config);
  if (!w) return [{ blockId: "evening", startMs: from, endMs: to }];

  const late: BlockInterval[] = [];
  for (let d = -2; d <= 2; d++) {
    const base = dayStart + d * DAY_MS;
    const start = base + w.startTod;
    const end = w.startTod < w.endTod ? base + w.endTod : base + DAY_MS + w.endTod;
    const s = Math.max(start, from);
    const e = Math.min(end, to);
    if (s < e) late.push({ blockId: "late-night", startMs: s, endMs: e });
  }
  late.sort((a, b) => a.startMs - b.startMs);

  const out: BlockInterval[] = [];
  let cursor = from;
  for (const iv of late) {
    if (iv.startMs > cursor) out.push({ blockId: "evening", startMs: cursor, endMs: iv.startMs });
    out.push(iv);
    cursor = iv.endMs;
  }
  if (cursor < to) out.push({ blockId: "evening", startMs: cursor, endMs: to });
  return out;
}

// ---------- lateWindow and lateOccurrence (scheduler/testing/helpers.ts) ----------

const DAY = 86_400_000;
const tod = (ms: number) => ((ms % DAY) + DAY) % DAY;
const hhmm = (s: string) => (Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5))) * 60_000;

export function legacyLateWindow(config: BlockConfig): { s: number; e: number } | null {
  const w = config.blocks.find((b) => b.blockId === "late-night")?.window;
  if (!w) return null;
  const s = hhmm(w.startHhMm);
  const e = hhmm(w.endHhMm);
  return s === e ? null : { s, e };
}

/** [start, end) of the late-night window occurrence containing ms (ms must be inside). */
export function legacyLateOccurrence(ms: number, config: BlockConfig): { startMs: number; endMs: number } {
  const w = legacyLateWindow(config)!;
  const day = ms - tod(ms);
  if (w.s < w.e) return { startMs: day + w.s, endMs: day + w.e };
  return tod(ms) >= w.s ? { startMs: day + w.s, endMs: day + DAY + w.e } : { startMs: day - DAY + w.s, endMs: day + w.e };
}

// ---------- buildSchedule (scheduler/build-schedule.ts) ----------

/** Chance of a mid-block DJ slot once enough music has played since the last one. */
const DJ_SLOT_CHANCE = 0.5;
const DEFAULT_MIN_TRACKS_BETWEEN_DJ = 2;
/** Safety stop for malformed inputs; a real day needs far fewer items. */
const MAX_ITEMS_PER_DAY = 200_000;

interface FillAsset {
  file: string;
  type: "ident" | "bed";
  durationMs: number;
}

interface BlockRuntime {
  blockId: BlockId;
  personaId: string;
  allowDj: boolean;
  minTracksBetweenDj: number;
  music: ApprovedTrack[];
  fill: FillAsset[];
  /** Valid segments for the first item of a block occurrence (hand-off preferred, then intro). */
  startSegment: (rng: Rng) => SegmentRow | undefined;
  /** Valid segments for a slot between two music items. */
  midSegments: SegmentRow[];
  /** Track intros whose track is approved music of this block; each plays only right before its track (generated-music Req 5). */
  trackIntros: SegmentRow[];
  lastMusicFile?: string;
  lastFillFile?: string;
}

function approvedFill(config: BlockConfig, blockId: BlockId, licenses: LicenseIndex): FillAsset[] {
  const beds = findBlock(config, blockId)?.beds;
  if (!Array.isArray(beds)) return [];
  const out: FillAsset[] = [];
  for (const bed of beds) {
    if (!bed || typeof bed.file !== "string" || !Number.isInteger(bed.durationMs) || bed.durationMs <= 0) continue;
    const kind = licenses.row(bed.file)?.kind;
    if (kind !== "ident" && kind !== "sfx" && kind !== "dj") continue;
    if (!licenses.isApproved(bed.file, kind)) continue;
    out.push({ file: bed.file, type: kind === "ident" ? "ident" : "bed", durationMs: bed.durationMs });
  }
  return out;
}

function blockRuntime(
  blockId: BlockId,
  inputs: ScheduleInputs,
  licenses: LicenseIndex,
  music: ApprovedTrack[],
): BlockRuntime {
  const def = findBlock(inputs.blockConfig, blockId);
  const personaId = def?.personaId ?? blockId;
  const allowDj = def?.playlistRules?.allowDjSlots === true;
  const gap = def?.playlistRules?.minTrackGapForDj;
  const valid = (Array.isArray(inputs.segments?.segments) ? inputs.segments.segments : []).filter((s) =>
    isValidSegment(s, licenses, blockId, personaId),
  );
  const blockMusic = music.filter((t) => t.blockId === blockId);
  // Track intros never stand in for a generic segment; intros of missing tracks are ignored.
  const segments = valid.filter((s) => s.trackFile === undefined);
  const trackIntros = allowDj ? valid.filter((s) => s.trackFile !== undefined && s.kind !== "hand-off" && blockMusic.some((t) => t.file === s.trackFile)) : [];
  const handOff = findHandOff(segments, blockId, personaId);
  const intros = segments.filter((s) => s.kind === "intro");
  return {
    blockId,
    personaId,
    allowDj,
    minTracksBetweenDj: Number.isInteger(gap) && gap! >= 0 ? gap! : DEFAULT_MIN_TRACKS_BETWEEN_DJ,
    music: blockMusic,
    fill: approvedFill(inputs.blockConfig, blockId, licenses),
    // A hand-off always opens its block when one exists (Req 7.8); intros only when DJ slots are on.
    startSegment: (rng) => handOff ?? (allowDj ? chooseSegment(rng, intros) : undefined),
    midSegments: allowDj ? segments.filter((s) => s.kind !== "hand-off") : [],
    trackIntros,
  };
}

function validCarryOver(inputs: ScheduleInputs, dayStart: number): ScheduleItem | undefined {
  const c = inputs.carryOverItem;
  if (!c || !Number.isInteger(c.endMs)) return undefined;
  return c.endMs >= dayStart && c.endMs < dayStart + DAY_MS ? c : undefined;
}

/**
 * Build one UTC day of programme. Pure: reads only `inputs` (Req 3.8).
 *
 * The timeline is contiguous from midnight (or the carry-over item's end) and every item
 * ends at or before the next midnight, so a day never overruns and the next day never
 * depends on more than one previous day. Each item must end within a limit:
 * - late-night items: window end + LATE_NIGHT_OVERRUN_MS (Req 7.5);
 * - evening items: next late-night start + longest approved evening track (Req 7.7);
 * - every item: next midnight.
 * When no music fits, approved idents/beds (cut to fit if needed) and single silences
 * no longer than DEAD_AIR_BOUND_MS fill the rest (Req 4.5, 5.2-5.4).
 */
export function legacyBuildSchedule(inputs: ScheduleInputs): BuildResult {
  const licenses = indexManifest(inputs.manifest);
  const { approved, excluded } = partitionPlaylist(inputs.playlist, licenses);
  const rng = createRng(inputs.scheduleDate, inputs.seed);
  const dayStart = midnightUtc(inputs.scheduleDate);
  const dayEnd = dayStart + DAY_MS;
  const intervals = legacyResolveBlockIntervals(inputs.scheduleDate, inputs.blockConfig);
  const overrunCfg = inputs.blockConfig.lateNightOverrunMs;
  const overrun = Number.isInteger(overrunCfg) && overrunCfg! >= 0 ? overrunCfg! : LATE_NIGHT_OVERRUN_MS;

  const blocks: Record<LegacyBlockId, BlockRuntime> = {
    evening: blockRuntime("evening", inputs, licenses, approved),
    "late-night": blockRuntime("late-night", inputs, licenses, approved),
  };
  // A block with no fill of its own borrows the other block's idents/beds.
  const allFill = [...blocks.evening.fill, ...blocks["late-night"].fill];
  for (const b of Object.values(blocks)) if (b.fill.length === 0) b.fill = allFill;

  const longestEvening = blocks.evening.music.reduce((m, t) => Math.max(m, t.durationMs), 0);

  const carry = validCarryOver(inputs, dayStart);
  const items: ScheduleItem[] = [];
  let cursor = carry ? carry.endMs : dayStart;
  let prevBlock: BlockId = carry ? carry.blockId : (intervalAt(dayStart - 1, intervals)?.blockId ?? "evening");
  let prevType: ItemType | null = carry ? carry.type : null;
  let musicSinceDj = carry?.type === "dj" ? 0 : Number.MAX_SAFE_INTEGER;

  const push = (b: BlockRuntime, fields: Omit<ScheduleItem, "id" | "startMs" | "endMs" | "blockId" | "personaId">) => {
    const item: ScheduleItem = {
      id: `${inputs.scheduleDate}#${items.length}`,
      ...fields,
      startMs: cursor,
      endMs: cursor + fields.durationMs,
      blockId: b.blockId,
      personaId: b.personaId,
    };
    items.push(item);
    cursor = item.endMs;
    prevBlock = b.blockId;
    prevType = item.type;
    if (item.type === "music") musicSinceDj++;
    if (item.type === "dj") musicSinceDj = 0;
  };

  const pushDj = (b: BlockRuntime, s: SegmentRow) => {
    push(b, {
      type: "dj",
      ...(hasApprovedAudio(s, licenses) ? { assetFile: s.assetFile } : {}),
      durationMs: s.durationMs,
      segmentId: s.segmentId,
      ...(hasStoredText(s) ? { speechText: s.text } : {}),
      ...(s.trackFile !== undefined ? { introFor: s.trackFile } : {}),
    });
  };

  const pushMusic = (b: BlockRuntime, t: ApprovedTrack) => {
    b.lastMusicFile = t.file;
    push(b, { type: "music", assetFile: t.file, durationMs: t.durationMs, title: t.title, artist: t.artist });
  };

  const pickTrack = (b: BlockRuntime, fits: ApprovedTrack[]) => {
    const fresh = fits.length > 1 ? fits.filter((t) => t.file !== b.lastMusicFile) : fits;
    return rng.weightedPick(fresh.length ? fresh : fits, (t) => t.weight)!;
  };

  while (cursor < dayEnd && items.length < MAX_ITEMS_PER_DAY) {
    const iv = intervalAt(cursor, intervals)!;
    const b = blocks[iv.blockId as LegacyBlockId];
    const blockStart = prevBlock !== b.blockId;
    const limit = Math.min(dayEnd, iv.endMs + (b.blockId === "late-night" ? overrun : longestEvening));
    const fitsAt = (start: number) => b.music.filter((t) => start + t.durationMs <= limit);

    // 1. First item of a block occurrence: hand-off or intro (Req 7.8, 9.5).
    if (blockStart && prevType !== "dj") {
      const s = b.startSegment(rng);
      if (s && cursor + s.durationMs <= limit) {
        pushDj(b, s);
        continue;
      }
    }

    // 2. Music, optionally preceded by a DJ slot between two music items (Req 9.5, 9.6).
    const fits = fitsAt(cursor);
    if (fits.length) {
      if (prevType === "music" && musicSinceDj >= b.minTracksBetweenDj && (b.midSegments.length || b.trackIntros.length) && rng.nextFloat() < DJ_SLOT_CHANCE) {
        // A track intro is a candidate only when its own track fits right after it (generated-music Req 5.1).
        const linked = b.trackIntros.filter((t) => {
          const after = cursor + t.durationMs;
          return after < iv.endMs && fitsAt(after).some((m) => m.file === t.trackFile);
        });
        const pool = linked.length ? [...b.midSegments, ...linked] : b.midSegments;
        const s = chooseSegment(rng, pool);
        if (s && s.trackFile !== undefined) {
          pushDj(b, s);
          pushMusic(b, b.music.find((m) => m.file === s.trackFile)!);
          continue;
        }
        if (!s) {
          pushMusic(b, pickTrack(b, fits));
          continue;
        }
        const afterDj = cursor + s.durationMs;
        // Keep the following music inside the same block occurrence; otherwise omit the slot (Req 9.7).
        const fitsAfter = afterDj < iv.endMs ? fitsAt(afterDj) : [];
        if (fitsAfter.length) {
          pushDj(b, s);
          pushMusic(b, pickTrack(b, fitsAfter));
          continue;
        }
      }
      pushMusic(b, pickTrack(b, fits));
      continue;
    }

    // 3. No music fits: bounded silence, else idents/beds cut to fit (Req 4.5, 5.2-5.4).
    const remaining = limit - cursor;
    if (remaining <= DEAD_AIR_BOUND_MS && prevType !== "silence") {
      push(b, { type: "silence", durationMs: remaining });
      continue;
    }
    if (b.fill.length) {
      const whole = b.fill.filter((f) => f.durationMs <= remaining);
      const pool = whole.length ? whole : b.fill;
      const fresh = pool.length > 1 ? pool.filter((f) => f.file !== b.lastFillFile) : pool;
      const f = fresh[rng.pickIndex(fresh.length)]!;
      b.lastFillFile = f.file;
      push(b, { type: f.type, assetFile: f.file, durationMs: Math.min(f.durationMs, remaining) });
      continue;
    }
    // Degenerate input with no legal audio at all: only bounded silence is possible.
    push(b, { type: "silence", durationMs: Math.min(remaining, DEAD_AIR_BOUND_MS) });
  }

  return {
    schedule: { date: inputs.scheduleDate, seed: inputs.seed, items },
    excluded,
    blockOccurrences: legacyOccurrencesOf(items),
  };
}

/** Runs of items with the same block id (Req 8.2). */
export function legacyOccurrencesOf(items: readonly ScheduleItem[]): BlockOccurrence[] {
  const out: BlockOccurrence[] = [];
  for (const it of items) {
    const last = out[out.length - 1];
    if (last && last.blockId === it.blockId) last.endMs = it.endMs;
    else out.push({ blockId: it.blockId, personaId: it.personaId ?? it.blockId, startMs: it.startMs, endMs: it.endMs });
  }
  return out;
}

// ---------- The legacy config written as a Block_Grid (not a copy of engine code) ----------

/**
 * A legacy two-block config written as a Block_Grid (station-template Req 5.5): late-night starts at its window start,
 * opens with a hand-off and carries the late-night overrun (lateNightOverrunMs, else LATE_NIGHT_OVERRUN_MS); evening
 * starts at the window end and has no overrunMs, so it overruns by its longest approved track. The config needs both
 * blocks and a non-empty window, as arbScheduleInputs builds it.
 */
export function legacyAsGrid(config: BlockConfig): BlockConfig {
  const w = config.blocks.find((b) => b.blockId === "late-night")?.window;
  if (!w || w.startHhMm === w.endHhMm) throw new Error("legacyAsGrid needs a non-empty late-night window");
  const cfg = config.lateNightOverrunMs;
  const overrunMs = Number.isInteger(cfg) && cfg! >= 0 ? cfg! : LATE_NIGHT_OVERRUN_MS;
  return {
    blocks: config.blocks.map((b): BlockDefinition => {
      const def: BlockDefinition = { blockId: b.blockId, personaId: b.personaId, beds: b.beds, playlistRules: b.playlistRules };
      return b.blockId === "late-night" ? { ...def, start: w.startHhMm, handOffIn: true, overrunMs } : { ...def, start: w.endHhMm };
    }),
  };
}
