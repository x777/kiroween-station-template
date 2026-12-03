// Shared fast-check generators for retro-radio-ui property tests. Reuses the scheduler and requests generators.
import fc from "fast-check";
import { indexManifest } from "../../licenses/index-manifest";
import { arbAirLog } from "../../requests/testing/arbitraries";
import type { AirAssignment, AirLog } from "../../requests/types";
import { midnightUtc } from "../../scheduler/blocks";
import { scheduleForStationTime, type BaseScheduleInputs } from "../../scheduler/schedule-for-time";
import { arbScheduleInputs, arbUnavailableSet } from "../../scheduler/testing/arbitraries";
import type { Schedule } from "../../scheduler/types";
import { DIAL_MAX_TENTHS, DIAL_MIN_TENTHS, LEGACY_DIAL, STATION_FREQUENCY_TENTHS } from "../../../test/legacy-station";
import { JOINING_BOUND_MS } from "../constants";
import type { ProgramContext } from "../program";
import type { SessionSnapshot } from "../radio-state";

export { arbAirLog };

export const NUM_RUNS = 100;

// ---------- Session snapshots ----------

// Dial positions on the legacy FM dial, biased to the station's lock-on range.
const arbDial = fc.oneof(
  fc.integer({ min: STATION_FREQUENCY_TENTHS - 4, max: STATION_FREQUENCY_TENTHS + 4 }),
  fc.integer({ min: DIAL_MIN_TENTHS, max: DIAL_MAX_TENTHS }),
);
/** Offsets biased to the joining and dead-air bounds. */
const arbAgo = fc.oneof(
  fc.integer({ min: 0, max: 20_000 }),
  fc.constantFrom(0, 1999, 2000, 2001, JOINING_BOUND_MS - 1, JOINING_BOUND_MS, JOINING_BOUND_MS + 1),
);

export const arbSnapshot: fc.Arbitrary<SessionSnapshot> = fc
  .record({
    sessionActive: fc.boolean(),
    dial: arbDial,
    nowMs: fc.integer({ min: 100_000, max: 10_000_000 }),
    lockedAgo: fc.option(arbAgo, { nil: undefined }),
    audible: fc.boolean(),
    audibleAgo: fc.option(arbAgo, { nil: undefined }),
  })
  .map(({ lockedAgo, audibleAgo, ...s }) => ({
    ...s,
    dialSpec: LEGACY_DIAL,
    ...(lockedAgo !== undefined ? { lockedSinceMs: s.nowMs - lockedAgo } : {}),
    ...(audibleAgo !== undefined ? { lastAudibleMs: s.nowMs - audibleAgo } : {}),
  }));

// ---------- On-air program cases ----------

export interface ProgramCase {
  ctx: ProgramContext;
  base: Schedule;
  airLog: AirLog;
  unavailable: ReadonlySet<string>;
  t: number;
  personaNames: Record<string, string>;
}

const READ_TEXTS = [
  "A request just came in from Moth. Here is Track 0 by Artist of Track 0.",
  "A note slipped under the door from Ada. Here it is.",
  "Request from Night Owl, track public/audio/music/t0.wav",
  "Read for listener 1234567, quiet now.",
];

const arbPersonaNames = fc.record({
  evening: fc.constantFrom("Mara Vell", "Host 2049", "", undefined),
  late: fc.constantFrom("The Night Clerk", "public/x", undefined),
});

/**
 * Generated schedule inputs as base inputs for scheduleForStationTime, a Station_Time in the day
 * (biased toward request-read slots and item boundaries), an Air_Log aimed at real base music
 * starts with catalog tracks plus random junk, and an unavailable set.
 */
export const arbProgramCase: fc.Arbitrary<ProgramCase> = arbScheduleInputs.chain(({ inputs }) => {
  const { scheduleDate, carryOverItem: _carry, ...rest } = inputs;
  void _carry;
  const base: BaseScheduleInputs = rest;
  const licenses = indexManifest(inputs.manifest);
  const ctx: ProgramContext = {
    base,
    overlay: { licenses, blockConfig: inputs.blockConfig, playlist: inputs.playlist },
    resolve: { licenses, blockConfig: inputs.blockConfig },
  };
  const day = midnightUtc(scheduleDate);
  const sched = scheduleForStationTime(day + 43_200_000, base).schedule;
  const music = sched.items.filter((it) => it.type === "music");
  const approved = [...new Set(inputs.playlist.entries.map((e) => e.file))].filter((f) => f.endsWith("-approved.mp3"));

  const arbAssignment: fc.Arbitrary<AirAssignment> | undefined =
    music.length && approved.length
      ? fc.record({
          slot: fc.constantFrom(...music),
          trackFile: fc.constantFrom(...approved),
          readText: fc.constantFrom(...READ_TEXTS),
          readDurationMs: fc.integer({ min: 8000, max: 45_000 }),
          id: fc.stringMatching(/^[a-z]{4,8}$/),
        }).map(({ slot, trackFile, readText, readDurationMs, id }) => ({
          requestId: id,
          airedMs: slot.startMs,
          blockId: slot.blockId,
          personaId: slot.personaId ?? "evening-host",
          readText,
          readDurationMs,
          trackFile,
          assignedMs: slot.startMs - 120_000,
        }))
      : undefined;

  const arbLog: fc.Arbitrary<AirLog> = fc
    .tuple(arbAssignment ? fc.array(arbAssignment, { maxLength: 3 }) : fc.constant([]), fc.oneof(fc.constant({ assignments: [] }), arbAirLog))
    .map(([good, junk]) => ({ assignments: [...good, ...junk.assignments] }));

  return fc
    .record({ airLog: arbLog, unavailable: arbUnavailableSet(sched), names: arbPersonaNames, pick: fc.nat(), off: fc.integer({ min: 0, max: 50_000 }), anyT: fc.integer({ min: day, max: day + 86_399_999 }), mode: fc.nat(3) })
    .map(({ airLog, unavailable, names, pick, off, anyT, mode }) => {
      const reads = airLog.assignments.filter((a) => a.trackFile.endsWith("-approved.mp3"));
      let t = anyT;
      if (mode === 0 && reads.length) t = reads[pick % reads.length]!.airedMs + off;
      else if (mode === 1 && sched.items.length) t = sched.items[pick % sched.items.length]!.startMs;
      const personaNames: Record<string, string> = {};
      if (names.evening !== undefined) personaNames["evening-host"] = names.evening;
      if (names.late !== undefined) personaNames["late-night-host"] = names.late;
      return { ctx, base: sched, airLog, unavailable, t, personaNames };
    });
});
