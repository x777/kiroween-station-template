# Design Document

## Overview

The broadcast engine makes every listener of Godwoken Air hear the same program at the same moment without a streaming server. It does this with two cooperating pieces of pure TypeScript:

- A **station clock** (`src/lib/clock`) that samples server UTC time once, estimates an offset against the device clock, and reports `Station_Time` corrected for that offset.
- A **deterministic scheduler** (`src/lib/scheduler`) that builds a full day's `Schedule` from fixed inputs (date, seed, playlist, license manifest, segment manifest, block config), and a **playback resolver** that, given a `Schedule` and a `Station_Time`, answers "what is on air now and at what offset", substituting legal fallbacks for any audio the client reports missing.

A thin license module (`src/lib/licenses`) loads and queries `content/licenses.json` so the scheduler can treat the manifest as a closed world.

Because the schedule is a pure function of its inputs and the clock is corrected to server UTC, two listeners computing independently in their own browsers land on the same `Schedule_Item` at the same offset. The only server dependency is an optional time endpoint (an HTTP `Date` header or a tiny route handler), so the whole thing runs on free-tier static hosting.

Everything in this spec is pure TypeScript with no React, Next.js, or browser-global imports (Requirement 10), so it is fully testable in Node with Vitest and fast-check.

### Design goals and non-goals

- **Goal:** determinism, bounded dead air, a closed license world, a clearly marked late-night block, and graceful fallback when audio is missing.
- **Non-goal:** the request lifecycle, DJ copy/TTS generation, and the retro UI visuals. Those are separate specs. This engine only reserves and schedules DJ segment *slots* from a pre-built segment manifest; it does not generate copy or audio.

## Architecture

```mermaid
graph TD
  subgraph Server optional
    TS[Time route handler / Date header]
  end
  subgraph Client pure TS
    CLK[src/lib/clock StationClock]
    LIC[src/lib/licenses manifest loader + lookups]
    SCH[src/lib/scheduler buildSchedule]
    RES[src/lib/scheduler resolvePlayback]
  end
  subgraph UI other specs
    UI[radio components]
  end

  TS -->|UTC sample| CLK
  DEV[Device_Clock injected] --> CLK
  LIC --> SCH
  PL[Playlist content/schedule] --> SCH
  SEG[Segment_Manifest content/dj-segments] --> SCH
  BC[Block_Config content/schedule] --> SCH
  SCH -->|Schedule + excluded list + block occurrences| RES
  CLK -->|Station_Time| RES
  UNAVAIL[unavailable asset paths set] --> RES
  RES -->|Now_Playing| UI
```

### Module responsibilities

| Module | Path | Responsibility | Purity |
| --- | --- | --- | --- |
| Station clock | `src/lib/clock` | Sample server time, estimate `Clock_Offset`, compute `Station_Time`, expose `degraded` flag. Device clock and fetch injected as functions. | Pure logic; side effects (fetch, now) injected. |
| License manifest | `src/lib/licenses` | Load `content/licenses.json`, expose `isApproved(path, kind)`, lookups for title/artist. | Pure over provided manifest data. |
| Scheduler | `src/lib/scheduler` | `buildSchedule(inputs)` → `Schedule` plus excluded entries and block occurrences. | Pure. Depends only on inputs + date. |
| Playback resolver | `src/lib/scheduler` | `resolvePlayback(schedule, stationTime, unavailable)` → `Now_Playing` with fallback substitution. | Pure. No throws. |

### Data flow

1. On client start, `StationClock` fetches one time sample (via injected fetch), computes `Clock_Offset`, and begins reporting `Station_Time`. Further samples keep the offset from the sample with the smallest round-trip time (Requirement 1.7).
2. The scheduler builds the `Schedule` for the current UTC date (and, where the previous day's last item overruns past midnight, honours that start). Schedule generation is a pure function (Requirement 3).
3. The UI (another spec) asks the resolver for `Now_Playing` at the current `Station_Time`, passing the set of asset paths the audio layer has reported unplayable. The resolver returns the item, offset, block id, persona id, and any fallback/speech-fallback flags.

### Deployment shape

Static Next.js export (client components) plus at most one Next.js route handler that returns the server's current UTC milliseconds (Requirement 10.5). No Icecast, no VPS, no always-on process. If even the route handler is unavailable, the client reads the `Date` header of a same-origin response; if all time sources fail it runs degraded on the device clock (Requirement 1.6).

## Components and Interfaces

All interfaces are TypeScript. Times are integer milliseconds since the Unix epoch (`EpochMs`) unless noted.

### Station clock (`src/lib/clock`)

```ts
export type EpochMs = number;

export interface TimeSample {
  serverUtcMs: EpochMs;   // server-reported UTC at response
  rttMs: number;          // measured round-trip time
  offsetMs: number;       // serverUtcMs + rttMs/2 - deviceAtReceipt
}

export interface StationClockDeps {
  now: () => EpochMs;                       // injected Device_Clock reader
  fetchServerTime: () => Promise<EpochMs>;  // injected Time_Source fetch
  sleep?: (ms: number) => Promise<void>;    // injected for retry delays (tests)
}

export interface StationClock {
  sync(): Promise<void>;        // takes a sample, updates offset (Req 1.1, 1.2, 1.7)
  now(): EpochMs;               // Station_Time = deviceNow + offset (Req 1.3)
  readonly offsetMs: number;
  readonly degraded: boolean;   // true when all time sources failed (Req 1.6)
  readonly bestRttMs: number | null;
}

export function createStationClock(deps: StationClockDeps): StationClock;
```

Retry policy (Requirement 1.5): each `fetchServerTime` attempt times out at 5000 ms; on failure retry up to 3 times with a 2000 ms delay. After exhausting retries, set `degraded = true`, `offsetMs = 0` (Requirement 1.6).

Offset math (Requirement 1.2): `offset = serverUtcMs + rttMs/2 - deviceAtReceipt`. `now()` returns `deps.now() + offsetMs` (Requirement 1.3). Keeping the smallest-RTT sample bounds the error so that `|Station_Time - serverUtc| <= rtt + 1000 ms` (Requirement 1.4).

### License manifest (`src/lib/licenses`)

```ts
export type LicenseKind = 'music' | 'dj' | 'ident' | 'sfx';

export interface LicenseRow {
  file: string;
  kind: LicenseKind;
  title: string;
  artist: string;
  license: 'CC0-1.0' | 'generated' | string;
  sourceUrl: string;
  dateAdded: string;
  allowed: boolean;
  generator?: string; // required when license === 'generated'
}

export interface LicenseManifest {
  version: number;
  assets: LicenseRow[];
}

export interface LicenseIndex {
  isApproved(file: string, kind: LicenseKind): boolean; // Approved_Asset test
  row(file: string): LicenseRow | undefined;
  title(file: string): string | undefined;
  artist(file: string): string | undefined;
}

export function indexManifest(manifest: LicenseManifest): LicenseIndex;
```

`isApproved` returns true only when a row exists, `allowed === true`, and either `kind === 'music' && license === 'CC0-1.0'`, or `kind` ∈ {`dj`,`ident`,`sfx`} with `license` ∈ {`CC0-1.0`,`generated`} (Approved_Asset definition; Requirements 4.1, 4.2).

### Scheduler (`src/lib/scheduler`)

```ts
export const DEAD_AIR_BOUND_MS = 2000;        // Req 5.1
export const LATE_NIGHT_OVERRUN_MS = 600000;  // Req 7.6
export const DJ_SEGMENT_MIN_MS = 8000;        // Req 9.3
export const DJ_SEGMENT_MAX_MS = 45000;       // Req 9.3

export interface BuildResult {
  schedule: Schedule;
  excluded: string[];                 // file paths dropped (Req 4.3, 4.4)
  blockOccurrences: BlockOccurrence[]; // Req 8.2
}

export function buildSchedule(inputs: ScheduleInputs): BuildResult;

export interface ResolveContext {
  licenses: LicenseIndex;   // Approved_Asset check at resolve time (Req 6.2)
  blockConfig: BlockConfig; // per-block ident/bed pool for fallbacks (Req 6.3)
}

export function resolvePlayback(
  schedule: Schedule,
  stationTime: EpochMs,
  unavailable: ReadonlySet<string>,
  context?: ResolveContext,
): NowPlaying;
```

`buildSchedule` is pure: it reads only `inputs` and derives all randomness from a seeded PRNG keyed on `(scheduleDate, seed)` (Requirements 3.1, 3.2, 3.8). `resolvePlayback` is pure and never throws; on internal error it returns a fallback item with an error code (Requirement 6.8).

The optional `context` lets the resolver re-check approval against the license index (Requirement 6.2) and draw idents and beds from the current block's `beds` list (Requirement 6.3). Without a context, the resolver treats scheduled assets as approved, because `buildSchedule` only emits Approved_Assets, and draws fallback idents and beds from the schedule's own items.

### Optional time route handler (`app`)

A single route handler returns `{ "utcMs": <number> }` or relies on the HTTP `Date` header. It carries no secrets and no per-listener state (Requirement 1.8). This is the only server-side surface and is outside the pure-logic modules.

## Data Models

```ts
export type ItemType = 'music' | 'dj' | 'ident' | 'bed' | 'silence';
export type BlockId = 'evening' | 'late-night';

export interface ScheduleItem {
  id: string;
  type: ItemType;
  assetFile?: string;   // absent for 'silence'
  startMs: EpochMs;
  durationMs: number;   // positive integer (Req 3.6)
  endMs: EpochMs;       // startMs + durationMs
  blockId: BlockId;     // set on every item (Req 8.1)
  personaId?: string;   // for 'dj' items (Req 9.4)
  title?: string;       // 'music' items: copied only from the license manifest row (Req 4.6, Property 11)
  artist?: string;      // 'music' items: copied only from the license manifest row (Req 4.6, Property 11)
  segmentId?: string;   // 'dj' items: Segment_Manifest segment id (Req 9.1)
  speechText?: string;  // 'dj' items: stored segment text for speech fallback (Req 6.7)
}

export interface Schedule {
  date: string;         // YYYY-MM-DD UTC (Schedule_Date)
  seed: string | number;
  items: ScheduleItem[];
}

export interface BlockOccurrence {
  blockId: BlockId;
  personaId: string;
  startMs: EpochMs;
  endMs: EpochMs;
}

export interface PlaylistEntry {
  file: string;
  blockId: BlockId;
  durationMs: number;
  rotationWeight?: number;
}

export interface Playlist {
  entries: PlaylistEntry[];
}

export interface SegmentRow {
  segmentId: string;
  personaId: string;
  kind: 'hand-off' | 'intro' | 'request-read' | 'station-ident' | string;
  assetFile: string;
  text: string;          // stored text for speech fallback
  durationMs: number;    // measured
  blockId: BlockId;
}

export interface SegmentManifest {
  segments: SegmentRow[];
}

export interface TimeWindow {
  startHhMm: string; // "HH:MM" UTC
  endHhMm: string;   // "HH:MM" UTC; end < start means the window crosses midnight
}

export interface BedEntry {
  file: string;
  durationMs: number; // measured; the scheduler needs it to fill time
}

export interface BlockDefinition {
  blockId: BlockId;
  personaId: string;
  window?: TimeWindow;     // present for late-night; evening is the complement
  beds: BedEntry[];        // ident/bed assets with durations
  playlistRules: {
    minTrackGapForDj?: number;
    allowDjSlots: boolean;
  };
}

export interface BlockConfig {
  blocks: BlockDefinition[]; // includes 'evening' and 'late-night'
  lateNightOverrunMs?: number; // defaults to LATE_NIGHT_OVERRUN_MS
}

export interface ScheduleInputs {
  scheduleDate: string;   // YYYY-MM-DD UTC
  seed: string | number;
  playlist: Playlist;
  manifest: LicenseManifest;
  segments: SegmentManifest;
  blockConfig: BlockConfig;
  carryOverItem?: ScheduleItem; // previous day's overrunning last item (Req 2.5, 3.3)
}

export type PlaybackStatus = 'ok' | 'fallback' | 'speech-fallback' | 'no-legal-audio' | 'error';

export interface NowPlaying {
  item: ScheduleItem;     // a Playable_Item (Req 6.5)
  offsetMs: number;       // stationTime - item.startMs (Req 2.2)
  blockId: BlockId;       // Req 8.3
  personaId?: string;     // Req 8.3
  status: PlaybackStatus;
  speechText?: string;    // present when status === 'speech-fallback' (Req 6.7)
  errorCode?: string;     // present when status === 'error' (Req 6.8)
}
```

### Invariants on a built `Schedule`

- Items are ordered by `startMs`; each item's `startMs` equals the previous item's `endMs` (Requirement 3.4). This makes the schedule a contiguous timeline with no overlaps and no uncounted gaps.
- First item starts at 00:00:00.000 UTC of `scheduleDate`, or at `carryOverItem.endMs` when a carry-over exists (Requirement 3.3).
- Last item ends at or after 00:00:00.000 UTC of the next date (Requirement 3.5).
- Every `durationMs` is a positive integer (Requirement 3.6).
- `silence` items never exceed `DEAD_AIR_BOUND_MS` and never appear consecutively (Requirements 5.3, 5.4). Because the timeline is contiguous, any gap between two playable items is exactly the summed duration of the `silence` items between them, bounded by one `silence` item ≤ N (Requirement 5.2).

## Algorithms

### Seeded PRNG

A small, dependency-free deterministic generator (e.g. a hash of `${scheduleDate}:${seed}` into a 32-bit state driving a `mulberry32`/`xorshift` step). All random choices in schedule building (track order within rotation, DJ slot placement) draw from this single stream, so the same inputs always yield the same schedule (Requirements 3.1, 3.2). No `Date.now`, env, network, or filesystem reads occur inside generation (Requirement 3.8).

### Daily schedule generation

Input: `ScheduleInputs`. Output: `BuildResult`.

1. **Index the manifest.** Build a `LicenseIndex`. Partition playlist entries into approved and excluded; every entry whose file has no row, or a disallowed/non-CC0 music row, goes into `excluded` (Requirements 4.3, 4.4).
2. **Resolve block boundaries for the date.** Convert each block's UTC `window` into concrete `[startMs, endMs)` intervals on the timeline, expanding a late-night window that crosses midnight into the correct interval(s) for this date. The `evening` block is the complement within the day.
3. **Determine the start cursor.** `cursor = carryOverItem ? carryOverItem.endMs : midnightUtc(scheduleDate)` (Requirement 3.3).
4. **Fill each region in order.** Walking the timeline, for the block active at `cursor`:
   - Pick the next approved music track for that block from the seeded rotation; append a `music` item of its manifest/playlist duration. The item's `title` and `artist` are copied only from the manifest row (Requirement 4.6). Each `dj` item carries the segment's `segmentId` and its stored text as `speechText` (Requirement 6.7).
   - Between two music items (or at the first position of a block occurrence) optionally insert one DJ segment slot per the placement rule below (Requirement 9.5), never two in a row (Requirement 9.6).
   - If no approved music exists for a block, fill with approved idents and beds separated by `silence` items ≤ N (Requirement 4.5).
   - Advance `cursor` by each appended item's duration so items stay contiguous (Requirement 3.4). Insert a `silence` item (≤ N, never consecutive) only where a small gap is unavoidable, keeping every gap ≤ N (Requirements 5.2, 5.3, 5.4).
5. **Stop** once `cursor` reaches next-midnight. Every item must end at or before next midnight (a hard limit alongside the block limits), so a day ends exactly at midnight. The near-midnight gap is filled with idents/beds cut to fit or one bounded silence. `carryOverItem` stays supported as an input (Requirements 3.5, 2.5), but the engine itself never produces an overrun, so the next day depends on at most one previous day.
6. **Emit** the schedule, the `excluded` list, and the `blockOccurrences` (Requirement 8.2).

Implementation notes:
- Idents and beds used as fill may be cut short to fit a limit; music and DJ segments are never cut by the scheduler.
- A `dj` item carries `assetFile` only when the segment audio is an Approved_Asset. A segment with stored text but no approved audio is scheduled as a text-only slot, and the client reads it with speech synthesis.
- Block occurrences are the runs of consecutive items with the same `blockId`.

### Late-night window handling (midnight crossing + overrun)

- A window with `endHhMm < startHhMm` crosses midnight: its interval on a given date runs from `startHhMm` to 24:00 and from 00:00 to `endHhMm`, mapped onto absolute `Station_Time` so each instant maps to exactly one block (Requirement 7.1).
- Items whose `startMs` lies inside the late-night interval get `blockId: 'late-night'`, the late-night persona, beds, and playlist rules; items starting outside get `evening` (Requirements 7.2, 7.3, 8.1).
- A late-night item may only **start** inside the window (Requirement 7.4) and must **end** no later than `windowEnd + LATE_NIGHT_OVERRUN_MS` (Requirement 7.5). When choosing the last late-night track, the generator rejects any candidate whose end would exceed that bound and substitutes a shorter approved item or an ident.
- The first late-night item of each occurrence starts no later than `windowStart + longestEveningTrackDurationMs` (Requirement 7.7), bounding how long a straddling evening track may push into the window.
- When the segment manifest has a late-night `hand-off` segment, it is inserted as the first late-night item of the occurrence (Requirement 7.8).

### DJ segment slot placement

- Candidate segments must exist in the `Segment_Manifest` with an approved audio file or stored text (Requirement 9.1), measured duration in `[8000, 45000]` ms (Requirements 9.2, 9.3), and `personaId` equal to the block's persona at the slot's start (Requirement 9.4).
- Slots sit only between two `music` items or at the start of a block occurrence (Requirement 9.5), never back-to-back (Requirement 9.6).
- If no valid segment fits a slot position, the slot is omitted and the next `music` item takes that position (Requirement 9.7).

### Playback resolver

Input: `Schedule`, `Station_Time` `T`, `unavailable` set, optional `ResolveContext`. Output: `NowPlaying`. Never throws (Requirement 6.8).

1. **Locate the item.** Binary-search for the item with `startMs <= T < endMs` (Requirement 2.1). If `T` is exactly an item boundary, the later item wins with offset 0 (Requirement 2.4). `offset = T - item.startMs` (Requirement 2.2). Because location depends only on `(schedule, T)`, two listeners at the same `T` get the same pair (Requirement 2.3, join-in-progress consistency).
2. **Check playability.** A `silence` item is playable as-is. Otherwise the item's asset must be an Approved_Asset (checked with `context.licenses.isApproved` when a context is given) and not in `unavailable` (Requirement 6.2).
3. **Substitute a fallback** when the located item is unplayable, covering only the replaced slot `[item.startMs, item.endMs)` so the next scheduled item still starts on time (Requirement 6.4). The slot is tiled from its own start with the chosen candidates in order, each piece cut to the slot end, so every listener computes the same piece at the same `T`. Fallback order (Requirement 6.3): next approved music track allowed in the current block and not unavailable → station ident → short DJ bed → `silence` ≤ N. Idents and beds come from the current block's `beds` in `context.blockConfig` when a context is given, otherwise from ident/bed items in the schedule. For a `dj` slot whose audio is unavailable, return the slot with `status: 'speech-fallback'` and the item's `speechText`, which the scheduler copied from the Segment_Manifest (Requirement 6.7).
4. **No-legal-audio.** If all music/ident/bed assets are unavailable, return a `silence` item ≤ N with `status: 'no-legal-audio'` (Requirement 6.6).
5. **Mark unavailability.** The caller adds a reported-missing path to `unavailable`; the resolver treats membership as persistent for the session (Requirement 6.1). The resolver itself stays pure by taking `unavailable` as an argument.
6. **Always return a Playable_Item** with `blockId` and `personaId` populated (Requirements 6.5, 8.3).

### Server-offset clock (summary)

`sync()` records `t0 = now()`, awaits `fetchServerTime()` → `serverUtcMs`, records `t1 = now()`, sets `rtt = t1 - t0` and `offset = serverUtcMs + rtt/2 - t1`. It keeps the offset of the smallest-RTT sample seen this session (Requirement 1.7). `now()` returns `deviceNow() + offset` (Requirement 1.3).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

After the prework analysis I consolidated overlapping criteria into single comprehensive properties. The clock offset and station-time criteria (1.2, 1.3) fold into one property; the timeline invariants (3.3, 3.4, 3.5, 3.6, 8.1) fold into a contiguity/coverage property; the dead-air criteria (5.2, 5.3, 5.4) fold into one bound; the license criteria (4.1, 4.2) fold into one closed-world property; the resolver safety criteria (6.2, 6.3, 6.4, 6.5, 8.3) fold into one fallback property; and the late-night criteria (7.1–7.5) fold into one window-mapping property. Criteria that are not computable properties (1.8, 3.8, 10.1, 10.2, 10.5) or are control-flow/constant examples (1.5, 1.6, 5.1, 6.1, 7.6) are handled in the Testing Strategy, not here.

### Property 1: Clock offset and station time

*For all* injected server UTC times, round-trip times, and device-clock readings, the station clock computes `offset = serverUtcMs + rttMs/2 - deviceAtReceipt` and reports `Station_Time = deviceNow + offset`.

**Validates: Requirements 1.2, 1.3**

### Property 2: Bounded clock error

*For all* device-clock skews and server times, after a successful sync the reported `Station_Time` is within `rttMs + 1000` ms of the server's UTC time.

**Validates: Requirements 1.4**

### Property 3: Smallest round-trip sample wins

*For all* sequences of time samples taken in a session, the retained `Clock_Offset` is the offset of the sample with the smallest measured round-trip time.

**Validates: Requirements 1.7**

### Property 4: Join-in-progress consistency

*For all* schedules, all `Station_Times` T, and all earlier tune-in times T0 ≤ T, the `Now_Playing` pair computed at T is identical regardless of T0 — the resolver returns the item whose `startMs ≤ T < endMs` with `offset = T - startMs`, and at an exact item boundary returns the next item with offset 0.

**Validates: Requirements 2.1, 2.2, 2.3, 2.4**

### Property 5: Contiguous, covering, well-formed timeline

*For all* schedules produced by `buildSchedule`, the items are ordered by `startMs`, each item's `startMs` equals the previous item's `endMs`, the first item starts at midnight UTC of the date (or at the carry-over item's end), the last item ends at or after the next date's midnight, every `durationMs` is a positive integer, and every item carries a `blockId`.

**Validates: Requirements 3.3, 3.4, 3.5, 3.6, 8.1**

### Property 6: Overrun carries to the next day

*For all* dates whose last schedule item ends after midnight UTC, building the next date's schedule with that item as the carry-over starts the next schedule's first item exactly at the carry-over item's end time.

**Validates: Requirements 2.5**

### Property 7: Determinism

*For all* `Schedule_Inputs`, calling `buildSchedule` twice with the same inputs produces identical `BuildResult`s.

**Validates: Requirements 3.1, 3.2**

### Property 8: Schedule JSON round-trip

*For all* schedules, parsing the JSON produced by serialising a schedule yields a schedule deep-equal to the original.

**Validates: Requirements 3.7**

### Property 9: License closed world

*For all* built schedules, every non-`silence` item references an Approved_Asset — `music` items reference a row with `allowed: true` and `license: "CC0-1.0"`; `dj`, `ident`, and `bed` items reference a row with `allowed: true` and `license` in {`CC0-1.0`, `generated`}.

**Validates: Requirements 4.1, 4.2**

### Property 10: Unapproved entries are excluded and reported

*For all* playlists, any entry whose file has no manifest row, or a music row that is disallowed or non-CC0, is absent from the schedule and present in the `excluded` list.

**Validates: Requirements 4.3, 4.4**

### Property 11: Track metadata comes from the manifest

*For all* `music` items in a built schedule, the title and artist equal those of the manifest row for the item's asset file.

**Validates: Requirements 4.6**

### Property 12: Bounded dead air in schedules

*For all* built schedules, no gap between consecutive playable items exceeds `DEAD_AIR_BOUND_MS`, no `silence` item's duration exceeds `DEAD_AIR_BOUND_MS`, and no two `silence` items are adjacent.

**Validates: Requirements 5.2, 5.3, 5.4**

### Property 13: Resolver returns a safe, in-slot, bounded fallback

*For all* schedules, `Station_Times` T, and sets of unavailable asset paths, `resolvePlayback` returns a `Now_Playing` whose item is a Playable_Item, whose `blockId` and `personaId` match that item, whose fallback (when substituted) covers only the remaining time and ends at or before the replaced item's `endMs`, whose fallback choice follows the order (next approved in-block music → ident → DJ bed → bounded `silence`), and whose resulting gap between consecutive playable items does not exceed `DEAD_AIR_BOUND_MS`.

**Validates: Requirements 5.5, 6.2, 6.3, 6.4, 6.5, 8.3**

### Property 14: Resolver never throws

*For all* schedules, `Station_Times`, and unavailable sets — including malformed or empty schedules — `resolvePlayback` returns a `Now_Playing` value and never throws; on internal error it returns a fallback item with an `errorCode`.

**Validates: Requirements 6.8**

### Property 15: Late-night window mapping with overrun bound

*For all* schedules and block configs (including late-night windows that cross midnight UTC), every item whose `startMs` lies inside the late-night window has `blockId: 'late-night'`, every item whose `startMs` lies outside has `blockId: 'evening'`, every late-night item starts inside the window, and every late-night item ends no later than the window end plus `LATE_NIGHT_OVERRUN_MS`.

**Validates: Requirements 7.1, 7.2, 7.3, 7.4, 7.5**

### Property 16: First late-night item is prompt

*For all* late-night window occurrences, the first late-night item starts no later than the window start plus the duration of the longest approved `evening` music track in the playlist.

**Validates: Requirements 7.7**

### Property 17: Block occurrences partition the timeline

*For all* built schedules, the returned block occurrences cover the schedule's time span without overlap, and each item's `blockId` matches the occurrence covering its `startMs`.

**Validates: Requirements 8.2**

### Property 18: DJ segment slots are valid, bounded, persona-matched, and well-placed

*For all* built schedules, every `dj` item references a `Segment_Manifest` segment with an approved audio file or stored text, has a duration equal to that segment's measured duration within `[8000, 45000]` ms, has a `personaId` equal to the persona of the block containing its start, sits only between two `music` items or at the start of a block occurrence, and is never adjacent to another `dj` item.

**Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.5, 9.6**

## Error Handling

| Condition | Handling | Requirement |
| --- | --- | --- |
| Time source times out (5 s) | Retry up to 3 times, 2 s apart (injected `sleep`). | 1.5 |
| All time sources fail | `degraded = true`, `offsetMs = 0`, fall back to device clock. UI reads `degraded`. | 1.6 |
| Playlist entry has no manifest row | Exclude from schedule; add path to `excluded` list. | 4.3 |
| Disallowed / non-CC0 music entry | Exclude from schedule; add path to `excluded`. | 4.4 |
| Block has no approved music | Fill with approved idents/beds and `silence` ≤ N. | 4.5 |
| Current item's asset missing/unreadable | Caller adds path to `unavailable`; resolver substitutes a fallback for the remaining time. | 6.1, 6.2 |
| No approved in-block music/ident/bed available | Walk fallback order; ultimately return `silence` ≤ N with `status: 'no-legal-audio'`. | 6.3, 6.6 |
| DJ slot audio unavailable | Return slot with `status: 'speech-fallback'` and stored `speechText`. | 6.7 |
| Internal resolver error | Return a fallback item and `errorCode`; never throw. | 6.8 |
| Late-night candidate would overrun bound | Reject candidate; substitute a shorter approved item or ident so end ≤ windowEnd + overrun. | 7.5 |
| No valid segment for a DJ slot position | Omit the slot; schedule the next `music` item there. | 9.7 |

Principles: schedule generation reports problems (via `excluded`) rather than throwing, so a partially-clean playlist still yields a full day. The resolver is total — every input maps to a valid `Now_Playing` — so the UI never has to handle an exception on the hot path. Silence is always bounded by `N`; the station degrades to a legal ident or short silence, never to unbounded dead air.

## Testing Strategy

Tests live next to the code: `*.test.ts` for example and edge-case tests, `*.property.test.ts` for fast-check properties. `npm test` runs Vitest once and exits (no watch mode). Property-based tests for the scheduler, DJ segment bounds, and (in their own specs) requests are required.

### Property-based tests (fast-check)

Property-based testing applies here because the scheduler and resolver are pure functions with large, structured input spaces and clear universal invariants. Each of the 18 properties above maps to exactly one fast-check property test, configured for at least 100 iterations (`fc.assert(fc.property(...), { numRuns: 100 })`), and tagged with a comment:

`// Feature: broadcast-engine, Property {number}: {property_text}`

Generators to build:
- `arbScheduleInputs` — random dates, seeds, playlists (mix of approved, missing-row, disallowed, and non-CC0 entries), segment manifests (durations spanning and exceeding `[8000, 45000]`, matching and mismatching personas), and block configs including late-night windows that cross midnight. Reused across scheduler properties.
- `arbStationTime` — times spanning a schedule's span, deliberately including exact item boundaries (Requirement 2.4 edge case).
- `arbUnavailableSet` — random subsets of asset paths, including the empty set and the all-assets set (Requirement 6.6 edge case).
- `arbTimeSamples` — sequences of `(serverUtcMs, rttMs, deviceAtReceipt)` for the clock properties (1, 2, 3).

Property-to-file mapping (illustrative):
- `src/lib/clock/station-clock.property.test.ts` — Properties 1–3.
- `src/lib/scheduler/build-schedule.property.test.ts` — Properties 5, 6, 7, 8, 9, 10, 11, 12, 15, 16, 17, 18.
- `src/lib/scheduler/resolve-playback.property.test.ts` — Properties 4, 13, 14.

### Example and edge-case unit tests

Used where behaviour is control-flow or a single scenario rather than a universal law:
- Clock retry policy and degraded fallback (Requirements 1.5, 1.6) — inject a failing `fetchServerTime` and a counting fake `sleep`; assert attempt count, delays, `degraded`, and `offsetMs === 0`.
- Exported constants (Requirements 5.1, 7.6, and the DJ bounds) — assert `DEAD_AIR_BOUND_MS === 2000`, `LATE_NIGHT_OVERRUN_MS === 600000`, `DJ_SEGMENT_MIN_MS === 8000`, `DJ_SEGMENT_MAX_MS === 45000`.
- No-music block fill (Requirement 4.5) — playlist with no approved music; assert only approved idents/beds and bounded silence.
- No-legal-audio status (Requirement 6.6) — all assets unavailable; assert bounded silence and `status: 'no-legal-audio'`.
- Speech fallback (Requirement 6.7) — DJ slot audio unavailable; assert `status: 'speech-fallback'` and `speechText` from the manifest.
- Hand-off first (Requirement 7.8) — manifest with a late-night `hand-off`; assert it is the first late-night item.
- Omit slot with no valid segment (Requirement 9.7) — assert the slot is dropped and a music item takes the position.
- Unavailable-set persistence (Requirement 6.1) — once a path is added, later resolves treat it as unavailable.

### Non-PBT verification

Some criteria are not computable properties and are verified outside the test matrix:
- Purity and module location (Requirements 10.1, 10.2) — enforced by the repo's ESLint rules / guard scripts that forbid React, Next.js, and browser-global imports under `src/lib/**`. The determinism property (7) indirectly confirms no hidden `Date.now`/env/network reads (Requirement 3.8).
- Injected clock and fetch seams (Requirement 10.3) — exercised implicitly by the clock property tests using fakes.
- Presence of the required fast-check suites (Requirement 10.4) — satisfied by the `*.property.test.ts` files above.
- Time-source contract and hosting shape (Requirements 1.8, 10.5) — reviewed at the route-handler and deploy level; the handler returns only UTC milliseconds with no secrets or per-listener state.

### Coverage gate

`npm run check` (typecheck + lint + guards + tests) must pass. Every correctness property must have a failing-first test during implementation, then pass. The license-guard hook independently enforces the closed-world manifest invariant that Property 9 asserts.
