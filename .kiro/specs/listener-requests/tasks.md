# Implementation Plan: Listener Requests

## Overview

The request line is built bottom-up in TypeScript on top of the implemented `broadcast-engine` and `ai-dj-tts` specs. Constants, types, the Reject_Reason_Vocabulary and the env and lint changes come first. The pure modules in `src/lib/requests/` follow in dependency order: Moderator, catalog check, rate limit, Status_Function, Request_Codec, Request_Store with Memory_Store and Store_Factory, then Request_Selector, Air_Log_Overlay, the submission pipeline, the Request_Advancer and the public Air_Log view. The thin Next.js route handlers under `app/api/requests/` come last, then the import guards.

Each correctness property from `design.md` gets its own fast-check test file (`*.pNN-<name>.property.test.ts`, `{ numRuns: NUM_RUNS }` with `NUM_RUNS = 100` from `src/lib/scheduler/testing/helpers.ts`) next to the code it checks. Tech steering makes property tests for requests required, so no property test in this plan is marked optional. All tests use the Memory_Store, an injected Station_Time and a deterministic `CryptoPort` stub, and the existing no-network Vitest setup blocks `fetch`. Checkpoints run `npm run check` (typecheck + lint + guards + tests). The hosted store adapter (Req 9.11) stays deferred to deploy time.

## Tasks

- [ ] 1. Constants, types, vocabulary and project wiring
  - [ ] 1.1 Implement request constants in `src/lib/requests/constants.ts`
    - `DISPLAY_NAME_MAX = 32`, `DEDICATION_MAX = 200`, `REQUEST_TTL_MS = 1_800_000`, `AIR_LEAD_MS = 90_000`, `RATE_LIMIT_COUNT = 3`, `NETWORK_RATE_LIMIT_COUNT = 10`, `RATE_LIMIT_WINDOW_MS = 3_600_000`, `QUEUE_CAPACITY = 20`, `AIR_LOG_RETENTION_MS = 3_600_000`, `RECORD_TTL_MS = 86_400_000`, `MAX_BODY_BYTES = 2048`, `STORE_WRITE_RETRIES = 3`
    - Re-export `DEAD_AIR_BOUND_MS`, `DJ_SEGMENT_MIN_MS`, `DJ_SEGMENT_MAX_MS`, `LATE_NIGHT_OVERRUN_MS` from `../scheduler/constants` (no copies)
    - _Requirements: 1.4, 3.3, 3.4, 4.5, 4.6, 5.5, 6.2, 7.1, 9.5, 9.7_
  - [ ] 1.2 Implement the Reject_Reason_Vocabulary in `src/lib/requests/reject-reason.ts`
    - `RejectReason` union, `REJECT_REASONS`, `REJECT_REASON_TEXT` (fixed English in the Station voice, names the cause, never blames the Listener), `isRejectReason`
    - The only module that defines Reject_Reason codes or texts
    - _Requirements: 5.1, 5.9, 5.11_
  - [ ] 1.3 Add request environment variables to `.env.example`
    - Add the `# --- Listener requests ---` section with `REQUESTS_HASH_SALT=` and `REQUEST_STORE=memory` and the comments from the design
    - No `NEXT_PUBLIC_` prefix
    - _Requirements: 10.1, 10.2_
  - [ ] 1.4 Extend the purity lint rule in `eslint.config.mjs`
    - For `src/lib/requests/**`: also restrict `node:crypto`, `crypto`, `node:fs`, `fs`, `@/lib/providers/*` and `next/*` (React, Next.js and browser globals are already restricted for `src/lib/**`)
    - _Requirements: 10.6, 10.7_
  - [ ] 1.5 Define request data types in `src/lib/requests/types.ts`
    - `RequestRecord2`, `AirAssignment`, `AirLog`, `RateCounters`, `RequestState`, `RequestStatus`, `StatusView`, `CryptoPort`, `RequestSubmission`, `SubmitResponse`
    - Import `BlockId`, `Schedule` from `@/lib/scheduler/types`, `RequestRecord` from `@/lib/dj/types`, `RejectReason` from task 1.2; do not redefine broadcast-engine or ai-dj-tts types
    - Add `toComposerRecord(r: RequestRecord2): RequestRecord` (the four-field subset)
    - _Requirements: 1.1, 6.6, 9.1_
  - [ ]* 1.6 Write unit tests in `src/lib/requests/reject-reason.test.ts`
    - Every code has non-empty text, texts contain no "you failed"-style blame words from a small oracle list, `isRejectReason` rejects unknown strings, constants equal the design values
    - _Requirements: 5.11_
  - [ ] 1.7 Implement shared test helpers in `src/lib/requests/testing/`
    - `crypto-stub.ts`: deterministic `CryptoPort` (`keyedHash` as a stable string transform, `randomId` from a counter)
    - `arbitraries.ts`: Request_Records (with and without `rejectReason`), Air_Logs, Station_Times biased to exactly `submittedMs + REQUEST_TTL_MS` and exactly `airedMs`, submission sequences with timestamps and repeated Listener_Keys and Network_Keys, License_Manifests with `allowed: false` and absent rows, names and dedications with mixed-case banned terms at word boundaries, URLs, emails, 7+ digit runs, tags, Markdown, control chars, NFKC-sensitive characters, and lengths around `DISPLAY_NAME_MAX` and `DEDICATION_MAX`
    - Reuse `src/lib/scheduler/testing/arbitraries.ts` for Schedules, Block_Configs and playlists
    - `oracles.ts`: independent URL, email, phone, markup and whole-word term detectors, written separately from `moderation.ts`
    - _Requirements: 11.1, 11.2_

- [ ] 2. Moderator
  - [ ] 2.1 Add `content/requests/moderation.json`
    - Blocked-term list for listener text (slurs and abuse placeholders, ad and sponsor phrases); shape `{ "terms": string[], "patterns": string[] }` matching `banned-terms.json`
    - _Requirements: 3.5, 3.6_
  - [ ] 2.2 Implement `src/lib/requests/moderation.ts`
    - `normalizeText`: NFKC, strip control characters, collapse whitespace runs to one space, trim; total and idempotent
    - `loadModerationRules(moderation, bannedTerms)` takes parsed JSON and unions the two lists; invalid pattern names its index
    - `moderate(rawName, rawDedication, rules)`: checks in order `name_missing`, `name_too_long`, `name_disallowed`, `message_too_long`, `message_disallowed`; disallowed = case-insensitive whole-word rule match, URL (`scheme://`, `www.`, bare `name.tld`), email, 7+ digit run (digits counted across spaces, dots and dashes), HTML/XML tag, Markdown link or emphasis
    - Returns normalized strings on success; no LlmProvider, network or file access
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.11_
  - [ ] 2.3 Write property test `src/lib/requests/moderation.p07-idempotence.property.test.ts`
    - **Property 7: Moderator idempotence**
    - **Validates: Requirements 3.1, 3.8, 3.9**
  - [ ] 2.4 Write property test `src/lib/requests/moderation.p08-output-safety.property.test.ts`
    - **Property 8: Moderator output safety**
    - Check accepted strings with the independent oracles from task 1.7
    - **Validates: Requirements 3.5, 3.6, 3.7, 3.10**
  - [ ]* 2.5 Write example tests in `src/lib/requests/moderation.test.ts`
    - Length 32/33 and 200/201 after normalization, check order when several rules fail, committed `moderation.json` and `banned-terms.json` load, banned term inside a longer word is allowed
    - _Requirements: 3.2, 3.3, 3.4, 3.7_

- [ ] 3. Catalog check and rate limit
  - [ ] 3.1 Implement `src/lib/requests/catalog.ts`
    - `requestableTracks(playlist, licenses)`: union of `catalogTracks` over every block, de-duplicated by file, sorted by file, title and artist from the License_Manifest
    - `isRequestable(file, playlist, licenses)`
    - Delegates to `catalogTracks` from `src/lib/dj/catalog.ts`; no new license logic
    - _Requirements: 2.1, 2.2, 2.3, 2.4_
  - [ ] 3.2 Write property test `src/lib/requests/catalog.p09-catalog-check.property.test.ts`
    - **Property 9: Catalog check**
    - **Validates: Requirements 2.1, 2.2, 2.3**
  - [ ] 3.3 Implement `src/lib/requests/rate-limit.ts`
    - `withinRateLimit(counters, listenerKey, networkKey, stationTime)` with `RATE_LIMIT_COUNT` per Listener_Key and `NETWORK_RATE_LIMIT_COUNT` per Network_Key over the rolling `RATE_LIMIT_WINDOW_MS`
    - `recordSubmission(...)` returns new counters (no mutation), appends the stamp for both keys, prunes stamps outside the window
    - Keys are namespaced (`l:` / `n:`) so a Listener_Key never collides with a Network_Key
    - _Requirements: 4.1, 4.4, 4.5_
  - [ ] 3.4 Write property test `src/lib/requests/rate-limit.p05-bound.property.test.ts`
    - **Property 5: Rate-limit bound per key**
    - Drive sequences through `withinRateLimit` then `recordSubmission` for every submission that reaches the check, including ones marked as later rejected
    - **Validates: Requirements 4.1, 4.2, 4.4, 4.5**

- [ ] 4. Status_Function
  - [ ] 4.1 Implement `statusOf(record, airLog, stationTime)` in `src/lib/requests/status.ts`
    - Precedence: stored `rejectReason` → Air_Assignment (`scheduled` before `airedMs`, `aired` at or after) → `expired` at or after `submittedMs + REQUEST_TTL_MS` → `queued`
    - Reads only its arguments; `reason` present iff `rejected`, `airedMs` present iff `scheduled` or `aired`
    - Add `isActive(record, airLog, stationTime)` (`queued` or `scheduled`)
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_
  - [ ] 4.2 Write property test `src/lib/requests/status.p01-terminal.property.test.ts`
    - **Property 1: Terminal state after TTL**
    - **Validates: Requirements 5.8**
  - [ ] 4.3 Write property test `src/lib/requests/status.p02-reason.property.test.ts`
    - **Property 2: Rejected status always carries a vocabulary reason**
    - **Validates: Requirements 5.1, 5.9, 5.11**
  - [ ] 4.4 Write property test `src/lib/requests/status.p03-aired-catalog.property.test.ts`
    - **Property 3: Aired requests name only catalog tracks**
    - Build Air_Logs through the Request_Selector input rules (assignments only for Catalog_Tracks) and check `statusOf` with `isRequestable`
    - **Validates: Requirements 2.5**
  - [ ] 4.5 Write property test `src/lib/requests/status.p04-monotonic.property.test.ts`
    - **Property 4: Status is monotonic**
    - **Validates: Requirements 5.10, 5.2, 5.3, 5.4**

- [ ] 5. Request_Codec and Request_Store
  - [ ] 5.1 Implement `src/lib/requests/codec.ts`
    - `RequestParseError` with `field`; `parseRequestRecord`, `serializeRequestRecord`, `parseAirLog`, `serializeAirLog`
    - Parse checks every field type, `rejectReason` via `isRejectReason`, `blockId` against the scheduler's block ids; messages name the field (`assignments[<i>].<field>` for Air_Logs)
    - Serialize with stable key order; Air_Log sorted by `airedMs`, then `requestId`
    - _Requirements: 9.8, 9.9_
  - [ ] 5.2 Write property test `src/lib/requests/codec.p21-round-trip.property.test.ts`
    - **Property 21: Codec round-trip**
    - **Validates: Requirements 9.10**
  - [ ] 5.3 Write example tests in `src/lib/requests/codec.test.ts`
    - Invalid JSON, missing field, wrong type, unknown Reject_Reason and unknown block id each give a `RequestParseError` naming the field
    - _Requirements: 9.8_
  - [ ] 5.4 Implement `src/lib/requests/store.ts`
    - `RequestStore` interface (`load`, compare-and-set `save(next, expectedVersion)`), `emptyState()`
    - `MemoryStore`: in-process, seedable with an initial state, returns deep copies from `load` so callers cannot mutate stored state, bumps `version` on each accepted write
    - `createRequestStore(env, log)`: Memory_Store for unset or `memory`; unknown value gives Memory_Store plus a warning naming the value; the single place that constructs a concrete Request_Store; no hosted adapter now
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.11_
  - [ ] 5.5 Write property test `src/lib/requests/store.p20-cas.property.test.ts`
    - **Property 20: Store compare-and-set**
    - **Validates: Requirements 9.4**
  - [ ] 5.6 Write example tests in `src/lib/requests/store.test.ts`
    - Factory returns Memory_Store for unset, `memory` and an unknown value; the unknown-value warning names the value and prints no other env value
    - _Requirements: 9.2, 9.3_

- [ ] 6. Checkpoint: pure request core
  - Run `npm run check`. Ensure all tests pass, ask the user if questions arise.

- [ ] 7. Request_Selector
  - [ ] 7.1 Implement `selectRequests(input)` in `src/lib/requests/selector.ts`
    - Keep existing Air_Assignments unchanged; consider only `queued` records with no assignment, ordered by `submittedMs`, ties by `requestId`
    - Eligible Air_Slot: `music` item in the base Schedule, `startMs >= stationTime + AIR_LEAD_MS`, `startMs <= submittedMs + REQUEST_TTL_MS`, block occurrence whose playlist contains the track, not in the late-night `hand-off` sequence, at least `minTrackGapForDj` music items from any other Air_Slot or DJ slot, and enough trailing duration in its block occurrence to absorb the request-read length
    - One record per slot, one slot per record; call `composeRequestRead(toComposerRecord(record), slotStartMs, …)` and store text, duration, persona id and block id; `too-long` / `copy-rejected` / `no-persona` → `read_failed` (slot stays free), `track-not-in-catalog` → `not_in_catalog`
    - A record with no eligible slot stays `queued` (it expires through the Status_Function); no RNG, no ambient time
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10_
  - [ ] 7.2 Write property test `src/lib/requests/selector.p10-determinism.property.test.ts`
    - **Property 10: Selector determinism**
    - **Validates: Requirements 6.9**
  - [ ] 7.3 Write property test `src/lib/requests/selector.p11-slot-rules.property.test.ts`
    - **Property 11: Selector slot rules**
    - Use the real `scheduleForStationTime` for base Schedules and the independent `insideLate` helper from `src/lib/scheduler/testing/helpers.ts`
    - **Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.5**
  - [ ] 7.4 Write property test `src/lib/requests/selector.p12-preserve.property.test.ts`
    - **Property 12: Selector preserves existing assignments**
    - **Validates: Requirements 6.10**
  - [ ] 7.5 Write property test `src/lib/requests/selector.p19-read-content.property.test.ts`
    - **Property 19: Aired read names requester and track**
    - Assignments from `selectRequests` with the committed personas; read text contains the moderated display name and the License_Manifest title
    - **Validates: Requirements 8.4**
  - [ ]* 7.6 Write example tests in `src/lib/requests/selector.test.ts`
    - One composer error of each kind with a stub persona set, slot freed after `read_failed` and taken by the next request, request with TTL before any eligible slot stays unassigned
    - _Requirements: 6.7, 6.8_

- [ ] 8. Air_Log_Overlay
  - [ ] 8.1 Implement `applyAirLog(baseSchedule, airLog, ctx)` in `src/lib/requests/overlay.ts`
    - Split by `occurrencesOf`; copy occurrences with no valid assignment unchanged
    - Skip an assignment whose track is not a Catalog_Track for `ctx.licenses` or whose `airedMs` is not the start of a `music` item in the base Schedule
    - Splice a `dj` item (`segmentId: "request-<id>"`, no `assetFile`, `speechText` = stored text, stored duration, persona and block of the occurrence) then a `music` item for the track (title and artist from the License_Manifest), reflow contiguously, drop items starting at or after the occurrence end and clip the straddling item to it
    - Pure and deterministic
    - _Requirements: 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9_
  - [ ] 8.2 Write property test `src/lib/requests/overlay.p13-determinism.property.test.ts`
    - **Property 13: Overlay determinism**
    - **Validates: Requirements 7.4**
  - [ ] 8.3 Write property test `src/lib/requests/overlay.p14-prefix.property.test.ts`
    - **Property 14: Overlay prefix stability**
    - **Validates: Requirements 7.5**
  - [ ] 8.4 Write property test `src/lib/requests/overlay.p15-structure.property.test.ts`
    - **Property 15: Overlay structural invariants**
    - Air_Logs from the real `selectRequests` plus random invalid assignments; check contiguity, gaps within `DEAD_AIR_BOUND_MS`, and that every occurrence keeps its start and end
    - **Validates: Requirements 7.6**
  - [ ] 8.5 Write property test `src/lib/requests/overlay.p16-persona.property.test.ts`
    - **Property 16: Overlay persona agreement**
    - **Validates: Requirements 7.7**
  - [ ] 8.6 Write property test `src/lib/requests/overlay.p17-no-air-without-assignment.property.test.ts`
    - **Property 17: No air without assignment**
    - **Validates: Requirements 7.9**
  - [ ] 8.7 Write example tests in `src/lib/requests/overlay.test.ts`
    - One assignment yields the read item then the track item at the Aired_Time (7.3); a non-catalog track and a misaligned Aired_Time are skipped with base items kept (7.8)
    - Resolver example: with the real `resolvePlayback`, the request-read item resolves to `speech-fallback` with `speechText`, and with `speech:<itemId>` unavailable it tiles a legal Fallback_Item while the requested track keeps its start time
    - _Requirements: 7.3, 7.8, 8.1, 8.3_

- [ ] 9. Submission pipeline, Request_Advancer and Air_Log view
  - [ ] 9.1 Implement `submitRequest(state, body, ctx)` in `src/lib/requests/submit.ts`
    - `parseSubmission(rawBody)`: `malformed_request` for over `MAX_BODY_BYTES`, invalid JSON, missing `trackFile` / `displayName` / `listenerToken`, or wrong field types; missing dedication becomes `""`
    - Order: validate → rate-limit check (record the submission for both keys) → one-active-request per Listener_Key (`rate_limited`) → `moderate` → `isRequestable` (`not_in_catalog`) → Queue_Capacity (`queue_full`) → store `queued` record with `submittedMs = ctx.stationTime` and `requestId = ctx.crypto.randomId(128)`
    - Rejected submissions store a `rejected` record only when the Listener_Token was present; return `{ state', response }` with code and `REJECT_REASON_TEXT`
    - Keys come from `ctx.crypto.keyedHash`; the raw token and address never enter state
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 2.1, 2.2, 3.8, 4.1, 4.2, 4.3, 4.4, 10.4_
  - [ ] 9.2 Implement `advance(state, baseSchedule, stationTime, ctx)` in `src/lib/requests/advance.ts`
    - Run `selectRequests`, append new assignments, write selector rejections into `rejectReason`
    - Drop records and assignments older than `RECORD_TTL_MS` past the later of submission and Aired_Time; prune rate counters
    - Pure; returns `{ state', newAssignments, rejections }`
    - _Requirements: 6.1, 9.7_
  - [ ] 9.3 Implement `airLogView(state, stationTime)` in `src/lib/requests/air-log.ts`
    - Assignments whose slot ends at or after `stationTime - AIR_LOG_RETENTION_MS` (slot end = `airedMs + readDurationMs` + track duration from the assignment's track), only `AirAssignment` fields, plus `utcMs`
    - _Requirements: 7.1, 7.2_
  - [ ] 9.4 Write property test `src/lib/requests/submit.p23-malformed.property.test.ts`
    - **Property 23: Malformed submission rejected**
    - **Validates: Requirements 1.4**
  - [ ] 9.5 Write property test `src/lib/requests/air-log.p18-privacy.property.test.ts`
    - **Property 18: Air_Log response privacy**
    - Check that no Listener_Key, Network_Key, token or rejected Request_Id appears anywhere in the serialized response
    - **Validates: Requirements 7.2, 10.4**
  - [ ] 9.6 Write property test `src/lib/requests/advance.p06-queue-capacity.property.test.ts`
    - **Property 6: Queue-capacity bound**
    - Interleave `submitRequest` and `advance` over increasing Station_Times; count Active_Requests with `isActive`
    - **Validates: Requirements 4.3, 4.6**
  - [ ] 9.7 Write example tests in `src/lib/requests/submit.test.ts` and `src/lib/requests/advance.test.ts`
    - Submission time equals the injected Station_Time; missing dedication stored as `""`; second submission while one is active gives `rate_limited`; moderation reject still counts toward the Rate_Limit; no rejected record without a token
    - 24-hour cleanup just before and at the boundary; selector rejection stored on the record
    - _Requirements: 1.2, 1.5, 1.6, 4.2, 4.4, 9.7_

- [ ] 10. Checkpoint: selection, overlay and pipeline
  - Run `npm run check`. Ensure all tests pass, ask the user if questions arise.

- [ ] 11. Request_API route handlers
  - [ ] 11.1 Implement the server context in `app/api/requests/_lib/`
    - `crypto-port.ts`: real `CryptoPort` with HMAC-SHA-256 keyed by the salt and `randomBytes` encoded as base64url
    - `context.ts`: `createRequestHandlers(deps)` with injectable `env`, `now`, `log`, store and content (personas, Block_Config, playlist, License_Manifest, segment manifest, Moderation_Rules loaded from committed JSON); a module-level default instance built once with `createRequestStore`
    - Missing `REQUESTS_HASH_SALT`: random salt at process start plus a warning that rate limits reset on restart
    - `withState` helper: load, `advance`, apply the operation, CAS `save`; on conflict reload and retry up to `STORE_WRITE_RETRIES`, then a 503 retry-later response with no new record
    - Logs only Request_Ids, statuses and Reject_Reason codes
    - _Requirements: 9.1, 9.5, 9.6, 10.1, 10.3, 10.4, 10.5, 10.6_
  - [ ] 11.2 Implement `app/api/requests/route.ts` (`POST` submit)
    - Read the body as text capped at `MAX_BODY_BYTES`, take the network address from request headers, call the submit handler, return `{ requestId?, status, reason?, reasonText? }`
    - `export const dynamic = "force-dynamic"`, `Cache-Control: no-store`, as in `app/api/time/route.ts`
    - _Requirements: 1.1, 1.4, 1.5_
  - [ ] 11.3 Implement `app/api/requests/[id]/route.ts` (`GET` status)
    - Listener_Token from a request header; compare keyed hashes; unknown id and wrong token return the same 404 body
    - Response: status, reason code and text when rejected, track title and artist, Aired_Time when scheduled or aired
    - _Requirements: 5.6, 5.7_
  - [ ] 11.4 Implement `app/api/requests/air-log/route.ts` (`GET` Air_Log)
    - Run the Advancer and return `airLogView`; `no-store`, `force-dynamic`
    - Also expose `requestableTracks` for the request slip via `app/api/requests/catalog/route.ts` (`GET`)
    - _Requirements: 2.4, 7.1, 7.2_
  - [ ] 11.5 Write property test `app/api/requests/_lib/crypto-port.p22-id.property.test.ts`
    - **Property 22: Request_Id uniqueness and shape**
    - Batches of ids from the real port: all distinct, match `^[A-Za-z0-9_-]+$`, decoded length at least 12 bytes
    - **Validates: Requirements 1.3**
  - [ ] 11.6 Write example tests in `app/api/requests/route.test.ts`
    - One submission per Reject_Reason through the handlers with an injected clock and Memory_Store, asserting code and text; `expired` by advancing the clock past `REQUEST_TTL_MS`, `read_failed` with a stub persona whose templates exceed the bound
    - _Requirements: 11.3, 1.1, 1.5_
  - [ ] 11.7 Write example tests in `app/api/requests/[id]/route.test.ts` and `app/api/requests/air-log/route.test.ts`
    - Status returns each of `queued`, `scheduled`, `aired`, `rejected`; unknown id and wrong token give byte-identical 404s
    - Air_Log window filter at the retention boundary, `utcMs` present, no keys in the body
    - _Requirements: 5.6, 5.7, 7.1, 7.2_
  - [ ] 11.8 Write example tests in `app/api/requests/_lib/context.test.ts`
    - CAS conflict reload-and-retry succeeds; three refusals give retry-later and no record; missing-salt warning; captured logs contain no display name, dedication, token or address
    - _Requirements: 9.5, 9.6, 10.3, 10.4, 10.5_

- [ ] 12. Guards
  - [ ] 12.1 Add request guards to `scripts/hooks/guards.mjs`
    - `src/lib/requests/**` imports no React, Next.js, browser global, `node:crypto`, `fs` or `src/lib/providers` module
    - `app/api/requests/**` imports nothing from `src/lib/providers`
    - `REQUESTS_HASH_SALT` and `REQUEST_STORE` are listed in `.env.example`, and no `NEXT_PUBLIC_` name appears in `src/lib/requests/**` or `app/api/requests/**`
    - Register them in `npm run guards`
    - _Requirements: 10.1, 10.2, 10.6, 10.7_
  - [ ] 12.2 Write guard tests in `scripts/hooks/guards.test.ts`
    - One passing and one failing fixture per new guard
    - _Requirements: 10.2, 10.6, 10.7_

- [ ] 13. Final checkpoint
  - Run `npm run check`. Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional example tests. All 23 property tests are required by tech steering and are not marked optional. Example tests that are the only check for a requirement (1.2, 1.5, 1.6, 4.2, 5.6, 5.7, 7.1, 7.3, 7.8, 8.1, 8.3, 9.2, 9.3, 9.5 to 9.8, 10.3 to 10.5, 11.3) are also required.
- Every property test uses fast-check with `{ numRuns: NUM_RUNS }` (100) and starts with the tag comment `// Feature: listener-requests, Property {n}: {property title}`.
- The design groups several properties per test file. This plan splits them one per file (`*.pNN-<name>.property.test.ts`, as in ai-dj-tts) so property tasks can run in parallel without editing the same file.
- Requirement 7.10 (client polls the Air_Log at most every 30 s) and Requirement 8.2 (request-read text as now-playing) are UI behaviour owned by the retro-UI spec; this plan exposes the endpoints, `speechText` on the overlay item and the resolver path they need.
- Requirement 9.11 (hosted free-tier store) stays deferred: `createRequestStore` returns the Memory_Store for every value until the deploy host is chosen.
- `app/api/requests/_lib/` is a private App Router folder, so `createRequestHandlers` can be imported by tests without becoming a route.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3", "1.4"] },
    { "id": 1, "tasks": ["1.5", "1.6"] },
    { "id": 2, "tasks": ["1.7", "2.1", "3.1", "3.3", "4.1", "5.1", "5.4"] },
    { "id": 3, "tasks": ["2.2", "3.2", "3.4", "4.2", "4.3", "4.4", "4.5", "5.2", "5.3", "5.5", "5.6"] },
    { "id": 4, "tasks": ["2.3", "2.4", "2.5"] },
    { "id": 5, "tasks": ["6"] },
    { "id": 6, "tasks": ["7.1", "8.1", "9.1", "9.3"] },
    { "id": 7, "tasks": ["7.2", "7.3", "7.4", "7.5", "7.6", "8.2", "8.3", "8.4", "8.5", "8.6", "8.7", "9.2", "9.4", "9.5"] },
    { "id": 8, "tasks": ["9.6", "9.7"] },
    { "id": 9, "tasks": ["10"] },
    { "id": 10, "tasks": ["11.1", "12.1"] },
    { "id": 11, "tasks": ["11.2", "11.3", "11.4", "11.5", "12.2"] },
    { "id": 12, "tasks": ["11.6", "11.7", "11.8"] },
    { "id": 13, "tasks": ["13"] }
  ]
}
```
