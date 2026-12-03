// Air_Log_Overlay (Req 7.3 to 7.9). Pure: the on-air Schedule from the base Schedule and the Air_Log.
import type { LicenseIndex } from "@station/core/lib/licenses/types";
import type { BlockConfig, BlockId, Playlist, Schedule, ScheduleItem } from "@station/core/lib/scheduler/types";
import { compareAssignments } from "./codec";
import { DJ_SEGMENT_MAX_MS, DJ_SEGMENT_MIN_MS } from "./constants";
import { catalogTrackDuration, musicIndexAt } from "./selector";
import { fillAssetsFor, planSplice, type FillAsset } from "./splice";
import type { AirAssignment, AirLog } from "./types";

export interface OverlayContext {
  licenses: LicenseIndex;
  blockConfig: BlockConfig;
  /** Track durations come from the playlist (the same source the base Schedule uses). */
  playlist: Playlist;
}

export const requestSegmentId = (requestId: string): string => `request-${requestId}`;

const validRead = (a: AirAssignment) =>
  typeof a.readText === "string" &&
  a.readText.trim() !== "" &&
  Number.isInteger(a.readDurationMs) &&
  a.readDurationMs >= DJ_SEGMENT_MIN_MS &&
  a.readDurationMs <= DJ_SEGMENT_MAX_MS &&
  typeof a.requestId === "string" &&
  a.requestId !== "";

/**
 * Apply the Air_Log. Each valid assignment turns its Air_Slot into a request-read `dj` item
 * (no assetFile, `segmentId` request-<id>, stored text and duration) followed by the requested
 * track, then legal fill up to the next kept base item (see splice.ts). Invalid assignments
 * (track not a Catalog_Track for this manifest, Aired_Time not a base music start, overlapping
 * an earlier splice, or no legal fit) are skipped and the base items stay (Req 7.8).
 */
export function applyAirLog(baseSchedule: Schedule, airLog: AirLog, ctx: OverlayContext): Schedule {
  const items = baseSchedule.items;
  const assignments = [...(Array.isArray(airLog?.assignments) ? airLog.assignments : [])].sort(compareAssignments);
  const seen = new Set<string>();
  const fillCache = new Map<BlockId, FillAsset[]>();
  const fillFor = (b: BlockId) => {
    let f = fillCache.get(b);
    if (!f) fillCache.set(b, (f = fillAssetsFor(ctx.blockConfig, b, ctx.licenses)));
    return f;
  };

  const out: ScheduleItem[] = [];
  let next = 0; // first base item not yet copied
  for (const a of assignments) {
    if (!a || seen.has(a.requestId) || !validRead(a)) continue;
    const idx = musicIndexAt(items, a.airedMs);
    if (idx < next) continue; // not a base music start, or inside an earlier splice
    const slot = items[idx]!;
    const trackMs = catalogTrackDuration(a.trackFile, slot.blockId, ctx.playlist, ctx.licenses);
    if (trackMs === undefined) continue;
    const plan = planSplice(items, idx, a.readDurationMs, trackMs, fillFor(slot.blockId));
    if (!plan) continue;
    seen.add(a.requestId);

    for (; next < idx; next++) out.push(items[next]!);
    const owner = { blockId: slot.blockId, ...(slot.personaId !== undefined ? { personaId: slot.personaId } : {}) };
    const base = `${slot.id}~${requestSegmentId(a.requestId)}`;
    out.push({
      id: base,
      type: "dj",
      startMs: slot.startMs,
      durationMs: a.readDurationMs,
      endMs: plan.trackStartMs,
      ...owner,
      segmentId: requestSegmentId(a.requestId),
      speechText: a.readText,
    });
    out.push({
      id: `${base}~track`,
      type: "music",
      assetFile: a.trackFile,
      startMs: plan.trackStartMs,
      durationMs: trackMs,
      endMs: plan.trackEndMs,
      ...owner,
      title: ctx.licenses.title(a.trackFile) ?? "",
      artist: ctx.licenses.artist(a.trackFile) ?? "",
    });
    let cursor = plan.trackEndMs;
    plan.fill.forEach((p, i) => {
      out.push({
        id: `${base}~fill${i}`,
        type: p.type,
        ...(p.assetFile ? { assetFile: p.assetFile } : {}),
        startMs: cursor,
        durationMs: p.durationMs,
        endMs: cursor + p.durationMs,
        ...owner,
      });
      cursor += p.durationMs;
    });
    next = plan.resumeIndex;
  }
  if (next === 0) return { ...baseSchedule, items: [...items] }; // nothing applied
  for (; next < items.length; next++) out.push(items[next]!);
  return { ...baseSchedule, items: out };
}
