import type { BlockId, ItemType, Schedule, ScheduleItem } from "./types";

export class ScheduleParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScheduleParseError";
  }
}

const ITEM_TYPES: readonly ItemType[] = ["music", "dj", "ident", "bed", "silence"];
const OPTIONAL_STRINGS = ["assetFile", "personaId", "title", "artist", "segmentId", "speechText", "introFor"] as const;

export function serializeSchedule(schedule: Schedule): string {
  return JSON.stringify(schedule);
}

function parseItem(raw: unknown, i: number): ScheduleItem {
  const fail = (why: string): never => {
    throw new ScheduleParseError(`items[${i}]: ${why}`);
  };
  if (!raw || typeof raw !== "object") return fail("not an object");
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string") fail("id must be a string");
  if (!ITEM_TYPES.includes(r.type as ItemType)) fail("unknown type");
  // Any block of the station's grid (station-template Req 5): an id is a non-empty string.
  if (typeof r.blockId !== "string" || r.blockId === "") fail("unknown blockId");
  for (const k of ["startMs", "durationMs", "endMs"] as const) {
    if (!Number.isInteger(r[k])) fail(`${k} must be an integer`);
  }
  if ((r.durationMs as number) <= 0) fail("durationMs must be positive");
  if ((r.startMs as number) + (r.durationMs as number) !== r.endMs) fail("endMs must equal startMs + durationMs");

  const item: ScheduleItem = {
    id: r.id as string,
    type: r.type as ItemType,
    startMs: r.startMs as number,
    durationMs: r.durationMs as number,
    endMs: r.endMs as number,
    blockId: r.blockId as BlockId,
  };
  for (const k of OPTIONAL_STRINGS) {
    if (r[k] === undefined) continue;
    if (typeof r[k] !== "string") fail(`${k} must be a string`);
    item[k] = r[k] as string;
  }
  return item;
}

/** Parse and validate a serialised schedule. Throws ScheduleParseError on malformed input. */
export function parseSchedule(json: string): Schedule {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch (err) {
    throw new ScheduleParseError(`not JSON: ${(err as Error).message}`);
  }
  if (!raw || typeof raw !== "object") throw new ScheduleParseError("schedule must be an object");
  const r = raw as Record<string, unknown>;
  if (typeof r.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) throw new ScheduleParseError("date must be YYYY-MM-DD");
  if (typeof r.seed !== "string" && !(typeof r.seed === "number" && Number.isFinite(r.seed))) {
    throw new ScheduleParseError("seed must be a string or finite number");
  }
  if (!Array.isArray(r.items)) throw new ScheduleParseError("items must be an array");
  return { date: r.date, seed: r.seed, items: r.items.map(parseItem) };
}
