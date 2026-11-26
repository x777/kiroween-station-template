import { addDays, midnightUtc, utcDateOf } from "./blocks";
import { buildSchedule } from "./build-schedule";
import type { BuildResult, EpochMs, ScheduleInputs } from "./types";

/** Everything except the date and carry-over, which are derived from the station time. */
export type BaseScheduleInputs = Omit<ScheduleInputs, "scheduleDate" | "carryOverItem">;

const MAX_CACHED_DAYS = 6;
const cache = new WeakMap<BaseScheduleInputs, Map<string, BuildResult>>();

function cached(base: BaseScheduleInputs, key: string, build: () => BuildResult): BuildResult {
  let days = cache.get(base);
  if (!days) cache.set(base, (days = new Map()));
  const hit = days.get(key);
  if (hit) return hit;
  const result = build();
  days.set(key, result);
  if (days.size > MAX_CACHED_DAYS) days.delete(days.keys().next().value!);
  return result;
}

function buildDay(base: BaseScheduleInputs, date: string, carry?: ScheduleInputs["carryOverItem"]): BuildResult {
  const key = `${date}|${carry ? `${carry.id}@${carry.endMs}` : "-"}`;
  return cached(base, key, () => buildSchedule({ ...base, scheduleDate: date, ...(carry ? { carryOverItem: carry } : {}) }));
}

/**
 * The schedule that is on air at station time `t` (Req 2.5, 3.3).
 *
 * The previous date is built without a carry-over; if its last item runs past midnight it
 * becomes the carry-over for today. While `t` is still inside that overrunning item, the
 * previous day's schedule is returned. Results are memoised per base inputs and date, so the
 * same object comes back on repeated calls. Every client computes the same chain.
 */
export function scheduleForStationTime(t: EpochMs, base: BaseScheduleInputs): BuildResult {
  const date = utcDateOf(t);
  const prevDate = addDays(date, -1);
  const prev = buildDay(base, prevDate);
  const last = prev.schedule.items[prev.schedule.items.length - 1];
  const carry = last && last.endMs > midnightUtc(date) ? last : undefined;
  if (carry && t < carry.endMs) return prev;
  return buildDay(base, date, carry);
}
