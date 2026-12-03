// On-air program for the browser (Req 4.5, 4.6, 6.2, 12.2, 15.2): base Schedule from the committed
// inputs, the Air_Log applied by the overlay, and the Playback_Resolver. Pure and total.
import { isProceduralKey } from "../procedural/build-recipe";
import { applyAirLog, type OverlayContext } from "../requests/overlay";
import type { AirLog } from "../requests/types";
import { resolvePlayback } from "../scheduler/resolve-playback";
import { scheduleForStationTime, type BaseScheduleInputs } from "../scheduler/schedule-for-time";
import type { EpochMs, NowPlaying, ResolveContext, Schedule, ScheduleItem } from "../scheduler/types";
import { DRIFT_TOLERANCE_MS } from "./constants";

export interface ProgramContext {
  base: BaseScheduleInputs;
  overlay: OverlayContext;
  resolve: ResolveContext;
}

export interface ProgramAt {
  nowPlaying: NowPlaying;
  /** Last non-silence item that ended at or before the current item started (silence text, Req 6.8). */
  previous?: ScheduleItem;
}

export const EMPTY_AIR_LOG: AirLog = Object.freeze({ assignments: [] }) as AirLog;
const EMPTY_SCHEDULE: Schedule = { date: "", seed: "", items: [] };

// Memoised per (base schedule object, Air_Log object) so a 250 ms tick does not re-splice.
const overlayCache = new WeakMap<Schedule, WeakMap<AirLog, Schedule>>();

/** On_Air_Schedule at t: the base Schedule for t with the Air_Log applied. */
export function onAirSchedule(t: EpochMs, airLog: AirLog, ctx: ProgramContext): Schedule {
  const base = scheduleForStationTime(t, ctx.base).schedule;
  let byLog = overlayCache.get(base);
  if (!byLog) overlayCache.set(base, (byLog = new WeakMap()));
  const hit = byLog.get(airLog);
  if (hit) return hit;
  const out = applyAirLog(base, airLog, ctx.overlay);
  byLog.set(airLog, out);
  return out;
}

function previousOf(items: readonly ScheduleItem[], startMs: number): ScheduleItem | undefined {
  // Binary search for the first item with endMs > startMs, then walk back.
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (items[mid]!.endMs <= startMs) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo - 1; i >= 0; i--) {
    const it = items[i]!;
    if (it.type !== "silence") return it;
  }
  return undefined;
}

/** Now_Playing at t plus the previous item. Never throws. */
export function programAt(t: EpochMs, airLog: AirLog, unavailable: ReadonlySet<string>, ctx: ProgramContext): ProgramAt {
  let schedule: Schedule = EMPTY_SCHEDULE;
  try {
    schedule = onAirSchedule(t, airLog, ctx);
  } catch {
    schedule = EMPTY_SCHEDULE;
  }
  const nowPlaying = resolvePlayback(schedule, t, unavailable, ctx.resolve);
  const previous = schedule.items.length ? previousOf(schedule.items, nowPlaying.item.startMs) : undefined;
  return previous ? { nowPlaying, previous } : { nowPlaying };
}

const ASSET_PATH_RE = /^public\/audio\/(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*$/;
const ASSET_URL_RE = /^(?:[a-z][a-z0-9+.-]*:\/\/[^/]+)?(\/audio\/(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*)$/i;

/**
 * What the radio's AudioPort plays for a manifest asset: the browser URL of a path under public/audio/
 * ("public/audio/x.mp3" → "/audio/x.mp3"), a `procedural:` key as it is, undefined otherwise.
 */
export function assetUrl(path: string | undefined): string | undefined {
  if (isProceduralKey(path)) return path;
  if (typeof path !== "string" || !ASSET_PATH_RE.test(path)) return undefined;
  return path.slice("public".length);
}

/** Inverse of assetUrl; accepts a same-origin absolute URL too (what HTMLMediaElement.src reports). */
export function assetPathOf(url: string | undefined): string | undefined {
  if (isProceduralKey(url)) return url;
  if (typeof url !== "string") return undefined;
  const m = ASSET_URL_RE.exec(url);
  if (!m) return undefined;
  const path = `public${m[1]}`;
  return ASSET_PATH_RE.test(path) ? path : undefined;
}

/** The URL the element should play for this Now_Playing, if any. */
export function playableSrc(np: NowPlaying): string | undefined {
  if (np.status !== "ok" && np.status !== "fallback") return undefined;
  if (np.item.type === "silence") return undefined;
  return assetUrl(np.item.assetFile);
}

/** Reseek only when the element position drifted past the tolerance (Req 4.6). */
export function needsReseek(positionMs: number | undefined, offsetMs: number): boolean {
  if (typeof positionMs !== "number" || !Number.isFinite(positionMs) || !Number.isFinite(offsetMs)) return false;
  return Math.abs(positionMs - offsetMs) > DRIFT_TOLERANCE_MS;
}
