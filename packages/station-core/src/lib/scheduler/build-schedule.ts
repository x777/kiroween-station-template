import { indexManifest } from "../licenses/index-manifest";
import type { LicenseIndex } from "../licenses/types";
import { normalizeBlocks, type NormalizedBlock, type NormalizedBlockConfig } from "./block-grid";
import { DAY_MS, intervalAt, midnightUtc, resolveBlockIntervals, type BlockInterval } from "./blocks";
import { DEAD_AIR_BOUND_MS } from "./constants";
import { chooseSegment, findHandOff, hasApprovedAudio, hasStoredText, isValidSegment } from "./dj-slots";
import { placementIn } from "./placement";
import { partitionPlaylist, type ApprovedTrack } from "./playlist";
import { createRng, type Rng } from "./prng";
import type {
  BlockId,
  BlockOccurrence,
  BuildResult,
  ItemType,
  ScheduleInputs,
  ScheduleItem,
  SegmentRow,
} from "./types";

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

/** Whether a segment kind may air now: its own track gap (placement minTrackGap) has passed. */
type KindReady = (kind: string) => boolean;

interface BlockRuntime {
  blockId: BlockId;
  personaId: string;
  allowDj: boolean;
  minTracksBetweenDj: number;
  /** How long the block's last item may run past the end of the block occurrence. */
  overrunBound: number;
  music: ApprovedTrack[];
  fill: FillAsset[];
  /**
   * The segment that opens a block occurrence: the block's hand-off when its kind may open the block and is ready,
   * else (with DJ slots) one of the other segments whose kind may open the block (an intro, for the base rules).
   */
  startSegment: (rng: Rng, ready: KindReady) => SegmentRow | undefined;
  /** Valid segments for a slot between two music items: those whose kind may fill one here (station-template Req 6.2). */
  midSegments: SegmentRow[];
  /** Track intros whose track is approved music of this block; each plays only right before its track (generated-music Req 5). */
  trackIntros: SegmentRow[];
  /** Music items that must play between two segments of a kind in this block (placement minTrackGap). */
  gapOf: (kind: string) => number;
  /** Some kind has a gap of its own, so the slot candidates are filtered by readiness. */
  hasKindGaps: boolean;
  lastMusicFile?: string;
  lastFillFile?: string;
}

function approvedFill(def: NormalizedBlock, licenses: LicenseIndex): FillAsset[] {
  const beds = def.beds;
  if (!Array.isArray(beds)) return [];
  const out: FillAsset[] = [];
  for (const bed of beds) {
    if (!bed || typeof bed.file !== "string" || !Number.isInteger(bed.durationMs) || bed.durationMs <= 0) continue;
    const kind = licenses.row(bed.file)?.kind;
    if (kind !== "ident" && kind !== "sfx" && kind !== "dj" && kind !== "bed") continue;
    if (!licenses.isApproved(bed.file, kind)) continue;
    out.push({ file: bed.file, type: kind === "ident" ? "ident" : "bed", durationMs: bed.durationMs });
  }
  return out;
}

function blockRuntime(def: NormalizedBlock, config: NormalizedBlockConfig, inputs: ScheduleInputs, licenses: LicenseIndex, music: ApprovedTrack[]): BlockRuntime {
  const blockId = def.blockId;
  const personaId = def.personaId ?? blockId;
  const allowDj = def.playlistRules?.allowDjSlots === true;
  const gap = def.playlistRules?.minTrackGapForDj;
  // Where each kind may air in this block (station-template Req 6.2): the station's segment types, else the base
  // engine's rules, under which every lookup below selects exactly the segments it always selected.
  const place = placementIn(config, def);
  const valid = (Array.isArray(inputs.segments?.segments) ? inputs.segments.segments : []).filter(
    (s) => isValidSegment(s, licenses, blockId, personaId) && place(s.kind) !== undefined,
  );
  const blockMusic = music.filter((t) => t.blockId === blockId);
  // Track intros never stand in for a generic segment; intros of missing tracks are ignored.
  const segments = valid.filter((s) => s.trackFile === undefined);
  const between = (s: SegmentRow) => s.kind !== "hand-off" && place(s.kind)!.between;
  const trackIntros = allowDj ? valid.filter((s) => s.trackFile !== undefined && between(s) && blockMusic.some((t) => t.file === s.trackFile)) : [];
  const opens = (s: SegmentRow) => place(s.kind)!.opens;
  const handOff = findHandOff(segments.filter(opens), blockId, personaId);
  const openers = segments.filter((s) => s.kind !== "hand-off" && opens(s));
  const gapOf = (kind: string) => place(kind)?.minTrackGap ?? 0;
  return {
    blockId,
    personaId,
    allowDj,
    minTracksBetweenDj: Number.isInteger(gap) && gap! >= 0 ? gap! : DEFAULT_MIN_TRACKS_BETWEEN_DJ,
    // A block may overrun by its own overrunMs, else by its longest approved track (station-template design, "Block
    // grid engine"): the legacy late-night block carries lateNightOverrunMs, evening has none.
    overrunBound: def.overrunMs ?? blockMusic.reduce((m, t) => Math.max(m, t.durationMs), 0),
    music: blockMusic,
    fill: approvedFill(def, licenses),
    // A hand-off always opens its block when one exists (Req 7.8). Segment planning gives one to every block with
    // handOffIn (the legacy late-night block normalises to handOffIn); the two-block engine let any block's hand-off
    // open it, and the legacy-equivalence property (station-template Property 5) keeps that. The other openers (the
    // intros, under the base rules) only with DJ slots.
    startSegment: (rng, ready) =>
      handOff && ready(handOff.kind) ? handOff : allowDj ? chooseSegment(rng, openers.filter((s) => ready(s.kind))) : undefined,
    midSegments: allowDj ? segments.filter(between) : [],
    trackIntros,
    gapOf,
    hasKindGaps: valid.some((s) => gapOf(s.kind) > 0),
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
 * depends on more than one previous day. Each item must end within its block's limit
 * min(next midnight, end of the block occurrence + overrun bound), where the overrun bound is
 * the block's overrunMs, else its longest approved track (station-template Req 5.3). For the
 * legacy two blocks that is: late-night items by window end + lateNightOverrunMs (Req 7.5),
 * evening items by the next late-night start + the longest approved evening track (Req 7.7).
 * When no music fits, approved idents/beds (cut to fit if needed) and single silences
 * no longer than DEAD_AIR_BOUND_MS fill the rest (Req 4.5, 5.2-5.4).
 *
 * DJ items go only where their kind may air (station-template Req 6.2, scheduler/placement.ts):
 * with the block config's segment types, a kind opens a block occurrence only with atBlockStart,
 * fills a slot between two music items only with betweenTracks, airs only in the blocks its
 * placement names and that run it, and waits for its own minTrackGap of music items. Without
 * segment types, the base rules: the hand-off, else an intro, opens a block, and every other kind
 * fills slots.
 */
export function buildSchedule(inputs: ScheduleInputs): BuildResult {
  return buildScheduleOn(inputs, resolveBlockIntervals(inputs.scheduleDate, inputs.blockConfig));
}

/**
 * buildSchedule on a given interval source. The legacy-equivalence property (station-template Property 5) runs it on
 * the frozen two-block resolver and on the N-block grid and requires the same Schedule.
 */
export function buildScheduleOn(inputs: ScheduleInputs, intervals: readonly BlockInterval[]): BuildResult {
  const config = normalizeBlocks(inputs.blockConfig);
  const licenses = indexManifest(inputs.manifest, inputs.licencePolicy);
  const { approved, excluded } = partitionPlaylist(inputs.playlist, licenses, config.blocks.map((b) => b.blockId));
  const rng = createRng(inputs.scheduleDate, inputs.seed);
  const dayStart = midnightUtc(inputs.scheduleDate);
  const dayEnd = dayStart + DAY_MS;

  const blocks = new Map<BlockId, BlockRuntime>();
  for (const def of config.blocks) blocks.set(def.blockId, blockRuntime(def, config, inputs, licenses, approved));
  // A block with no fill of its own borrows every block's idents/beds, in config order.
  const allFill = [...blocks.values()].flatMap((b) => b.fill);
  for (const b of blocks.values()) if (b.fill.length === 0) b.fill = allFill;

  const carry = validCarryOver(inputs, dayStart);
  const items: ScheduleItem[] = [];
  let cursor = carry ? carry.endMs : dayStart;
  let prevBlock: BlockId = carry ? carry.blockId : (intervalAt(dayStart - 1, intervals)?.blockId ?? config.blocks[0]?.blockId ?? "");
  let prevType: ItemType | null = carry ? carry.type : null;
  let musicSinceDj = carry?.type === "dj" ? 0 : Number.MAX_SAFE_INTEGER;
  // Each kind's own track gap (placement minTrackGap): music items so far, and that count when the kind last aired.
  let musicPlayed = 0;
  const kindAiredAt = new Map<string, number>();
  const carriedKind =
    carry?.type === "dj" && Array.isArray(inputs.segments?.segments) ? inputs.segments.segments.find((s) => s && s.segmentId === carry.segmentId)?.kind : undefined;
  if (typeof carriedKind === "string") kindAiredAt.set(carriedKind, 0);
  const readyIn = (b: BlockRuntime): KindReady => (kind) => {
    const gap = b.gapOf(kind);
    const aired = kindAiredAt.get(kind);
    return gap <= 0 || aired === undefined || musicPlayed - aired >= gap;
  };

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
    if (item.type === "music") {
      musicSinceDj++;
      musicPlayed++;
    }
    if (item.type === "dj") musicSinceDj = 0;
  };

  const pushDj = (b: BlockRuntime, s: SegmentRow) => {
    kindAiredAt.set(s.kind, musicPlayed);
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
    const iv = intervalAt(cursor, intervals);
    const b = iv && blocks.get(iv.blockId);
    // Intervals from this config always cover the day and name its blocks; anything else cannot be scheduled.
    if (!iv || !b) break;
    const blockStart = prevBlock !== b.blockId;
    const limit = Math.min(dayEnd, iv.endMs + b.overrunBound);
    const fitsAt = (start: number) => b.music.filter((t) => start + t.durationMs <= limit);
    const ready = readyIn(b);

    // 1. First item of a block occurrence: hand-off or another opening kind, such as an intro (Req 7.8, 9.5).
    if (blockStart && prevType !== "dj") {
      const s = b.startSegment(rng, ready);
      if (s && cursor + s.durationMs <= limit) {
        pushDj(b, s);
        continue;
      }
    }

    // 2. Music, optionally preceded by a DJ slot between two music items (Req 9.5, 9.6). Only kinds whose own track
    //    gap has passed are candidates (station-template Req 6.2).
    const fits = fitsAt(cursor);
    if (fits.length) {
      const mids = b.hasKindGaps ? b.midSegments.filter((s) => ready(s.kind)) : b.midSegments;
      const intros = b.hasKindGaps ? b.trackIntros.filter((s) => ready(s.kind)) : b.trackIntros;
      if (prevType === "music" && musicSinceDj >= b.minTracksBetweenDj && (mids.length || intros.length) && rng.nextFloat() < DJ_SLOT_CHANCE) {
        // A track intro is a candidate only when its own track fits right after it (generated-music Req 5.1).
        const linked = intros.filter((t) => {
          const after = cursor + t.durationMs;
          return after < iv.endMs && fitsAt(after).some((m) => m.file === t.trackFile);
        });
        const pool = linked.length ? [...mids, ...linked] : mids;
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
    blockOccurrences: occurrencesOf(items),
  };
}

/** Runs of items with the same block id (Req 8.2). */
export function occurrencesOf(items: readonly ScheduleItem[]): BlockOccurrence[] {
  const out: BlockOccurrence[] = [];
  for (const it of items) {
    const last = out[out.length - 1];
    if (last && last.blockId === it.blockId) last.endMs = it.endMs;
    else out.push({ blockId: it.blockId, personaId: it.personaId ?? it.blockId, startMs: it.startMs, endMs: it.endMs });
  }
  return out;
}
