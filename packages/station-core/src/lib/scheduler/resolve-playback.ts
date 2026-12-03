import type { LicenseKind } from "../licenses/types";
import { findBlock } from "./blocks";
import { DEAD_AIR_BOUND_MS } from "./constants";
import type { BlockId, EpochMs, ItemType, NowPlaying, ResolveContext, Schedule, ScheduleItem } from "./types";
import { speechUnavailableKey } from "./unavailable";

interface Candidate {
  type: "music" | "ident" | "bed";
  file: string;
  durationMs: number;
  title?: string;
  artist?: string;
}

/** Largest instant a JS Date can hold; past this, float spacing breaks millisecond maths. */
const MAX_EPOCH_MS = 8.64e15;

const isValidTime = (t: unknown): t is number => typeof t === "number" && Number.isFinite(t) && Math.abs(t) <= MAX_EPOCH_MS;

/** Any block of the grid: the Config_Validator owns which ids exist (station-template Req 5). */
const isBlockId = (b: unknown): b is BlockId => typeof b === "string" && b !== "";

function isWellFormed(it: unknown): it is ScheduleItem {
  if (!it || typeof it !== "object") return false;
  const r = it as ScheduleItem;
  return (
    typeof r.id === "string" &&
    Number.isFinite(r.startMs) &&
    Number.isFinite(r.endMs) &&
    r.endMs > r.startMs &&
    isBlockId(r.blockId) &&
    ["music", "dj", "ident", "bed", "silence"].includes(r.type)
  );
}

/** Index of the item with startMs <= t < endMs; at an exact boundary the later item wins (Req 2.1, 2.4). */
function locate(items: readonly ScheduleItem[], t: number): number {
  let lo = 0;
  let hi = items.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const it = items[mid]!;
    if (t < it.startMs) hi = mid - 1;
    else if (t >= it.endMs) lo = mid + 1;
    else return mid;
  }
  return -1;
}

function nowPlaying(item: ScheduleItem, t: number, status: NowPlaying["status"], extra: Partial<NowPlaying> = {}): NowPlaying {
  return {
    item,
    offsetMs: t - item.startMs,
    blockId: item.blockId,
    ...(item.personaId !== undefined ? { personaId: item.personaId } : {}),
    status,
    ...extra,
  };
}

/** A bounded silence aligned to a grid so every listener computes the same item. */
function silenceAt(t: number, from: number, until: number, owner: Pick<ScheduleItem, "id" | "blockId" | "personaId">): ScheduleItem {
  const k = Math.floor((t - from) / DEAD_AIR_BOUND_MS);
  const startMs = from + k * DEAD_AIR_BOUND_MS;
  const endMs = Math.min(startMs + DEAD_AIR_BOUND_MS, until);
  return {
    id: `${owner.id}~silence${k}`,
    type: "silence",
    startMs,
    durationMs: endMs - startMs,
    endMs,
    blockId: owner.blockId,
    ...(owner.personaId !== undefined ? { personaId: owner.personaId } : {}),
  };
}

function errorResult(t: unknown, code: string, schedule?: unknown): NowPlaying {
  const time = isValidTime(t) ? Math.trunc(t) : 0;
  let blockId: BlockId = "evening";
  let personaId: string | undefined;
  try {
    const first = (schedule as Schedule | undefined)?.items?.[0];
    if (first && isBlockId(first.blockId)) {
      blockId = first.blockId;
      if (typeof first.personaId === "string") personaId = first.personaId;
    }
  } catch {
    // keep defaults
  }
  const from = time - (((time % DEAD_AIR_BOUND_MS) + DEAD_AIR_BOUND_MS) % DEAD_AIR_BOUND_MS);
  const item = silenceAt(time, from, from + DEAD_AIR_BOUND_MS, { id: "error", blockId, ...(personaId ? { personaId } : {}) });
  return { ...nowPlaying(item, time, "error"), errorCode: code };
}

function kindsFor(type: ItemType): LicenseKind[] {
  if (type === "music") return ["music"];
  if (type === "dj") return ["dj"];
  if (type === "ident") return ["ident"];
  return ["bed", "sfx", "ident", "dj"]; // bed
}

/**
 * What is on air at `stationTime` (Req 2, 5.5, 6, 8.3). Pure and total: never throws.
 *
 * When the scheduled item cannot play, the remaining slot is tiled from the item's own
 * start with legal fallbacks (next in-block music, then idents, then beds), each cut to end
 * by the replaced item's end, so the next scheduled item still starts on time (Req 6.4) and
 * every listener computes the same fallback. If nothing legal remains, bounded silence with
 * status `no-legal-audio` (Req 6.6). A DJ slot with missing audio returns its stored text
 * as `speech-fallback` (Req 6.7).
 */
export function resolvePlayback(
  schedule: Schedule,
  stationTime: EpochMs,
  unavailable: ReadonlySet<string>,
  context?: ResolveContext,
): NowPlaying {
  try {
    if (!isValidTime(stationTime)) return errorResult(stationTime, "invalid-time", schedule);
    const items = schedule?.items;
    if (!Array.isArray(items) || items.length === 0) return errorResult(stationTime, "empty-schedule", schedule);
    const t = stationTime;
    const idx = locate(items, t);
    if (idx < 0) return errorResult(t, "out-of-range", schedule);
    const item = items[idx];
    if (!isWellFormed(item)) return errorResult(t, "malformed-item", schedule);

    const isUnavailable = (file: string) => (unavailable ? unavailable.has(file) : false);
    const approved = (file: string, type: ItemType) =>
      !context || kindsFor(type).some((k) => context.licenses.isApproved(file, k));
    const playable = (file: string | undefined, type: ItemType) =>
      typeof file === "string" && file !== "" && approved(file, type) && !isUnavailable(file);

    if (item.type === "silence" && item.durationMs <= DEAD_AIR_BOUND_MS) return nowPlaying(item, t, "ok");
    if (item.type !== "silence" && playable(item.assetFile, item.type)) return nowPlaying(item, t, "ok");
    if (item.type === "dj" && typeof item.speechText === "string" && item.speechText.trim() !== "" && !isUnavailable(speechUnavailableKey(item.id))) {
      return nowPlaying(item, t, "speech-fallback", { speechText: item.speechText });
    }

    const candidates = fallbackCandidates(items, idx, item, playable, context);
    if (candidates.length === 0) {
      return nowPlaying(silenceAt(t, item.startMs, item.endMs, item), t, "no-legal-audio");
    }
    return nowPlaying(tile(candidates, item, t), t, "fallback");
  } catch {
    return errorResult(stationTime, "resolver-exception", schedule);
  }
}

/** First non-empty category in order: in-block music, idents, beds (Req 6.3). */
function fallbackCandidates(
  items: readonly ScheduleItem[],
  idx: number,
  item: ScheduleItem,
  playable: (file: string | undefined, type: ItemType) => boolean,
  context?: ResolveContext,
): Candidate[] {
  const seen = new Set<string>();
  const add = (list: Candidate[], c: Candidate) => {
    const key = `${c.type}:${c.file}`;
    if (c.file === item.assetFile || seen.has(key) || !(c.durationMs > 0) || !playable(c.file, c.type)) return;
    seen.add(key);
    list.push(c);
  };

  // Next approved music in the same block, walking forward from the current item and wrapping.
  const music: Candidate[] = [];
  for (let step = 1; step < items.length; step++) {
    const it = items[(idx + step) % items.length];
    if (!isWellFormed(it) || it.type !== "music" || it.blockId !== item.blockId || !it.assetFile) continue;
    add(music, {
      type: "music",
      file: it.assetFile,
      durationMs: it.durationMs,
      ...(it.title !== undefined ? { title: it.title } : {}),
      ...(it.artist !== undefined ? { artist: it.artist } : {}),
    });
  }
  if (music.length) return music;

  // Idents, then beds: this block first, then every other block (in config order, else in schedule order).
  const pool: Candidate[] = [];
  const others = context
    ? (Array.isArray(context.blockConfig?.blocks) ? context.blockConfig.blocks : []).map((b) => b?.blockId)
    : items.map((it) => (isWellFormed(it) ? it.blockId : undefined));
  const order = [...new Set([item.blockId, ...others.filter(isBlockId)])];
  for (const blockId of order) {
    if (context) {
      for (const bed of findBlock(context.blockConfig, blockId)?.beds ?? []) {
        const kind = context.licenses.row(bed.file)?.kind;
        pool.push({ type: kind === "ident" ? "ident" : "bed", file: bed.file, durationMs: bed.durationMs });
      }
    } else {
      for (const it of items) {
        if (isWellFormed(it) && it.blockId === blockId && (it.type === "ident" || it.type === "bed") && it.assetFile) {
          pool.push({ type: it.type, file: it.assetFile, durationMs: it.durationMs });
        }
      }
    }
  }
  const idents: Candidate[] = [];
  const beds: Candidate[] = [];
  for (const c of pool) add(c.type === "ident" ? idents : beds, c);
  return idents.length ? idents : beds;
}

/** Tile [item.startMs, item.endMs) with the candidates in order, cycling, and return the piece at t. */
function tile(candidates: readonly Candidate[], item: ScheduleItem, t: number): ScheduleItem {
  const cycle = candidates.reduce((s, c) => s + c.durationMs, 0);
  const cycles = Math.floor((t - item.startMs) / cycle);
  let start = item.startMs + cycles * cycle;
  let k = cycles * candidates.length;
  for (;;) {
    const c = candidates[k % candidates.length]!;
    const end = Math.min(start + c.durationMs, item.endMs);
    if (t < end) {
      return {
        id: `${item.id}~fb${k}`,
        type: c.type,
        assetFile: c.file,
        startMs: start,
        durationMs: end - start,
        endMs: end,
        blockId: item.blockId,
        ...(item.personaId !== undefined ? { personaId: item.personaId } : {}),
        ...(c.title !== undefined ? { title: c.title } : {}),
        ...(c.artist !== undefined ? { artist: c.artist } : {}),
      };
    }
    start = end;
    k++;
  }
}
