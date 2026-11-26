# Implementation Plan: Broadcast Engine

## Overview

The engine is built bottom-up in pure TypeScript. Shared types and constants come first, then the license index and the station clock, then the scheduler pieces (seeded PRNG, block windows, DJ slot selection, playlist partition), then `buildSchedule`, then the playback resolver. The last step wires everything to content files, a time route handler and a server-time fetcher. Each correctness property from `design.md` gets its own fast-check test file (`*.property.test.ts`, `numRuns >= 100`) next to the code it checks. Per project steering, the clock, license and scheduler property tests are required and are not marked optional. Checkpoints run `npm run check` (typecheck + lint + guards + tests).

The data model includes fields that some properties need (see Notes): `ScheduleItem` has optional `title`, `artist`, `segmentId` and `speechText` fields, and `resolvePlayback` takes an optional fourth `ResolveContext` argument. Both are defined in `design.md`.

## Tasks

- [x] 1. Shared types, constants and the purity rule
  - [x] 1.1 Define clock types in `src/lib/clock/types.ts`
    - `EpochMs`, `TimeSample`, `StationClockDeps` (`now`, `fetchServerTime`, optional `sleep`), `StationClock` as in the design
    - _Requirements: 1.1, 1.3, 1.6, 10.1, 10.3_
  - [x] 1.2 Define license types in `src/lib/licenses/types.ts`
    - `LicenseKind`, `LicenseRow`, `LicenseManifest`, `LicenseIndex` as in the design
    - _Requirements: 4.1, 4.2, 4.6_
  - [x] 1.3 Define scheduler types and constants
    - `src/lib/scheduler/types.ts`: `ItemType`, `BlockId`, `ScheduleItem`, `Schedule`, `BlockOccurrence`, `PlaylistEntry`, `Playlist`, `SegmentRow`, `SegmentManifest`, `TimeWindow`, `BlockDefinition`, `BlockConfig`, `ScheduleInputs`, `BuildResult`, `PlaybackStatus`, `NowPlaying`
    - Add optional `title`, `artist` (music items), `segmentId` and `speechText` (dj items) to `ScheduleItem`
    - Add `ResolveContext { licenses: LicenseIndex; blockConfig: BlockConfig }`
    - `src/lib/scheduler/constants.ts`: `DEAD_AIR_BOUND_MS = 2000`, `LATE_NIGHT_OVERRUN_MS = 600000`, `DJ_SEGMENT_MIN_MS = 8000`, `DJ_SEGMENT_MAX_MS = 45000`
    - _Requirements: 3.6, 5.1, 7.6, 8.1, 8.3, 9.3_
  - [x] 1.4 Add a purity lint rule for `src/lib/**` in `eslint.config.mjs`
    - `no-restricted-imports` for `react`, `react-dom`, `next`, `next/*`
    - `no-restricted-globals` for `window`, `document`, `navigator`, `localStorage`, `sessionStorage`, `speechSynthesis`, `Audio`
    - _Requirements: 10.1, 10.2_
  - [x] 1.5 Write unit tests for the exported constants in `src/lib/scheduler/constants.test.ts`
    - Assert the four constant values
    - _Requirements: 5.1, 7.6, 9.3_

- [x] 2. License manifest index
  - [x] 2.1 Implement `indexManifest` in `src/lib/licenses/index-manifest.ts` with a barrel `src/lib/licenses/index.ts`
    - `isApproved(file, kind)`: row exists, `allowed === true`, music needs `CC0-1.0`, `dj`/`ident`/`sfx` accept `CC0-1.0` or `generated`
    - `row`, `title`, `artist` lookups by file path
    - _Requirements: 4.1, 4.2, 4.6_
  - [x]* 2.2 Write unit tests in `src/lib/licenses/index-manifest.test.ts`
    - Missing row, `allowed: false`, `generated` music rejected, `generated` ident accepted, kind mismatch rejected
    - _Requirements: 4.1, 4.2_

- [x] 3. Station clock
  - [x] 3.1 Implement `createStationClock` in `src/lib/clock/station-clock.ts` with a barrel `src/lib/clock/index.ts`
    - `sync()`: record `t0`, await injected `fetchServerTime`, record `t1`, `rtt = t1 - t0`, `offset = serverUtcMs + rtt/2 - t1`
    - Keep the offset of the smallest-RTT sample seen this session
    - 5000 ms timeout per attempt, up to 3 retries 2000 ms apart via injected `sleep`; after exhaustion set `degraded = true`, `offsetMs = 0`
    - `now()` returns `deps.now() + offsetMs`
    - _Requirements: 1.1, 1.2, 1.3, 1.5, 1.6, 1.7, 10.3_
  - [x] 3.2 Write property test `src/lib/clock/station-clock.p01-offset.property.test.ts`
    - **Property 1: Clock offset and station time**
    - **Validates: Requirements 1.2, 1.3**
  - [x] 3.3 Write property test `src/lib/clock/station-clock.p02-bounded-error.property.test.ts`
    - **Property 2: Bounded clock error**
    - **Validates: Requirements 1.4**
  - [x] 3.4 Write property test `src/lib/clock/station-clock.p03-min-rtt.property.test.ts`
    - **Property 3: Smallest round-trip sample wins**
    - **Validates: Requirements 1.7**
  - [x] 3.5 Write unit tests for retry and degraded mode in `src/lib/clock/station-clock.test.ts`
    - Failing fake fetch plus counting fake `sleep`: assert attempt count, 2000 ms delays, timeout at 5000 ms, `degraded === true`, `offsetMs === 0`
    - _Requirements: 1.5, 1.6_

- [x] 4. Checkpoint: foundation
  - Run `npm run check`. Ensure all tests pass, ask the user if questions arise.

- [x] 5. Scheduler building blocks
  - [x] 5.1 Implement the seeded PRNG in `src/lib/scheduler/prng.ts`
    - Hash `${scheduleDate}:${seed}` to a 32-bit state, `mulberry32` step, helpers `nextFloat`, `pickIndex`, `weightedPick`
    - No `Date.now`, `Math.random`, env, network or file system reads
    - _Requirements: 3.2, 3.8_
  - [x]* 5.2 Write unit tests in `src/lib/scheduler/prng.test.ts`
    - Same date and seed give the same sequence; different seeds diverge
    - _Requirements: 3.2_
  - [x] 5.3 Implement block windows in `src/lib/scheduler/blocks.ts`
    - `midnightUtc(date)`, `parseHhMm`, `resolveBlockIntervals(date, blockConfig)` that expands a midnight-crossing late-night window into absolute intervals, and `blockAt(ms, intervals)` returning exactly one block per instant (`evening` is the complement)
    - _Requirements: 7.1, 7.2, 7.3_
  - [x]* 5.4 Write unit tests in `src/lib/scheduler/blocks.test.ts`
    - Window inside one day, window crossing midnight, window boundaries (start inclusive, end exclusive)
    - _Requirements: 7.1_
  - [x] 5.5 Implement DJ segment selection in `src/lib/scheduler/dj-slots.ts`
    - `isValidSegment(segment, licenses, blockId, personaId)`: approved audio or non-empty stored text, duration in `[DJ_SEGMENT_MIN_MS, DJ_SEGMENT_MAX_MS]`, persona and block match
    - `chooseSegment(rng, candidates)` and `findHandOff(segments, blockId, personaId)`
    - _Requirements: 7.8, 9.1, 9.2, 9.3, 9.4_
  - [x] 5.6 Implement shared fast-check generators in `src/lib/scheduler/testing/arbitraries.ts`
    - `arbScheduleInputs` (dates, seeds, playlists mixing approved, missing-row, disallowed and non-CC0 entries; segments with durations inside and outside the bounds and mismatched personas; block configs including midnight-crossing late-night windows; optional carry-over)
    - `arbStationTime(schedule)` biased toward exact item boundaries, `arbUnavailableSet(schedule)` including empty and all-assets sets
    - Keep generated schedules small enough (short track durations bounded below, e.g. >= 60 s) so 100 runs stay fast
    - _Requirements: 10.4_

- [x] 6. Schedule generation
  - [x] 6.1 Implement playlist partition in `src/lib/scheduler/playlist.ts`
    - Split entries into approved and `excluded` using `LicenseIndex`; attach manifest `title`/`artist` to approved entries
    - _Requirements: 4.3, 4.4, 4.6_
  - [x] 6.2 Implement `buildSchedule` in `src/lib/scheduler/build-schedule.ts`
    - Start cursor at midnight UTC or at `carryOverItem.endMs`; walk the timeline choosing the block at the cursor
    - Music from seeded rotation with manifest titles/artists; optional DJ slot between two music items or at a block occurrence start, never two in a row; omit slot when no valid segment exists
    - Block with no approved music: approved idents/beds separated by single `silence` items <= `DEAD_AIR_BOUND_MS`
    - Late-night: items start only inside the window, end <= window end + overrun (substitute a shorter approved item or ident), first item no later than window start + longest approved evening track, `hand-off` segment first when present
    - Stop once the cursor reaches next midnight; set `blockId` on every item and `personaId`/`segmentId`/`speechText` on dj items; emit `blockOccurrences` and `excluded`
    - _Requirements: 2.5, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.8, 4.1, 4.2, 4.5, 4.6, 5.2, 5.3, 5.4, 7.2, 7.3, 7.4, 7.5, 7.7, 7.8, 8.1, 8.2, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7_
  - [x] 6.3 Implement schedule JSON round-trip in `src/lib/scheduler/schedule-json.ts`
    - `serializeSchedule(schedule): string` and `parseSchedule(json): Schedule` with shape validation (throws a typed error on malformed input)
    - _Requirements: 3.7_
  - [x] 6.4 Write property test `src/lib/scheduler/build-schedule.p05-timeline.property.test.ts`
    - **Property 5: Contiguous, covering, well-formed timeline**
    - **Validates: Requirements 3.3, 3.4, 3.5, 3.6, 8.1**
  - [x] 6.5 Write property test `src/lib/scheduler/build-schedule.p06-carry-over.property.test.ts`
    - **Property 6: Overrun carries to the next day**
    - **Validates: Requirements 2.5**
  - [x] 6.6 Write property test `src/lib/scheduler/build-schedule.p07-determinism.property.test.ts`
    - **Property 7: Determinism**
    - **Validates: Requirements 3.1, 3.2**
  - [x] 6.7 Write property test `src/lib/scheduler/schedule-json.p08-round-trip.property.test.ts`
    - **Property 8: Schedule JSON round-trip**
    - **Validates: Requirements 3.7**
  - [x] 6.8 Write property test `src/lib/scheduler/build-schedule.p09-license.property.test.ts`
    - **Property 9: License closed world**
    - **Validates: Requirements 4.1, 4.2**
  - [x] 6.9 Write property test `src/lib/scheduler/build-schedule.p10-excluded.property.test.ts`
    - **Property 10: Unapproved entries are excluded and reported**
    - **Validates: Requirements 4.3, 4.4**
  - [x] 6.10 Write property test `src/lib/scheduler/build-schedule.p11-metadata.property.test.ts`
    - **Property 11: Track metadata comes from the manifest**
    - **Validates: Requirements 4.6**
  - [x] 6.11 Write property test `src/lib/scheduler/build-schedule.p12-dead-air.property.test.ts`
    - **Property 12: Bounded dead air in schedules**
    - **Validates: Requirements 5.2, 5.3, 5.4**
  - [x] 6.12 Write property test `src/lib/scheduler/build-schedule.p15-late-night.property.test.ts`
    - **Property 15: Late-night window mapping with overrun bound**
    - **Validates: Requirements 7.1, 7.2, 7.3, 7.4, 7.5**
  - [x] 6.13 Write property test `src/lib/scheduler/build-schedule.p16-late-night-start.property.test.ts`
    - **Property 16: First late-night item is prompt**
    - **Validates: Requirements 7.7**
  - [x] 6.14 Write property test `src/lib/scheduler/build-schedule.p17-occurrences.property.test.ts`
    - **Property 17: Block occurrences partition the timeline**
    - **Validates: Requirements 8.2**
  - [x] 6.15 Write property test `src/lib/scheduler/build-schedule.p18-dj-slots.property.test.ts`
    - **Property 18: DJ segment slots are valid, bounded, persona-matched, and well-placed**
    - **Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.5, 9.6**
  - [x] 6.16 Write example tests in `src/lib/scheduler/build-schedule.test.ts`
    - Block with no approved music is filled with idents/beds and bounded silence (4.5)
    - Late-night `hand-off` segment is the first late-night item (7.8)
    - Slot with no valid segment is omitted and music takes the position (9.7)
    - _Requirements: 4.5, 7.8, 9.7_

- [x] 7. Checkpoint: scheduler
  - Run `npm run check`. Ensure all tests pass, ask the user if questions arise.

- [x] 8. Playback resolver
  - [x] 8.1 Implement session unavailability helpers in `src/lib/scheduler/unavailable.ts`
    - `markUnavailable(set, path): ReadonlySet<string>` returning a new set; membership never removed during a session
    - _Requirements: 6.1_
  - [x] 8.2 Implement `resolvePlayback(schedule, stationTime, unavailable, context?)` in `src/lib/scheduler/resolve-playback.ts`
    - Binary search for `startMs <= T < endMs`; exact boundary returns the later item with offset 0
    - Playability: `silence`, or approved (via `context.licenses` when given) and not in `unavailable`
    - Fallback for the remaining time `[T, item.endMs)` in order: next approved in-block music not unavailable, ident, bed (from `context.blockConfig` beds or schedule items), `silence` <= `DEAD_AIR_BOUND_MS`
    - `dj` slot with unavailable audio: return the slot with `status: 'speech-fallback'` and its `speechText`
    - All music/ident/bed unavailable: bounded `silence` with `status: 'no-legal-audio'`
    - Wrap in try/catch; on error return a bounded `silence` fallback with `status: 'error'` and an `errorCode`; always populate `blockId` and `personaId`
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 5.5, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 8.3_
  - [x] 8.3 Write property test `src/lib/scheduler/resolve-playback.p04-join-in-progress.property.test.ts`
    - **Property 4: Join-in-progress consistency**
    - **Validates: Requirements 2.1, 2.2, 2.3, 2.4**
  - [x] 8.4 Write property test `src/lib/scheduler/resolve-playback.p13-fallback.property.test.ts`
    - **Property 13: Resolver returns a safe, in-slot, bounded fallback**
    - **Validates: Requirements 5.5, 6.2, 6.3, 6.4, 6.5, 8.3**
  - [x] 8.5 Write property test `src/lib/scheduler/resolve-playback.p14-never-throws.property.test.ts`
    - **Property 14: Resolver never throws**
    - Include malformed and empty schedules via `fc.anything()`-style inputs cast to `Schedule`
    - **Validates: Requirements 6.8**
  - [x] 8.6 Write example tests in `src/lib/scheduler/resolve-playback.test.ts`
    - All assets unavailable gives `no-legal-audio` and bounded silence (6.6)
    - DJ audio unavailable gives `speech-fallback` with manifest text (6.7)
    - A path marked unavailable stays unavailable on later resolves (6.1)
    - Exact item boundary returns the next item at offset 0 (2.4)
    - _Requirements: 2.4, 6.1, 6.6, 6.7_

- [x] 9. Wiring: content inputs, daily schedule cache, time source
  - [x] 9.1 Add schedule content files and input validators
    - `content/schedule/block-config.json` (evening + late-night with a midnight-crossing UTC window, persona ids, empty bed lists until assets exist), `content/schedule/playlist.json` (empty `entries`), `content/dj-segments/manifest.json` (empty `segments`); add no media files
    - `src/lib/scheduler/load-inputs.ts`: `parseBlockConfig`, `parsePlaylist`, `parseSegmentManifest` that validate `unknown` JSON into typed inputs (no file system access; callers pass imported JSON)
    - _Requirements: 3.8, 7.1_
  - [x] 9.2 Implement the daily schedule cache in `src/lib/scheduler/schedule-for-time.ts` and the barrel `src/lib/scheduler/index.ts`
    - `scheduleForStationTime(T, baseInputs)`: derive the UTC date from T, build the previous date to get the overrunning last item as `carryOverItem`, build the current date, memoise by date
    - If T falls inside the previous day's overrunning item, return the previous day's schedule
    - Barrel exports `buildSchedule`, `resolvePlayback`, `scheduleForStationTime`, `markUnavailable`, JSON helpers, loaders, constants and types
    - _Requirements: 2.5, 3.3, 10.1_
  - [x] 9.3 Implement the server-time fetcher in `src/lib/clock/fetch-server-time.ts`
    - `createFetchServerTime(fetchImpl, url)`: GET the time route and read `utcMs`; if that fails, read the `Date` header of the same response; reject when neither is usable (the clock then retries or degrades)
    - `fetchImpl` is injected; no browser globals
    - _Requirements: 1.1, 1.8, 10.3_
  - [x] 9.4 Implement the time route handler in `app/api/time/route.ts`
    - `GET` returns `{ "utcMs": number }` with `Cache-Control: no-store`; no secrets, no listener data, no per-listener state; mark as dynamic
    - _Requirements: 1.8, 10.5_
  - [x]* 9.5 Write unit tests in `src/lib/scheduler/schedule-for-time.test.ts`
    - Times just before and after midnight, a carry-over item spanning midnight, memoisation returns the same object
    - _Requirements: 2.5, 3.3_
  - [x]* 9.6 Write unit tests in `src/lib/clock/fetch-server-time.test.ts`
    - JSON body path, `Date` header fallback, both missing rejects
    - _Requirements: 1.1, 1.8_
  - [x]* 9.7 Write unit tests in `app/api/time/route.test.ts`
    - Response shape is exactly `{ utcMs }` with a numeric value and `no-store` caching
    - _Requirements: 1.8_

- [x] 10. Final checkpoint
  - Run `npm run check`. Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional. All 18 property tests are required by project steering and are not marked optional; the example tests that are the only check for a requirement (1.5, 1.6, 4.5, 5.1, 6.1, 6.6, 6.7, 7.6, 7.8, 9.7) are also required.
- Every property test uses fast-check with `{ numRuns: 100 }` or more and carries the tag comment `// Feature: broadcast-engine, Property {n}: {property_text}`.
- Fields and arguments defined in task 1.3 (`design.md` now includes them):
  - `ScheduleItem.title` / `artist`: Property 11 needs manifest metadata on music items.
  - `ScheduleItem.segmentId` / `speechText`: Requirement 6.7 needs the stored segment text at resolve time.
  - `ResolveContext` (optional 4th argument of `resolvePlayback`): Requirement 6.2 needs the approval check and Requirement 6.3 needs the block's ident/bed pool. Without a context the resolver treats scheduled assets as approved, since `buildSchedule` only emits approved assets.
- Purity (Requirements 10.1, 10.2) is enforced by the ESLint rule from task 1.4 and runs in every `npm run check`.
- No media files are added by this plan, so the license guard has nothing new to check. Real CC0 tracks, idents and beds are added with their `content/licenses.json` rows later.
- Property test files are split one per property so that they can be written in parallel without touching the same file.
- Implementation notes (2026-11-26):
  - Task 9.1 shipped placeholder content instead of empty files, so the engine runs end to end: sine-tone WAVs from `scripts/generate-placeholder-audio.mjs` with `placeholder: true` rows in `content/licenses.json`, a playlist of those tones, and three text-only DJ segments. See the README section on audio content.
  - `BlockDefinition.beds` holds `{ file, durationMs }` entries because the scheduler needs bed durations (design updated).
  - Each day ends exactly at the next midnight, so `carryOverItem` is supported but never produced by the engine itself (design updated).
  - Property 14 caught a real bug: see `docs/04-KIRO-USAGE-LOG.md`, Extra notes.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3", "1.4"] },
    { "id": 1, "tasks": ["1.5", "2.1", "3.1"] },
    { "id": 2, "tasks": ["2.2", "3.2", "3.3", "3.4", "3.5"] },
    { "id": 3, "tasks": ["4"] },
    { "id": 4, "tasks": ["5.1", "5.3", "5.5", "5.6", "6.1", "6.3"] },
    { "id": 5, "tasks": ["5.2", "5.4", "6.2"] },
    { "id": 6, "tasks": ["6.4", "6.5", "6.6", "6.7", "6.8", "6.9", "6.10", "6.11", "6.12", "6.13", "6.14", "6.15", "6.16"] },
    { "id": 7, "tasks": ["7"] },
    { "id": 8, "tasks": ["8.1", "8.2", "9.1", "9.3", "9.4"] },
    { "id": 9, "tasks": ["8.3", "8.4", "8.5", "8.6", "9.2", "9.6", "9.7"] },
    { "id": 10, "tasks": ["9.5"] },
    { "id": 11, "tasks": ["10"] }
  ]
}
```
