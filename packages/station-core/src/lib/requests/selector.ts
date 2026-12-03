// Request_Selector (Req 6). Pure and deterministic: no RNG, no ambient time (Req 6.9).
// The lead time, the TTL and the request cadence are the station's Request_Rules (station-template task 9.14): with a
// cadence, each block occurrence airs at most that many request reads; without one the reads are unbounded, as before.
import { catalogTracks } from "../dj/catalog";
import { composeRequestRead } from "../dj/request-read";
import type { ContentRules, Persona } from "../dj/types";
import type { LicenseIndex } from "../licenses/types";
import { handOffBlockIds, normalizeBlocks } from "../scheduler/block-grid";
import { findBlock } from "../scheduler/blocks";
import type { BlockConfig, BlockId, Playlist, Schedule, ScheduleItem } from "../scheduler/types";
import { DAY_MS } from "../scheduler/utc-day";
import { isRequestable } from "./catalog";
import { planSplice, fillAssetsFor, type FillAsset } from "./splice";
import type { RejectReason } from "./reject-reason";
import { DEFAULT_REQUEST_RULES, cadenceFor, type RequestRules } from "./rules";
import type { AirAssignment, AirLog, RequestRecord2 } from "./types";
import { toComposerRecord } from "./types";

export interface SelectionResult {
  assignments: AirAssignment[];
  rejections: { requestId: string; reason: RejectReason }[];
}

export interface SelectorContext {
  personas: readonly Persona[];
  blockConfig: BlockConfig;
  playlist: Playlist;
  licenses: LicenseIndex;
  rules: ContentRules;
}

export interface SelectorInput extends SelectorContext {
  active: readonly RequestRecord2[];
  airLog: AirLog;
  baseSchedule: Schedule;
  stationTime: number;
}

/** Same default as the scheduler (DEFAULT_MIN_TRACKS_BETWEEN_DJ). */
const DEFAULT_MIN_GAP = 2;

export function minTrackGap(blockConfig: BlockConfig, blockId: BlockId): number {
  const g = findBlock(blockConfig, blockId)?.playlistRules?.minTrackGapForDj;
  return Number.isInteger(g) && g! >= 0 ? g! : DEFAULT_MIN_GAP;
}

/** Playlist duration of a Catalog_Track in a block, or undefined when it is not one. */
export function catalogTrackDuration(file: string, blockId: BlockId, playlist: Playlist, licenses: LicenseIndex): number | undefined {
  if (!catalogTracks(blockId, playlist, licenses).some((t) => t.file === file)) return undefined;
  const entry = playlist.entries.find((e) => e && e.file === file && e.blockId === blockId);
  return entry && Number.isInteger(entry.durationMs) && entry.durationMs > 0 ? entry.durationMs : undefined;
}

/** Index of the base music item that starts at `ms`, or -1. */
export function musicIndexAt(items: readonly ScheduleItem[], ms: number): number {
  let lo = 0;
  let hi = items.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const s = items[mid]!.startMs;
    if (s < ms) lo = mid + 1;
    else if (s > ms) hi = mid - 1;
    else return items[mid]!.type === "music" ? mid : -1;
  }
  return -1;
}

/** The block the legacy selector protected: the late-night block, which always opens with a hand-off. */
const LEGACY_HAND_OFF_BLOCKS: ReadonlySet<BlockId> = new Set(["late-night"]);

/**
 * The hand-off sequence (broadcast-engine Req 7.8): the DJ item that opens an occurrence of a block
 * that opens with a hand-off, and the first music item after it. `handOffBlocks` are those blocks
 * (handOffBlockIds of the block config: handOffIn blocks of a grid, the legacy late-night block).
 */
export function isHandOffSlot(items: readonly ScheduleItem[], idx: number, handOffBlocks: ReadonlySet<BlockId> = LEGACY_HAND_OFF_BLOCKS): boolean {
  const it = items[idx];
  if (!it || !handOffBlocks.has(it.blockId)) return false;
  let start = idx;
  while (start > 0 && items[start - 1]!.blockId === it.blockId && items[start - 1]!.endMs === items[start]!.startMs) start--;
  if (items[start]!.type !== "dj") return false;
  for (let k = start + 1; k < idx; k++) if (items[k]!.type === "music") return false;
  return true;
}

interface Occupied {
  slotIndex: number;
  resumeIndex: number;
}

function sortCandidates(records: readonly RequestRecord2[]): RequestRecord2[] {
  return [...records].sort(
    (a, b) => a.submittedMs - b.submittedMs || (a.requestId < b.requestId ? -1 : a.requestId > b.requestId ? 1 : 0),
  );
}

/** Each block's daily window start, by block id, as the normalised block config gives it. */
function windowStarts(blockConfig: BlockConfig): (blockId: BlockId) => number {
  const starts = new Map(normalizeBlocks(blockConfig).blocks.map((b) => [b.blockId, b.startTod] as const));
  return (blockId) => starts.get(blockId) ?? 0;
}

const occurrenceKey = (blockId: BlockId, startTod: number, t: number) => `${blockId}@${Math.floor((t - startTod) / DAY_MS) * DAY_MS + startTod}`;

/**
 * The occurrence of a block that contains `t`, as a key: the block id and the latest daily start of its window at or
 * before `t`. A window that crosses midnight is one occurrence, and assignments of other days or other base Schedules
 * fall in their own occurrences.
 */
export function blockOccurrenceKey(blockConfig: BlockConfig, blockId: BlockId, t: number): string {
  return occurrenceKey(blockId, windowStarts(blockConfig)(blockId), t);
}

/**
 * Assign queued requests to Air_Slots. Existing assignments are never changed (Req 6.10).
 * Candidates are `queued` records with no assignment, by submission time then id (Req 6.1).
 * Each gets the earliest eligible slot (Req 6.2 to 6.5); a composer error rejects it (6.7, 6.8).
 * A record with no eligible slot stays queued and expires through the Status_Function.
 * A block with a request cadence (rules) takes no more reads per occurrence than the cadence, existing ones included.
 */
export function selectRequests(input: SelectorInput, rules: RequestRules = DEFAULT_REQUEST_RULES): SelectionResult {
  const { baseSchedule, stationTime, blockConfig, playlist, licenses } = input;
  const items = Array.isArray(baseSchedule?.items) ? baseSchedule.items : [];
  const assignedIds = new Set(input.airLog.assignments.map((a) => a.requestId));

  // Prefix count of music items, for "music items strictly between i and j".
  const musicBefore: number[] = [0];
  for (const it of items) musicBefore.push(musicBefore[musicBefore.length - 1]! + (it.type === "music" ? 1 : 0));
  const musicBetween = (i: number, j: number) => {
    const [a, b] = i < j ? [i, j] : [j, i];
    return Math.max(0, musicBefore[b]! - musicBefore[a + 1]!);
  };
  const djIndexes = items.flatMap((it, i) => (it.type === "dj" ? [i] : []));
  const handOffBlocks = handOffBlockIds(blockConfig);

  const fillCache = new Map<BlockId, FillAsset[]>();
  const fillFor = (b: BlockId) => {
    let f = fillCache.get(b);
    if (!f) fillCache.set(b, (f = fillAssetsFor(blockConfig, b, licenses)));
    return f;
  };

  // Ranges taken by existing assignments that fall in this schedule.
  const occupied: Occupied[] = [];
  for (const a of input.airLog.assignments) {
    const idx = musicIndexAt(items, a.airedMs);
    if (idx < 0) continue;
    const trackMs = catalogTrackDuration(a.trackFile, items[idx]!.blockId, playlist, licenses);
    const plan = trackMs ? planSplice(items, idx, a.readDurationMs, trackMs, fillFor(items[idx]!.blockId)) : null;
    occupied.push({ slotIndex: idx, resumeIndex: plan ? plan.resumeIndex : idx + 1 });
  }

  const slotOk = (idx: number, gap: number) => {
    for (const o of occupied) {
      if (idx >= o.slotIndex && idx < o.resumeIndex) return false;
      if (musicBetween(idx, o.slotIndex) < gap) return false;
    }
    for (const d of djIndexes) if (musicBetween(idx, d) < gap) return false;
    return true;
  };

  // Request reads per occurrence of each block with a cadence: the Air_Log's, then this run's (Req 8.2). The window
  // starts are read only when a cadence applies, so a station without one runs exactly as before.
  let startOf: ((blockId: BlockId) => number) | undefined;
  const occurrenceOf = (blockId: BlockId, t: number) => occurrenceKey(blockId, (startOf ??= windowStarts(blockConfig))(blockId), t);
  const reads = new Map<string, number>();
  for (const a of input.airLog.assignments) {
    if (cadenceFor(rules, a.blockId) === undefined || !Number.isFinite(a.airedMs)) continue;
    const key = occurrenceOf(a.blockId, a.airedMs);
    reads.set(key, (reads.get(key) ?? 0) + 1);
  }

  const candidates = sortCandidates(
    input.active.filter(
      (r) => !r.rejectReason && !assignedIds.has(r.requestId) && stationTime < r.submittedMs + rules.ttlMs,
    ),
  );

  const assignments: AirAssignment[] = [];
  const rejections: SelectionResult["rejections"] = [];
  const earliest = stationTime + rules.airLeadMs;

  for (const r of candidates) {
    if (!isRequestable(r.trackFile, playlist, licenses)) {
      rejections.push({ requestId: r.requestId, reason: "not_in_catalog" });
      continue;
    }
    const latest = r.submittedMs + rules.ttlMs;
    for (let idx = 0; idx < items.length; idx++) {
      const slot = items[idx]!;
      if (slot.type !== "music" || slot.startMs < earliest) continue;
      if (slot.startMs > latest) break;
      const trackMs = catalogTrackDuration(r.trackFile, slot.blockId, playlist, licenses);
      if (trackMs === undefined) continue;
      if (isHandOffSlot(items, idx, handOffBlocks)) continue;
      // A track intro announces the very next track; a request read must not replace it (generated-music Req 6).
      if (idx > 0 && items[idx - 1]!.type === "dj" && items[idx - 1]!.introFor !== undefined) continue;
      if (!slotOk(idx, minTrackGap(blockConfig, slot.blockId))) continue;
      const cadence = cadenceFor(rules, slot.blockId);
      const occurrence = cadence !== undefined ? occurrenceOf(slot.blockId, slot.startMs) : undefined;
      if (occurrence !== undefined && (reads.get(occurrence) ?? 0) >= cadence!) continue;

      const composed = composeRequestRead({
        request: toComposerRecord(r),
        slotStartMs: slot.startMs,
        personas: input.personas,
        blockConfig,
        playlist,
        licenses,
        rules: input.rules,
      });
      if (!composed.ok) {
        rejections.push({ requestId: r.requestId, reason: composed.error === "track-not-in-catalog" ? "not_in_catalog" : "read_failed" });
        break;
      }
      const read = composed.read;
      if (read.blockId !== slot.blockId) continue;
      const plan = planSplice(items, idx, read.durationMs, trackMs, fillFor(slot.blockId));
      if (!plan) continue;
      if (occupied.some((o) => o.slotIndex > idx && o.slotIndex < plan.resumeIndex)) continue;

      occupied.push({ slotIndex: idx, resumeIndex: plan.resumeIndex });
      if (occurrence !== undefined) reads.set(occurrence, (reads.get(occurrence) ?? 0) + 1);
      assignments.push({
        requestId: r.requestId,
        airedMs: slot.startMs,
        blockId: read.blockId,
        personaId: read.personaId,
        readText: read.text,
        readDurationMs: read.durationMs,
        trackFile: r.trackFile,
        assignedMs: stationTime,
      });
      break;
    }
  }
  return { assignments, rejections };
}
