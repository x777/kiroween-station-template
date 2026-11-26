# Design Document

## Overview

This feature adds the Godwoken Air request line on top of the implemented `broadcast-engine` and `ai-dj-tts` specs. A listener posts a text request for a legal catalog track, with a display name and an optional short dedication. The Station either airs the request, where the host reads a composed request-read segment immediately before the requested track, or rejects it with a code and fixed English text the listener can see. Every request reaches a terminal state (`aired` or `rejected`) within `REQUEST_TTL_MS`.

The whole feature is built from three layers:

1. **Pure logic** in `src/lib/requests/**`: moderation, the Reject_Reason vocabulary, rate limiting, the Request_Selector, the Status_Function, the Air_Log_Overlay, the Request_Codec, and the Request_Store interface with its Memory_Store. No React, Next.js, browser globals, or network (Req 10.7). This is where every property-based test runs.
2. **Server route handlers** under `app/api/requests/**`: submit, status, and air-log endpoints that read the server clock and server-only secrets, run the Request_Advancer, and call into the pure logic.
3. **No new client module.** Request reads are text-only `dj` Schedule_Items, so the existing Playback_Resolver returns `speech-fallback` and the existing Speech_Fallback_Player (ai-dj-tts) speaks them. The retro-UI spec owns the request slip and the now-playing text.

The design reuses, without redefining, the following from the repo:

| Reused item | Location |
|---|---|
| `ScheduleItem`, `Schedule`, `BlockId`, `BlockConfig`, `Playlist`, `BlockOccurrence`, `NowPlaying` | `src/lib/scheduler/types.ts` |
| `DEAD_AIR_BOUND_MS = 2000`, `LATE_NIGHT_OVERRUN_MS`, `DJ_SEGMENT_MIN_MS`, `DJ_SEGMENT_MAX_MS` | `src/lib/scheduler/constants.ts` |
| `scheduleForStationTime`, `buildSchedule`, `occurrencesOf` | `src/lib/scheduler/schedule-for-time.ts`, `build-schedule.ts` |
| `resolveBlockIntervals`, `blockAt`, `intervalAt`, `utcDateOf`, `findBlock` | `src/lib/scheduler/blocks.ts` |
| `resolvePlayback` (speech-fallback path already present) | `src/lib/scheduler/resolve-playback.ts` |
| `composeRequestRead`, `RequestRecord`, `RequestRead` | `src/lib/dj/request-read.ts`, `src/lib/dj/types.ts` |
| `catalogTracks`, `CatalogTrack` | `src/lib/dj/catalog.ts`, `src/lib/dj/types.ts` |
| `indexManifest`, `LicenseIndex`, `LicenseManifest` | `src/lib/licenses/` |
| `Time_Source` endpoint pattern | `app/api/time/route.ts` |
| Property-test helpers (`NUM_RUNS`, `ok`), scheduler arbitraries | `src/lib/scheduler/testing/*` |

### Decisions carried from the requirements

1. **No LLM or TTS at request time (Req 10.6).** Moderation and the request read are template-based and deterministic. `composeRequestRead` already fills a persona template and runs the Copy_Validator; this feature only produces the `RequestRecord` input and consumes the result.
2. **Storage is one interface with a memory default (Req 9.1, 9.2).** `Store_Factory` reads `REQUEST_STORE`; the only implementation shipped now is `Memory_Store`. A free-tier hosted adapter (Cloudflare KV or D1) is added behind the same interface at deploy time and selected by env (Req 9.11). No host-specific code is written before then.
3. **Status is a pure function of stored state and time (Req 5).** Expiry and the `aired`/`scheduled` split hold even when no API call arrives, because `statusOf(record, airLog, stationTime)` reads only those three inputs.
4. **The Air_Log is the shared overlay (Req 7).** Clients build the same base Schedule from committed content (broadcast-engine) and apply the server-published Air_Log, so every listener hears the same request read at the same Station_Time with no streaming server.

### New constants (`src/lib/requests/constants.ts`)

| Constant | Value | Requirement |
|---|---|---|
| `DISPLAY_NAME_MAX` | 32 | 3.3 |
| `DEDICATION_MAX` | 200 | 3.4 |
| `REQUEST_TTL_MS` | 1_800_000 | 5.5 |
| `AIR_LEAD_MS` | 90_000 | 6.2 |
| `RATE_LIMIT_COUNT` | 3 | 4.5 |
| `NETWORK_RATE_LIMIT_COUNT` | 10 | 4.1 |
| `RATE_LIMIT_WINDOW_MS` | 3_600_000 | 4.5 |
| `QUEUE_CAPACITY` | 20 | 4.6 |
| `AIR_LOG_RETENTION_MS` | 3_600_000 | 7.1 |
| `RECORD_TTL_MS` | 86_400_000 | 9.7 |
| `MAX_BODY_BYTES` | 2048 | 1.4 |
| `STORE_WRITE_RETRIES` | 3 | 9.5 |

`DEAD_AIR_BOUND_MS`, `DJ_SEGMENT_MIN_MS`, `DJ_SEGMENT_MAX_MS`, `LATE_NIGHT_OVERRUN_MS` are re-exported from `src/lib/scheduler/constants.ts`, never copied.

### New environment variables

Both are server-only and must be added to `.env.example` in the same change (Req 10.1):

```
# --- Listener requests ---
# Keyed-hash salt for listener tokens and network addresses. If unset, a random
# salt is generated at process start and rate limits reset on restart.
REQUESTS_HASH_SALT=
# memory (default) | <hosted adapter name chosen at deploy time>
REQUEST_STORE=memory
```

Neither uses the `NEXT_PUBLIC_` prefix (Req 10.2). The existing `NEXT_PUBLIC_DEBUG_CLOCK` is unchanged; see Demo timing.

## Architecture

```mermaid
flowchart LR
  subgraph client["browser (retro UI spec owns rendering)"]
    SLIP[request slip + status poll]
    NP[now-playing]
    SFP[Speech_Fallback_Player]
  end

  subgraph api["app/api/requests (server route handlers)"]
    SUB[POST submit]
    STAT[GET status]
    LOG[GET air-log]
    ADV[Request_Advancer]
  end

  subgraph lib["src/lib/requests (pure)"]
    MOD[Moderator]
    CAT[requestableTracks / catalog check]
    RL[rateLimit]
    SEL[Request_Selector]
    ST[Status_Function]
    OV[Air_Log_Overlay]
    CODEC[Request_Codec]
    VOCAB[Reject_Reason_Vocabulary]
    IFACE[Request_Store interface]
    MEM[Memory_Store]
  end

  subgraph sched["src/lib/scheduler + src/lib/dj (reused)"]
    BASE[scheduleForStationTime]
    RRC[composeRequestRead]
    RES[resolvePlayback]
  end

  SLIP --> SUB
  SLIP --> STAT
  NP --> LOG
  SUB --> ADV
  STAT --> ADV
  LOG --> ADV
  ADV --> IFACE
  IFACE --> MEM
  SUB --> MOD & CAT & RL & VOCAB
  ADV --> SEL & ST
  SEL --> RRC
  SEL --> BASE
  LOG --> OV
  OV --> BASE
  SFP --> RES
  ADV --> CODEC
```

### Layering rules

- `src/lib/requests/**` imports only `src/lib/scheduler`, `src/lib/dj`, `src/lib/licenses`, and Node's `crypto` for hashing/ids (through a small injected port, see below). It imports no React, Next.js, or browser global (Req 10.7). A guard in `npm run guards` enforces this by import scan, matching the existing provider guard.
- The route handlers are the only place that reads `process.env`, the server clock (`Date.now()`), and the caller's network address. They pass Station_Time, the Listener_Key and Network_Key, and a Request_Store into the pure functions. The pure functions never read ambient time or env.
- Hashing and id generation are injected as a `CryptoPort` so the pure logic and tests do not touch `node:crypto` directly:

```ts
export interface CryptoPort {
  /** Keyed hash of value with the server salt; hex or base64url. */
  keyedHash(value: string): string;
  /** URL-safe random id with at least `bits` of entropy. */
  randomId(bits: number): string;
}
```

The handler constructs the real `CryptoPort` from `REQUESTS_HASH_SALT`; tests pass a deterministic stub.

### Request_Advancer

Every Request_API call runs the Request_Advancer before reading or writing request state, so status and the Air_Log are always current without a background job:

```mermaid
sequenceDiagram
  participant H as route handler
  participant S as Request_Store
  participant A as Request_Advancer
  participant SEL as Request_Selector
  H->>S: load state (records, airLog, counters, version)
  H->>A: advance(state, baseSchedule, stationTime)
  A->>SEL: select(activeRequests, airLog, baseSchedule, stationTime)
  SEL-->>A: newAssignments, rejections
  A->>A: apply expiry (Req 5.5), 24h cleanup (Req 9.7)
  A->>S: write(state', expectedVersion)
  alt version conflict
    H->>S: reload and retry (up to 3)
  else refused after 3
    H-->>H: retry-later response, no new record
  end
```

The Request_Advancer is a pure function `advance(state, baseSchedule, stationTime) -> { state', newAssignments, rejections }`. The handler performs the compare-and-set write loop (Req 9.4, 9.5, 9.6).

## Components and Interfaces

### `src/lib/requests/reject-reason.ts` (Reject_Reason_Vocabulary)

```ts
export type RejectReason =
  | "malformed_request" | "name_missing" | "name_too_long" | "name_disallowed"
  | "message_too_long" | "message_disallowed" | "not_in_catalog"
  | "rate_limited" | "queue_full" | "expired" | "read_failed";
export const REJECT_REASONS: readonly RejectReason[];
/** Fixed English, Station voice, blame-free (Req 5.11). */
export const REJECT_REASON_TEXT: Readonly<Record<RejectReason, string>>;
export function isRejectReason(x: unknown): x is RejectReason;
```

### `src/lib/requests/moderation.ts` (Moderator)

```ts
export interface ModerationRules { terms: string[]; patterns: RegExp[]; }
export type ModerationField = "name" | "dedication";
export type ModerationResult =
  | { ok: true; name: string; dedication: string }
  | { ok: false; reason: Extract<RejectReason,
      "name_missing" | "name_too_long" | "name_disallowed" | "message_too_long" | "message_disallowed"> };

/** NFKC, strip control chars, collapse whitespace, trim. Pure, total, idempotent (Req 3.1, 3.9). */
export function normalizeText(s: string): string;
export function loadModerationRules(moderation: unknown, bannedTerms: unknown): ModerationRules;
export function moderate(rawName: string, rawDedication: string, rules: ModerationRules): ModerationResult;
```

- `moderate` normalizes both fields, checks the name for empty / length / disallowed, then the dedication for length / disallowed, returning the first failing Reject_Reason in that order (Req 3.2–3.6).
- "Disallowed" = a whole-word case-insensitive Moderation_Rules match, a URL (`scheme://`, `www.`, bare `name.tld`), an email, a run of 7+ digits (phone), or markup (HTML/XML tag, Markdown link/emphasis) (Req 3.5, 3.6, 3.7).
- Moderation_Rules = `content/requests/moderation.json` terms ∪ `content/personas/banned-terms.json`. The handler reads the files; `loadModerationRules` takes parsed JSON (keeps the module pure, Req 10.7, 3.11).
- On success the normalized strings become the `RequestRecord` `displayName` and `dedication`, which are exactly what `composeRequestRead` consumes.

### `src/lib/requests/catalog.ts`

```ts
export interface RequestableTrack { file: string; title: string; artist: string; blockId: BlockId; }
/** Union of catalogTracks over every block, de-duplicated by file (Req 2.4). */
export function requestableTracks(playlist: Playlist, licenses: LicenseIndex): RequestableTrack[];
/** True iff file is a Catalog_Track of at least one block (Req 2.1–2.3). */
export function isRequestable(file: string, playlist: Playlist, licenses: LicenseIndex): boolean;
```

Both delegate to the existing `catalogTracks`, so the CC0-only music rule is inherited (`licenses.isApproved(file, "music")`).

### `src/lib/requests/rate-limit.ts`

```ts
export interface RateCounters { /** key -> ascending accept timestamps within the window. */ byKey: Record<string, number[]>; }
export type RateKind = "listener" | "network";
/** Can another submission be accepted for these keys at stationTime? (Req 4.1, 4.5) */
export function withinRateLimit(counters: RateCounters, listenerKey: string, networkKey: string, stationTime: number): boolean;
/** Record one accepted-to-check submission; prunes stamps older than the window (Req 4.4). */
export function recordSubmission(counters: RateCounters, listenerKey: string, networkKey: string, stationTime: number): RateCounters;
```

A submission counts the moment it reaches the rate-limit check, even if moderation or the catalog check later rejects it (Req 4.4). The per-key cap is `RATE_LIMIT_COUNT` for listener keys and `NETWORK_RATE_LIMIT_COUNT` for network keys over any rolling `RATE_LIMIT_WINDOW_MS`.

### `src/lib/requests/status.ts` (Status_Function)

```ts
export type RequestStatus = "queued" | "scheduled" | "aired" | "rejected";
export interface StatusView {
  status: RequestStatus;
  reason?: RejectReason;      // present iff rejected
  airedMs?: number;           // present iff scheduled or aired
}
export function statusOf(record: RequestRecord2, airLog: AirLog, stationTime: number): StatusView;
```

`statusOf` reads only its arguments (Req 5). Precedence: stored Reject_Reason → Air_Assignment (`scheduled` before `airedMs`, `aired` at/after) → `expired` at `submittedMs + REQUEST_TTL_MS` → `queued`. This ordering gives the terminal-state (5.8) and monotonic-status (5.10) guarantees directly.

### `src/lib/requests/selector.ts` (Request_Selector)

```ts
export interface SelectionResult { assignments: AirAssignment[]; rejections: { requestId: string; reason: RejectReason }[]; }
export function selectRequests(input: {
  active: RequestRecord2[]; airLog: AirLog; baseSchedule: Schedule; stationTime: number;
  personas: Persona[]; blockConfig: BlockConfig; playlist: Playlist; licenses: LicenseIndex; rules: ContentRules;
}): SelectionResult;
```

Rules (Req 6):

- Keep every existing Air_Assignment unchanged (6.10); only `queued` records with no assignment are considered.
- Order candidates by `submittedMs`, ties by `requestId` (6.1).
- An eligible Air_Slot is a `music` item in the base Schedule that (a) starts ≥ `stationTime + AIR_LEAD_MS`, (b) starts ≤ `submittedMs + REQUEST_TTL_MS`, (c) lies in a Program_Block whose playlist contains the requested track, (d) is not part of the late-night hand-off sequence, and (e) leaves ≥ the block's `minTrackGapForDj` music items between it and any other Air_Slot or scheduled DJ slot (6.2–6.4). To keep the overlay splice safe (see below), an eligible slot must also have enough trailing playable duration in its block occurrence to absorb the request-read length (6.2 guard).
- At most one record per slot, one slot per record (6.5). On assignment, call `composeRequestRead(record, slotStartMs, …)`; store its text, duration, personaId and blockId in the Air_Assignment (6.6). Composer errors map to `read_failed` (too-long/copy-rejected/no-persona, slot left free) or `not_in_catalog` (6.7, 6.8).
- Deterministic: identical inputs give identical assignments and rejections (6.9); no RNG, no clock beyond the passed `stationTime`.

### `src/lib/requests/overlay.ts` (Air_Log_Overlay) — resolved open point

**The splice problem.** The base Schedule is contiguous: each item's `startMs` equals the previous item's `endMs`. An Air_Slot is one existing `music` item of duration `D_slot`. An assignment must place a request-read `dj` item (`D_read`, 8–45 s) **followed immediately by** the requested track (`D_track`) starting at the Aired_Time (Req 7.3). That inserts `D_read + D_track` where `D_slot` used to be, so everything after the slot would move and could spill across a block boundary, breaking late-night window rules and persona/block agreement.

**Resolution: bounded forward reflow confined to the block occurrence, with the tail clipped to the boundary.** The overlay rewrites only the block occurrence that contains the Air_Slot:

1. Split the base Schedule into block occurrences (`occurrencesOf`). Items in occurrences with no assignment are copied unchanged.
2. Within an occurrence `[occStart, occEnd)` that has assignments, process its Air_Slots in `startMs` order. For each, build the new item sequence: items before the slot unchanged; at the slot, a request-read `dj` item (`assetFile` absent, `segmentId = request-<id>`, `speechText` = stored text, `durationMs` = stored duration) then a `music` item for the requested track with title/artist copied from the License_Manifest; then the occurrence's remaining items in order.
3. Reflow contiguously from the slot: each item's `startMs` = previous `endMs`. This preserves contiguity by construction, so the resolver's `locate` always finds an item and there is zero internal dead air (well within `DEAD_AIR_BOUND_MS`, Req 7.6).
4. Clip the tail to the occurrence boundary: drop any reflowed item whose `startMs ≥ occEnd`, and clip the item straddling `occEnd` so its `endMs = occEnd`. Because the Selector guarantees trailing duration ≥ `D_read` after the slot (6.2 guard), only a trailing music/fill item is clipped — never the request-read or the requested track.

The next occurrence starts exactly at `occEnd`, so block boundaries, late-night windows (7.6) and persona/block agreement (7.7) are untouched: the request-read sits inside its occurrence and therefore carries that occurrence's persona. Items ending at or before the earliest Aired_Time are byte-for-byte unchanged (7.5). The overlay is a pure function of `(baseSchedule, airLog, licenses, blockConfig)`, so it is deterministic (7.4).

```ts
export function applyAirLog(baseSchedule: Schedule, airLog: AirLog, ctx: {
  licenses: LicenseIndex; blockConfig: BlockConfig;
}): Schedule;
```

Validity guard (Req 7.8): an assignment is skipped, leaving the base items for that slot in place, when its track is not a Catalog_Track for the client's manifest, or its Aired_Time is not the start of a `music` item in the base Schedule. A request-read item is emitted only for a Request_Id present in the given Air_Log (7.9).

```mermaid
flowchart TB
  A["base occurrence: m1 m2 (slot) m3 m4"] --> B["splice at slot: m1 m2 -> read+track -> m3 m4"]
  B --> C["reflow contiguous from slot start"]
  C --> D["clip trailing item to occEnd; drop overflow"]
  D --> E["occurrence still ends at occEnd; next occurrence unchanged"]
```

### `src/lib/requests/codec.ts` (Request_Codec)

```ts
export class RequestParseError extends Error { field?: string; }
export function parseRequestRecord(json: string): RequestRecord2;      // throws RequestParseError naming the field
export function serializeRequestRecord(r: RequestRecord2): string;
export function parseAirLog(json: string): AirLog;
export function serializeAirLog(log: AirLog): string;
```

Round-trip: `parse(serialize(x))` deep-equals `x` for all valid values (Req 9.10). Parse errors name the offending field (Req 9.8).

### `src/lib/requests/store.ts` (Request_Store + Memory_Store + Store_Factory)

```ts
export interface RequestState {
  version: number;
  records: Record<string, RequestRecord2>;   // by requestId
  airLog: AirLog;
  counters: RateCounters;
}
export interface RequestStore {
  load(): Promise<RequestState>;
  /** Compare-and-set: succeeds only if expectedVersion === stored version; bumps version (Req 9.4). */
  save(next: RequestState, expectedVersion: number): Promise<{ ok: true } | { ok: false; conflict: true }>;
}
export class MemoryStore implements RequestStore { /* in-process, seedable for tests */ }
export function createRequestStore(
  env: Readonly<Record<string, string | undefined>>, log: (m: string) => void,
): RequestStore; // memory for unset/"memory"/unknown (+ warning); hosted adapters added at deploy time (Req 9.2, 9.3, 9.11)
```

24-hour cleanup (Req 9.7) runs inside the Request_Advancer: records and assignments older than `RECORD_TTL_MS` past the later of submission or Aired_Time are dropped before each save.

### Route handlers: `app/api/requests/**`

| Route | Method | Behaviour |
|---|---|---|
| `app/api/requests/route.ts` | `POST` | Read body (≤ `MAX_BODY_BYTES`), derive Listener_Key and Network_Key via `CryptoPort`, rate-limit, moderate, catalog-check, queue-capacity-check; on success store a `queued` record and return `{ requestId, status, reason? }` (Req 1, 2, 3, 4). |
| `app/api/requests/[id]/route.ts` | `GET` | With the matching Listener_Token, run the Advancer and return `statusOf` plus track title/artist and Aired_Time; unknown id or wrong token returns an identical not-found (Req 5.6, 5.7). |
| `app/api/requests/air-log/route.ts` | `GET` | Run the Advancer and return assignments whose slot ends ≥ `stationTime − AIR_LOG_RETENTION_MS`, plus server `utcMs`; assignment fields only, no keys/tokens/rejected records (Req 7.1, 7.2). |

Handlers set `Cache-Control: no-store` and `export const dynamic = "force-dynamic"`, matching `app/api/time/route.ts`. The client polls the air-log at ≤ 30 s (Req 7.10); that interval constant lives with the retro-UI client and is out of scope here beyond exposing the endpoint.

## Data Models

```ts
/** Stored request. The composer input is the subset {requestId, displayName, dedication, trackFile}. */
export interface RequestRecord2 {
  requestId: string;          // >= 96 bits, URL-safe (Req 1.3)
  listenerKey: string;        // keyed hash of Listener_Token (Req, Glossary)
  networkKey: string;         // keyed hash of network address
  trackFile: string;
  displayName: string;        // moderated/normalized
  dedication: string;         // moderated/normalized, may be ""
  submittedMs: number;        // server Station_Time at receipt (Req 1.2)
  rejectReason?: RejectReason; // set when rejected at submission or by the selector
}

export interface AirAssignment {
  requestId: string;
  airedMs: number;            // Air_Slot start = request-read start (Req 7.3)
  blockId: BlockId;
  personaId: string;
  readText: string;           // composed request-read text
  readDurationMs: number;
  trackFile: string;
  assignedMs: number;
}

export interface AirLog { assignments: AirAssignment[]; }  // ordered by airedMs, then requestId
```

`RequestRecord` (the four-field composer input in `src/lib/dj/types.ts`) is derived from `RequestRecord2` and never redefined. The public Air_Log response is exactly `AirAssignment[]` plus a server `utcMs`; it never includes `listenerKey`, `networkKey`, tokens, or rejected records (Req 7.2, 10.4).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

These properties are verified with **fast-check**, each test running at least 100 iterations, with the Memory_Store, an injected Station_Time, and no network (Req 11.2).

### Property 1: Terminal state after TTL

*For all* Request_Records, Air_Logs and Station_Times at or after `submittedMs + REQUEST_TTL_MS`, `statusOf` returns `aired` or `rejected`.

**Validates: Requirements 5.8**

### Property 2: Rejected status always carries a vocabulary reason

*For all* Request_Records, Air_Logs and Station_Times, when `statusOf` returns `rejected` it returns a Reject_Reason in the Reject_Reason_Vocabulary whose Listener-facing text is non-empty.

**Validates: Requirements 5.1, 5.9, 5.11**

### Property 3: Aired requests name only catalog tracks

*For all* Request_Records, Air_Logs and Station_Times, when `statusOf` returns `aired` the record's `trackFile` is a Catalog_Track of the License_Manifest and playlist.

**Validates: Requirements 2.5**

### Property 4: Status is monotonic

*For all* Request_Records, Air_Logs and pairs of Station_Times `t1 < t2`, the statuses at `t1` and `t2` follow only the transitions `queued → scheduled`, `scheduled → aired`, and `queued → rejected`.

**Validates: Requirements 5.10, 5.2, 5.3, 5.4**

### Property 5: Rate-limit bound per key

*For all* sequences of Request_Submissions with timestamps, the number accepted for any single Listener_Key within any rolling `RATE_LIMIT_WINDOW_MS` is at most `RATE_LIMIT_COUNT`, and for any single Network_Key at most `NETWORK_RATE_LIMIT_COUNT`; submissions that reached the rate-limit check count even when later rejected.

**Validates: Requirements 4.1, 4.2, 4.4, 4.5**

### Property 6: Queue-capacity bound

*For all* sequences of Request_Submissions, selections and Station_Times, the number of Active_Requests Station-wide never exceeds `QUEUE_CAPACITY`.

**Validates: Requirements 4.3, 4.6**

### Property 7: Moderator idempotence

*For all* strings, moderating (normalizing) an already-moderated display name or dedication returns the same string.

**Validates: Requirements 3.1, 3.8, 3.9**

### Property 8: Moderator output safety

*For all* display names and dedications accepted by the Moderator, the accepted strings contain no Moderation_Rules entry, no URL, no email address, no 7+ digit phone number, and no markup.

**Validates: Requirements 3.5, 3.6, 3.7, 3.10**

### Property 9: Catalog check

*For all* License_Manifests, playlists and `trackFile` values, the catalog check accepts the file if and only if it is a Catalog_Track (a manifest row with `allowed: true`, music, CC0, present in a block's playlist); files that are absent or `allowed: false` are rejected with `not_in_catalog`.

**Validates: Requirements 2.1, 2.2, 2.3**

### Property 10: Selector determinism

*For all* identical `(active, airLog, baseSchedule, stationTime)` inputs, the Request_Selector returns identical assignments and rejections.

**Validates: Requirements 6.9**

### Property 11: Selector slot rules

*For all* base Schedules, queued records and Station_Times, every Air_Assignment the Selector produces targets a `music` Air_Slot that starts at least `AIR_LEAD_MS` ahead and no later than `submittedMs + REQUEST_TTL_MS`, lies in a block whose playlist contains the track, is not a late-night hand-off slot, leaves at least `minTrackGapForDj` music items from any other Air_Slot or DJ slot, and is assigned to exactly one record (and each record to at most one slot).

**Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.5**

### Property 12: Selector preserves existing assignments

*For all* runs with a non-empty Air_Log, every pre-existing Air_Assignment is present unchanged in the result.

**Validates: Requirements 6.10**

### Property 13: Overlay determinism

*For all* identical base Schedules and Air_Logs, the Air_Log_Overlay returns an identical on-air Schedule.

**Validates: Requirements 7.4**

### Property 14: Overlay prefix stability

*For all* base Schedules and Air_Logs, every Schedule_Item ending at or before the earliest Aired_Time is unchanged in the on-air Schedule.

**Validates: Requirements 7.5**

### Property 15: Overlay structural invariants

*For all* base Schedules and Air_Logs, the on-air Schedule is contiguous (each item starts where the previous ends), has no gap between playable items exceeding `DEAD_AIR_BOUND_MS`, and keeps every block occurrence within its original boundary so the late-night window rules of the broadcast-engine spec still hold.

**Validates: Requirements 7.6**

### Property 16: Overlay persona agreement

*For all* on-air Schedules produced by the overlay, every request-read item carries the persona id of the Program_Block that contains its start time.

**Validates: Requirements 7.7**

### Property 17: No air without assignment

*For all* on-air Schedules produced by the overlay, a request-read item exists only for a Request_Id that has an Air_Assignment in the given Air_Log.

**Validates: Requirements 7.9**

### Property 18: Air_Log response privacy

*For all* stored states, the Air_Log response contains only Air_Assignment fields and the server time — no Listener_Token, Listener_Key, Network_Key, or rejected Request_Record.

**Validates: Requirements 7.2, 10.4**

### Property 19: Aired read names requester and track

*For all* Air_Assignments, the stored request-read text contains the moderated display name and the requested track title.

**Validates: Requirements 8.4**

### Property 20: Store compare-and-set

*For all* interleavings of writes, a `save` succeeds only when its `expectedVersion` equals the stored version, and each accepted write strictly increases the version.

**Validates: Requirements 9.4**

### Property 21: Codec round-trip

*For all* valid Request_Record and Air_Log values, parsing the serialized JSON produces an equivalent value.

**Validates: Requirements 9.10**

### Property 22: Request_Id uniqueness and shape

*For all* batches of generated Request_Ids, every id is distinct, URL-safe, and carries at least 96 bits of entropy.

**Validates: Requirements 1.3**

### Property 23: Malformed submission rejected

*For all* bodies that are not valid JSON, exceed `MAX_BODY_BYTES`, lack `trackFile`, `displayName` or the Listener_Token, or have a field of the wrong type, the Request_API rejects with `malformed_request`.

**Validates: Requirements 1.4**

## Error Handling

- **Malformed input (Req 1.4).** Oversize or unparseable bodies and wrong-typed fields are rejected with `malformed_request` before any store write; nothing is persisted unless a Listener_Token was present (Req 1.5).
- **Moderation / catalog / rate / queue rejects.** Each returns its vocabulary code and text (Req 5.1, 5.11). A rate-limit or queue reject still counts toward the rate limit (Req 4.4) and is stored as a `rejected` record only when the token was present.
- **Composer failure in the Selector (Req 6.7, 6.8).** `too-long`/`copy-rejected`/`no-persona` → `read_failed` and the slot is freed; `track-not-in-catalog` → `not_in_catalog`.
- **Store version conflict (Req 9.5, 9.6).** The handler reloads and retries the CAS write up to `STORE_WRITE_RETRIES`; after that it returns a retry-later response and creates no record.
- **Invalid Air_Assignment on the client (Req 7.8).** The overlay skips it and leaves the base items in place, so a stale or manifest-mismatched log never corrupts the on-air Schedule. The resolver remains total: it still returns bounded silence or a legal Fallback_Item for any missing audio.
- **Browser cannot speak the read (Req 8.3).** The existing Speech_Fallback_Player reports `speech:<itemId>` unavailable; the resolver tiles a legal Fallback_Item while the request-read text stays visible and the requested track keeps its time.
- **Missing salt (Req 10.3).** The handler generates a random `REQUESTS_HASH_SALT` at process start and logs a warning that rate limits reset on restart; it logs only Request_Ids, statuses and Reject_Reason codes, never names, dedications, tokens or addresses (Req 10.4, 10.5).

## Testing Strategy

PBT applies here: the moderation, rate limit, selector, status, overlay, store-CAS and codec logic are pure functions with large input spaces and clear universal properties, so fast-check is the right tool. The route handlers and the client speech path are thin integration layers tested by example.

**Property tests** (fast-check, ≥ 100 iterations, Memory_Store, injected clock, no network). One property-based test per correctness property above, co-located as `*.property.test.ts` next to the module:

- `status.property.test.ts` — Properties 1, 2, 3, 4.
- `rate-limit.property.test.ts` — Properties 5, 6.
- `moderation.property.test.ts` — Properties 7, 8.
- `catalog.property.test.ts` — Property 9.
- `selector.property.test.ts` — Properties 10, 11, 12.
- `overlay.property.test.ts` — Properties 13, 14, 15, 16, 17.
- `air-log.property.test.ts` — Property 18.
- `request-read-content.property.test.ts` — Property 19.
- `store.property.test.ts` — Property 20.
- `codec.property.test.ts` — Property 21.
- `id.property.test.ts` — Property 22.
- `submit-validation.property.test.ts` — Property 23.

Each test carries the tag comment: **Feature: listener-requests, Property {number}: {property text}** and references the design property. Generators reuse `src/lib/scheduler/testing/arbitraries.ts` for schedules and extend it with request, submission-sequence, and manifest arbitraries, including edge cases: `allowed: false` and absent license rows (Req 2.3), banned terms in mixed case and at word boundaries (Req 3.7), boundary lengths around `DISPLAY_NAME_MAX`/`DEDICATION_MAX` (Req 3.3, 3.4), times exactly at Aired_Time and at `submittedMs + REQUEST_TTL_MS` (Req 5.3, 5.5), and invalid assignments for the overlay skip path (Req 7.8).

**Example tests** (`*.test.ts`):

- One submission per Reject_Reason through the real route handlers, asserting the returned code and text (Req 11.3).
- Status handler returning each of `queued`, `scheduled`, `aired`, `rejected`, and the indistinguishable not-found for unknown id / wrong token (Req 5.6, 5.7).
- Submission time equals the injected Station_Time (Req 1.2); missing dedication stored as `""` (Req 1.6).
- Air_Log window filter and server-time field (Req 7.1); overlay emitting the request-read + track pair for one assignment (Req 7.3).
- `Store_Factory` returning Memory_Store for unset/`memory`/unknown values with a warning (Req 9.2, 9.3); CAS conflict reload-and-retry, and retry-later after 3 refusals (Req 9.5, 9.6); 24-hour cleanup at the boundary (Req 9.7).
- Codec parse error names the offending field (Req 9.8).
- Missing-salt warning path (Req 10.3); a log-capture test asserting no name/dedication/token/address is logged (Req 10.4, 10.5).
- A resolver example: a request-read `dj` item resolves to `speech-fallback` and the requested track keeps its slot (Req 8.1, 8.3), reusing the broadcast-engine resolver.

**Guards** (`npm run guards`, import scan): `src/lib/requests/**` imports no React, Next.js, browser global, or provider/network module (Req 10.6, 10.7), and no request secret uses the `NEXT_PUBLIC_` prefix (Req 10.2).

## Demo timing

The demo jump to the late-night show uses the existing preview-only debug clock gated by `NEXT_PUBLIC_DEBUG_CLOCK` (product steering). Because status and the Air_Log are pure functions of Station_Time, advancing the debug clock makes a freshly submitted request pass `AIR_LEAD_MS` and reach an Air_Slot within the demo window without any new code or scope: the Selector assigns it on the next API call and the overlay airs it at the shared Aired_Time. No debug path is added on the server; the production clock stays authoritative for real listeners.

## Implementation notes (2026-11-26)

Where the code differs from or adds to the text above:

- **Overlay splice (changes the "resolved open point").** The reflow-and-clip plan above has two holes: when the requested track is shorter than the Air_Slot, the reflowed occurrence ends early and leaves a gap before `occEnd`; when it is longer, reflowed items can start after the late-night window end while still marked `late-night`, which breaks broadcast-engine Property 15. The code (`src/lib/requests/splice.ts`) instead keeps every later base item at its original time: the read and the track are placed at the Aired_Time, the splice resumes at the first base item of the same block occurrence that starts at or after the track end, and the gap before it is filled with approved idents/beds of the block (longest that fits, else the shortest cut to fit) and at most one silence no longer than `DEAD_AIR_BOUND_MS` (never next to a base silence). If no such base item exists in the occurrence, or the gap cannot be filled legally, the slot is not eligible. The Selector and the overlay call the same `planSplice`, so the server only assigns slots every client can apply, and a later assignment whose slot falls inside an earlier splice is skipped.
- `applyAirLog(baseSchedule, airLog, ctx)` takes `ctx = { licenses, blockConfig, playlist }`: track durations come from the playlist, as in the base Schedule. `airLogView(state, stationTime, playlist)` takes the playlist for the same reason (slot end).
- `statusOf` only counts an Air_Assignment whose `airedMs` is at most `submittedMs + REQUEST_TTL_MS`. The Selector never writes any other, and this keeps the terminal-state property for any stored log.
- Late-night hand-off sequence (Req 6.4) = the DJ item that opens a late-night block occurrence plus the first music item after it.
- A Request_Record rejected at submission stores `displayName: ""` and `dedication: ""`: unmoderated listener text is never stored. Malformed bodies do not count toward the Rate_Limit; a submission counts once it passes the rate-limit check, so later moderation and catalog rejects count (Req 4.4).
- The Listener_Token must be a string of 16 to 256 characters without surrounding whitespace; anything else counts as missing (`malformed_request`, no record).
- Moderation: control (Cc) and format (Cf) characters are removed, whitespace controls become spaces, and the steps repeat to a fixed point so normalization is idempotent. Any `://`, any `@` touching a non-space character, `&entity;`, `~~`, `__` and backticks are disallowed. Rule patterns get the `i` flag (and `u` when they compile with it).
- `STATION_SEED = "godwoken-air"` lives in `src/lib/scheduler/constants.ts`; the server and every client build the base Schedule with it.
- The route handlers run the Advancer over the base Schedules for `now` and for `now + AIR_LEAD_MS + REQUEST_TTL_MS` (two days when that crosses midnight). A fourth refused CAS write (one try plus `STORE_WRITE_RETRIES`) gives `503 { status: "retry_later" }`. HTTP codes: `201` queued, `429` rate_limited, `422` other rejections, `404 { status: "not_found" }` for status calls with an unknown id or wrong/missing token. The status call reads the token from the `x-listener-token` header. `GET /api/requests/catalog` lists the requestable tracks.
- The handler instance is a process-wide singleton on `globalThis`, so every route module shares one Memory_Store. The Memory_Store is per process: on a multi-instance or serverless host each instance has its own request line until a hosted adapter exists (Req 9.11).
- Property tests are one file each (`*.pNN-<name>.property.test.ts`, 23 files) instead of the grouping listed under Testing Strategy.
