# Requirements Document

## Introduction

This spec covers the Godwoken Air request line: a listener submits a text request for a track from the legal catalog, with a display name and an optional short dedication. The Station either airs the request (the host reads it in a request-read segment and the requested track plays right after) or rejects it with a reason from a fixed vocabulary that the listener can see. Every request reaches a terminal state, `aired` or `rejected`, within a documented time-to-live.

It builds on the implemented `broadcast-engine` and `ai-dj-tts` specs and does not redefine them:

- The Request_Read_Composer already exists as `composeRequestRead` in `src/lib/dj/request-read.ts`. It takes a `RequestRecord` (`requestId`, `displayName`, `dedication`, `trackFile`) from `src/lib/dj/types.ts` and returns a `RequestRead` or one of the errors `track-not-in-catalog`, `too-long`, `copy-rejected`, `no-persona`. This spec produces the `RequestRecord` input and consumes the result. It does not change the composer.
- Catalog lookups reuse `LicenseIndex` from `src/lib/licenses/types.ts` (`isApproved(file, "music")`, `title`, `artist`) and `catalogTracks(blockId, playlist, licenses)` from `src/lib/dj/catalog.ts`.
- Schedules, Schedule_Items, Program_Blocks, the Playback_Resolver and the Dead_Air_Bound (`DEAD_AIR_BOUND_MS = 2000`) come from `src/lib/scheduler`. Request reads are text-only DJ items that the Playback_Resolver reports as `speech-fallback` and the Speech_Fallback_Player speaks (ai-dj-tts Requirements 10 and 11.8).

The Station has no streaming server. Every client builds the same Schedule from committed content and then applies the shared Air_Log fetched from the server, so every listener hears the same request read at the same Station_Time. Request handling runs only when a server route handler receives a call. Request status is a pure function of the stored record, the Air_Log and Station_Time, so expiry holds even when no call arrives.

Moderation is rule-based and runs at request time. No LLM or TTS call is made while serving a listener request, as tech steering requires. Storage is a Request_Store interface with an in-memory implementation for local development and tests. A free-tier host adapter (for example Cloudflare KV or D1) is added behind the same interface when the deploy host is chosen, and no host-specific code is written before then.

Out of scope: browser-microphone call-ins, listener accounts, listener chat, LLM-based moderation, and the visual design of the request slip (owned by the retro UI spec).

## Glossary

- **Station**: The single Godwoken Air radio station.
- **Station_Time**: The UTC instant agreed by the Station, in milliseconds since the Unix epoch, as defined in the broadcast-engine spec. On the server, Station_Time is the server clock.
- **Listener**: A person using the web app. Listeners are anonymous.
- **Listener_Token**: A random opaque identifier of at least 128 bits that the client creates once, keeps in browser storage, and sends with every request call.
- **Listener_Key**: A keyed hash of the Listener_Token computed on the server with the server-only secret `REQUESTS_HASH_SALT`. Only the Listener_Key is stored.
- **Network_Key**: A keyed hash of the caller's network address computed on the server with `REQUESTS_HASH_SALT`. Only the Network_Key is stored, and the raw address is never stored or logged.
- **Request_Submission**: The JSON body a client sends to submit a request: `trackFile`, `displayName`, optional `dedication`, and the Listener_Token.
- **Request_Record**: The stored request: request id, Listener_Key, Network_Key, track file, moderated display name, moderated dedication (possibly empty), submission time, and, when rejected at submission, the Reject_Reason. The `RequestRecord` passed to the Request_Read_Composer is the subset `requestId`, `displayName`, `dedication`, `trackFile`.
- **Request_Id**: A unique, unguessable identifier of a Request_Record with at least 96 bits of randomness, encoded in URL-safe characters.
- **Request_Status**: One of `queued`, `scheduled`, `aired`, `rejected`.
- **Active_Request**: A Request_Record whose Request_Status is `queued` or `scheduled`.
- **Reject_Reason**: One code from the Reject_Reason_Vocabulary.
- **Reject_Reason_Vocabulary**: The fixed set of codes `malformed_request`, `name_missing`, `name_too_long`, `name_disallowed`, `message_too_long`, `message_disallowed`, `not_in_catalog`, `rate_limited`, `queue_full`, `expired`, `read_failed`, each with one fixed English Listener-facing text, defined in one module in `src/lib/requests`.
- **Catalog_Track**: As defined in the ai-dj-tts spec: a License_Manifest row with `kind: music`, `license: "CC0-1.0"` and `allowed: true`, whose file is in the playlist of at least one Program_Block.
- **License_Manifest**: The file `content/licenses.json`, read through `LicenseIndex`.
- **Moderation_Rules**: The committed file `content/requests/moderation.json` with the blocked-term list for listener text, combined with the Banned_Terms list from `content/personas/banned-terms.json`.
- **Moderator**: The pure function in `src/lib/requests` that normalizes and checks a display name and a dedication against the length limits and Moderation_Rules.
- **Display_Name_Max**: The constant 32, the maximum number of characters in a moderated display name.
- **Dedication_Max**: The constant 200, the maximum number of characters in a moderated dedication.
- **Request_TTL**: The constant `REQUEST_TTL_MS`, default 1800000 ms (30 minutes), measured from submission time.
- **Air_Lead_Time**: The constant `AIR_LEAD_MS`, default 90000 ms, the minimum time between assigning a request to an Air_Slot and the start of that Air_Slot.
- **Rate_Limit**: At most `RATE_LIMIT_COUNT` (default 3) Request_Submissions accepted per Listener_Key, and at most `NETWORK_RATE_LIMIT_COUNT` (default 10) per Network_Key, in any rolling `RATE_LIMIT_WINDOW_MS` (default 3600000 ms) window.
- **Queue_Capacity**: The constant `QUEUE_CAPACITY`, default 20, the maximum number of Active_Requests Station-wide.
- **Air_Slot**: A music Schedule_Item in the base Schedule that the Request_Selector replaces with a request read followed by the requested track.
- **Air_Assignment**: One Air_Log entry: Request_Id, Air_Slot start time, Program_Block id, persona id, request-read text, request-read duration, requested track file, and assignment time.
- **Air_Log**: The ordered list of Air_Assignments, stored in the Request_Store and published to clients. The Air_Log is the Station's operating log for requests.
- **Aired_Time**: The Air_Slot start time of an Air_Assignment, which is the start time of its request-read item.
- **Request_Selector**: The pure function in `src/lib/requests` that, given the Active_Requests, the Air_Log, the base Schedule and Station_Time, returns the new Air_Assignments and the requests to reject.
- **Request_Advancer**: The server step that loads state from the Request_Store, runs the Request_Selector, and writes the result back. The Request_Advancer runs at the start of every Request_API call.
- **Status_Function**: The pure function in `src/lib/requests` that returns the Request_Status and Reject_Reason of a Request_Record from the record, the Air_Log and a Station_Time.
- **Air_Log_Overlay**: The pure function in `src/lib/requests` that applies an Air_Log to a base Schedule and returns the on-air Schedule.
- **Request_Store**: The storage interface in `src/lib/requests` for Request_Records, the Air_Log and rate-limit counters, with a version number for conditional writes.
- **Memory_Store**: The Request_Store implementation that keeps data in process memory.
- **Store_Factory**: The single function that reads the `REQUEST_STORE` environment variable and returns one Request_Store.
- **Request_API**: The Next.js route handlers under `app/api/requests/` for submitting a request, reading a request's status, and reading the Air_Log.
- **Request_Codec**: The pure parse and serialize functions in `src/lib/requests` for Request_Records and the Air_Log in JSON.
- **Request_Read_Composer**: The existing `composeRequestRead` function in `src/lib/dj/request-read.ts`.
- **Playback_Resolver**: The pure function in `src/lib/scheduler` that returns what is on air, as defined in the broadcast-engine spec.
- **Dead_Air_Bound**: The constant `DEAD_AIR_BOUND_MS` (2000 ms) from the broadcast-engine spec.
- **Inherited terms**: Schedule, Schedule_Item, Program_Block, Playable_Item, DJ_Segment_Slot and Fallback_Item have the meanings defined in the broadcast-engine spec. Speech_Fallback_Player, LlmProvider and TtsProvider have the meanings defined in the ai-dj-tts spec.

## Requirements

### Requirement 1: Request submission

**User Story:** As a listener, I want to send a request for a song with my name and a short dedication, so that the host might read it on air.

#### Acceptance Criteria

1. WHEN the Request_API receives a Request_Submission that passes validation, moderation, the catalog check, the Rate_Limit and the Queue_Capacity check, THE Request_API SHALL store a Request_Record with a new Request_Id and return the Request_Id with Request_Status `queued`.
2. THE Request_API SHALL set the submission time of every Request_Record to the server Station_Time at the moment the Request_API receives the Request_Submission.
3. THE Request_API SHALL generate every Request_Id from a cryptographically secure random source, so that no two Request_Records share a Request_Id.
4. IF the Request_Submission body is not valid JSON, exceeds 2048 bytes, lacks `trackFile`, `displayName` or the Listener_Token, or has a field of the wrong type, THEN THE Request_API SHALL reject the Request_Submission with the Reject_Reason `malformed_request`.
5. WHEN the Request_API rejects a Request_Submission at submission, THE Request_API SHALL return the Reject_Reason code and the Reject_Reason text, and SHALL store a Request_Record with Request_Status `rejected` only when the Listener_Token was present.
6. THE Request_API SHALL accept the dedication as optional, and SHALL treat a missing dedication as an empty dedication.

### Requirement 2: Catalog check

**User Story:** As the station operator, I want only legal catalog tracks to be requestable, so that a request can never put unlicensed music on air.

#### Acceptance Criteria

1. WHEN a Request_Submission names a `trackFile` that is a Catalog_Track, THE Request_API SHALL accept the track for the request.
2. IF a Request_Submission names a `trackFile` that is not a Catalog_Track, THEN THE Request_API SHALL reject the Request_Submission with the Reject_Reason `not_in_catalog`.
3. THE Request_API SHALL determine Catalog_Tracks only from the License_Manifest and the playlist, treating any file that is absent from the License_Manifest or has `allowed: false` as not a Catalog_Track.
4. THE Station SHALL provide a pure function in `src/lib/requests` that lists the requestable Catalog_Tracks with file, title and artist taken from the License_Manifest, for the request slip to display.
5. FOR ALL Request_Records and all Station_Times, THE Status_Function SHALL return `aired` only for Request_Records whose track file is a Catalog_Track.

### Requirement 3: Moderation of listener text

**User Story:** As the station operator, I want listener names and dedications checked before anyone can hear them, so that the host never reads abuse, ads or links on air.

#### Acceptance Criteria

1. THE Moderator SHALL normalize a display name and a dedication by applying Unicode NFKC normalization, removing control characters, collapsing runs of whitespace to one space, and trimming leading and trailing whitespace.
2. IF the normalized display name is empty, THEN THE Moderator SHALL return the Reject_Reason `name_missing`.
3. IF the normalized display name has more than Display_Name_Max characters, THEN THE Moderator SHALL return the Reject_Reason `name_too_long`.
4. IF the normalized dedication has more than Dedication_Max characters, THEN THE Moderator SHALL return the Reject_Reason `message_too_long`.
5. IF the normalized display name matches an entry of the Moderation_Rules, contains a URL, an email address, a phone number of 7 or more digits, or markup, THEN THE Moderator SHALL return the Reject_Reason `name_disallowed`.
6. IF the normalized dedication matches an entry of the Moderation_Rules, contains a URL, an email address, a phone number of 7 or more digits, or markup, THEN THE Moderator SHALL return the Reject_Reason `message_disallowed`.
7. THE Moderator SHALL match Moderation_Rules entries case-insensitively on whole words after normalization.
8. WHEN the Moderator accepts a display name and a dedication, THE Moderator SHALL return the normalized strings, and THE Request_API SHALL store only the normalized strings.
9. FOR ALL strings, THE Moderator SHALL return the same normalized string when applied to its own normalized output (idempotence property).
10. FOR ALL display names and dedications accepted by the Moderator, THE Request_Read_Composer input built from them SHALL contain no Moderation_Rules entry, no URL, no email address and no markup.
11. THE Moderator SHALL complete without any LlmProvider call or network call.

### Requirement 4: Rate limiting and queue capacity

**User Story:** As the station operator, I want each listener limited to a few requests, so that one person cannot flood the request line.

#### Acceptance Criteria

1. IF accepting a Request_Submission would exceed the Rate_Limit for its Listener_Key or its Network_Key, THEN THE Request_API SHALL reject the Request_Submission with the Reject_Reason `rate_limited`.
2. IF the Listener_Key of a Request_Submission already has an Active_Request, THEN THE Request_API SHALL reject the Request_Submission with the Reject_Reason `rate_limited`.
3. IF the Station already holds Queue_Capacity Active_Requests, THEN THE Request_API SHALL reject the Request_Submission with the Reject_Reason `queue_full`.
4. THE Request_API SHALL count toward the Rate_Limit every Request_Submission that reached the rate-limit check, including Request_Submissions later rejected by moderation or the catalog check.
5. FOR ALL sequences of Request_Submissions, THE Request_API SHALL accept no more than `RATE_LIMIT_COUNT` Request_Submissions per Listener_Key in any rolling `RATE_LIMIT_WINDOW_MS` window.
6. FOR ALL sequences of Request_Submissions and Station_Times, THE Station SHALL hold no more than Queue_Capacity Active_Requests.

### Requirement 5: Request status and lifecycle

**User Story:** As a listener, I want to see what happened to my request, so that I know whether it aired or why it did not.

#### Acceptance Criteria

1. THE Status_Function SHALL return `rejected` with the stored Reject_Reason for a Request_Record rejected at submission or by the Request_Selector.
2. WHILE a Request_Record has an Air_Assignment and Station_Time is before its Aired_Time, THE Status_Function SHALL return `scheduled` with the Aired_Time.
3. WHILE a Request_Record has an Air_Assignment and Station_Time is at or after its Aired_Time, THE Status_Function SHALL return `aired` with the Aired_Time.
4. WHILE a Request_Record has no Air_Assignment and no Reject_Reason and Station_Time is before submission time plus Request_TTL, THE Status_Function SHALL return `queued`.
5. WHILE a Request_Record has no Air_Assignment and no Reject_Reason and Station_Time is at or after submission time plus Request_TTL, THE Status_Function SHALL return `rejected` with the Reject_Reason `expired`.
6. WHEN the Request_API receives a status call with a Request_Id and the Listener_Token that submitted that request, THE Request_API SHALL return the Request_Status, the Reject_Reason code and text when rejected, the requested track title and artist, and the Aired_Time when scheduled or aired.
7. IF a status call names an unknown Request_Id or a Listener_Token that did not submit that request, THEN THE Request_API SHALL return a not-found response that does not reveal whether the Request_Id exists.
8. FOR ALL Request_Records and all Station_Times at or after submission time plus Request_TTL, THE Status_Function SHALL return `aired` or `rejected` (terminal-state property).
9. FOR ALL Request_Records and all Station_Times, WHEN the Status_Function returns `rejected`, THE Status_Function SHALL return a non-empty Reject_Reason from the Reject_Reason_Vocabulary.
10. FOR ALL Request_Records, Air_Logs and Station_Times t1 earlier than t2, THE Status_Function SHALL return statuses that follow only the transitions `queued` to `scheduled`, `scheduled` to `aired`, and `queued` to `rejected` (monotonic-status property).
11. THE Station SHALL define each Reject_Reason text in plain English that names the cause without blaming the Listener, in the Station voice.

### Requirement 6: Selecting requests to air

**User Story:** As a listener, I want accepted requests played in a fair order, so that the request line feels like a real station.

#### Acceptance Criteria

1. WHEN the Request_Advancer runs, THE Request_Selector SHALL consider `queued` Request_Records in order of submission time, breaking ties by Request_Id.
2. THE Request_Selector SHALL assign a Request_Record only to an Air_Slot that is a music Schedule_Item in the base Schedule, starts at least Air_Lead_Time after the current Station_Time, starts no later than the request's submission time plus Request_TTL, and lies in a Program_Block whose playlist contains the requested track.
3. THE Request_Selector SHALL leave at least the block's `minTrackGapForDj` music items between two Air_Slots and between an Air_Slot and a scheduled DJ_Segment_Slot.
4. THE Request_Selector SHALL select no Air_Slot that is part of the late-night `hand-off` sequence defined in broadcast-engine Requirement 7.8.
5. THE Request_Selector SHALL assign at most one Request_Record to each Air_Slot and at most one Air_Slot to each Request_Record.
6. WHEN the Request_Selector assigns a Request_Record, THE Request_Selector SHALL call the Request_Read_Composer with the Request_Record and the Air_Slot start time and store the returned text, duration, persona id and Program_Block id in the Air_Assignment.
7. IF the Request_Read_Composer returns `too-long`, `copy-rejected` or `no-persona`, THEN THE Request_Selector SHALL reject the Request_Record with the Reject_Reason `read_failed` and leave the Air_Slot free for the next request.
8. IF the Request_Read_Composer returns `track-not-in-catalog`, THEN THE Request_Selector SHALL reject the Request_Record with the Reject_Reason `not_in_catalog`.
9. WHEN the same Active_Requests, Air_Log, base Schedule and Station_Time are given, THE Request_Selector SHALL return identical Air_Assignments and rejections.
10. THE Request_Selector SHALL keep every existing Air_Assignment unchanged.

### Requirement 7: Air log and on-air schedule

**User Story:** As a listener, I want to hear the same request read at the same moment as everyone else, so that the station stays one shared program.

#### Acceptance Criteria

1. WHEN the Request_API receives an Air_Log call, THE Request_API SHALL return every Air_Assignment whose Air_Slot ends no earlier than the current Station_Time minus 3600000 ms, and the server Station_Time of the response.
2. THE Air_Log response SHALL contain only Air_Assignment fields and no Listener_Token, Listener_Key, Network_Key, or rejected Request_Record.
3. WHEN the Air_Log_Overlay applies an Air_Assignment, THE Air_Log_Overlay SHALL produce a `dj` Schedule_Item with no `assetFile`, `segmentId` equal to `request-<Request_Id>`, the stored request-read text as `speechText`, and the stored duration, starting at the Aired_Time, followed immediately by a `music` Schedule_Item for the requested track with title and artist copied from the License_Manifest.
4. WHEN the same base Schedule and Air_Log are given, THE Air_Log_Overlay SHALL return an identical on-air Schedule.
5. FOR ALL base Schedules and Air_Logs, THE Air_Log_Overlay SHALL leave unchanged every Schedule_Item that ends at or before the earliest Aired_Time in the Air_Log.
6. FOR ALL base Schedules and Air_Logs, THE Air_Log_Overlay SHALL return a Schedule whose items are contiguous, whose gaps between Playable_Items do not exceed the Dead_Air_Bound, and that keeps the late-night window rules of the broadcast-engine spec.
7. FOR ALL base Schedules and Air_Logs, THE Air_Log_Overlay SHALL return a Schedule whose request-read items each carry the persona id of the Program_Block that contains their start time.
8. IF an Air_Assignment names a track that is not a Catalog_Track for the client's License_Manifest, or an Aired_Time that is not the start of a music Schedule_Item in the base Schedule, THEN THE Air_Log_Overlay SHALL skip that Air_Assignment and leave the base Schedule items for that slot in place.
9. FOR ALL on-air Schedules, THE Air_Log_Overlay SHALL emit a request-read item only for a Request_Id that has an Air_Assignment in the given Air_Log (no-air-without-assignment property).
10. WHILE the Station is playing in a browser, THE Station SHALL fetch the Air_Log at an interval of at most 30000 ms, so that every Air_Assignment reaches the client before its Aired_Time.

### Requirement 8: Request read on air

**User Story:** As a listener, I want the host to read my request in character right before my song, so that the request line has consequences.

#### Acceptance Criteria

1. WHEN the Playback_Resolver reaches a request-read item, THE Station SHALL speak the stored request-read text through the Speech_Fallback_Player defined in ai-dj-tts Requirement 10.
2. WHILE a request-read item is on air, THE Station SHALL show the stored request-read text as the now-playing text.
3. IF the browser cannot speak the request-read text, THEN THE Station SHALL substitute a Fallback_Item as defined in broadcast-engine Requirement 6, keep the request-read text visible as now-playing text, and keep the requested track at its scheduled time.
4. FOR ALL Air_Assignments, THE Station SHALL air request-read text that contains the moderated display name and the requested track title, as guaranteed by the Request_Read_Composer.

### Requirement 9: Request storage

**User Story:** As a developer, I want request data behind one storage interface with a local implementation, so that the feature runs and tests without any hosted service.

#### Acceptance Criteria

1. THE Request_API, Request_Advancer and Request_Selector SHALL depend only on the Request_Store interface, with the Store_Factory as the single place that constructs a concrete Request_Store.
2. THE Store_Factory SHALL return the Memory_Store when `REQUEST_STORE` is unset or `memory`.
3. IF `REQUEST_STORE` has an unrecognized value or the selected Request_Store's required environment variables are missing, THEN THE Store_Factory SHALL return the Memory_Store and log a warning that names the cause without printing any secret value.
4. THE Request_Store SHALL accept a write only when the caller's version number equals the stored version number, and SHALL increase the version number on each accepted write.
5. IF a Request_Store write is refused for a version conflict, THEN THE Request_Advancer SHALL reload the state and retry the write up to 3 times.
6. IF a Request_Store write is still refused after 3 retries, THEN THE Request_API SHALL return a retry-later response without creating a Request_Record.
7. THE Request_Store SHALL delete each Request_Record and each Air_Assignment 24 hours after its submission time or Aired_Time, whichever is later.
8. THE Request_Codec SHALL parse stored Request_Record and Air_Log JSON into typed values and return a descriptive error naming the field for invalid input.
9. THE Request_Codec SHALL serialize Request_Record and Air_Log values into JSON.
10. FOR ALL valid Request_Record and Air_Log values, parsing the serialized JSON SHALL produce an equivalent value (round-trip property).
11. WHERE a free-tier hosted store is added at deploy time, THE Station SHALL implement that store behind the Request_Store interface and select that store through `REQUEST_STORE`.

### Requirement 10: Privacy, secrets and budget

**User Story:** As the project owner, I want the request line to run free with no keys or personal data exposed, so that it is safe to publish.

#### Acceptance Criteria

1. THE Request_API SHALL read `REQUESTS_HASH_SALT` and `REQUEST_STORE` only from server-side environment variables, and `.env.example` SHALL list both with an empty or `memory` value.
2. THE Station SHALL use no environment variable with the `NEXT_PUBLIC_` prefix for any request-line secret.
3. IF `REQUESTS_HASH_SALT` is unset, THEN THE Request_API SHALL use a random salt generated at process start and log a warning that rate limits reset on restart.
4. THE Request_API SHALL store and log no raw Listener_Token and no raw network address.
5. THE Request_API SHALL log Request_Ids, statuses and Reject_Reason codes, and SHALL log no display name and no dedication text.
6. THE Request_API SHALL make no LlmProvider call, no TtsProvider call, and no call to a paid service while serving a request call.
7. THE modules in `src/lib/requests` SHALL import no React, Next.js, or browser-global modules.

### Requirement 11: Testing

**User Story:** As a developer, I want the request rules checked by property-based tests, so that the lifecycle guarantees hold for inputs I did not think of.

#### Acceptance Criteria

1. THE Station SHALL have fast-check property-based tests for the terminal-state property, Reject_Reason presence and vocabulary, aired requests naming only Catalog_Tracks, no-air-without-assignment, the catalog check, monotonic status, Rate_Limit and Queue_Capacity bounds, Moderator idempotence and output safety, Request_Selector determinism and slot rules, Air_Log_Overlay invariants, and the Request_Codec round-trip.
2. THE Station SHALL run all tests for this feature with the Memory_Store, a controllable Station_Time, and no network access.
3. THE Station SHALL have example tests that submit one request of each Reject_Reason through the Request_API handlers and check the returned code and text.
