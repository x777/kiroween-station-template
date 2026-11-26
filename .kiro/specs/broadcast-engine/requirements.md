# Requirements Document

## Introduction

The broadcast engine is the core of Godwoken Air, a 24/7 web radio station built for Kiroween 2026 (category Resurrection). Every listener hears the same program at the same moment. There is no streaming server: the "broadcast" is a deterministic daily schedule plus a shared UTC station clock, and each client computes what is on air and seeks to the matching offset.

This spec covers the station clock, the deterministic scheduler, the license closed world for scheduled media, the dead-air bound, fallback substitution for missing or unlicensed audio, the late-night block, and the scheduling of pre-generated DJ segment slots. All of this logic is pure TypeScript under `src/lib/clock` and `src/lib/scheduler`, testable in Node with Vitest and fast-check.

Out of scope for this spec: the listener request lifecycle, DJ copy and TTS generation, and the retro radio UI visuals. Those have their own specs. MVP scope is one station on free-tier hosting (static Next.js plus an optional route handler or edge function for time), with no paid services.

## Glossary

- **Station**: The single Godwoken Air radio station.
- **Station_Clock**: The module in `src/lib/clock` that computes Station_Time from a server time sample and a local monotonic reference.
- **Station_Time**: The current UTC instant as agreed by the Station, derived from server time with offset correction. Expressed as milliseconds since the Unix epoch.
- **Device_Clock**: The clock of the listener's device (`Date.now()`). Used only to measure elapsed time between server samples, never as the source of truth for Station_Time.
- **Time_Source**: The server-side source of UTC time: either the HTTP `Date` header of a same-origin response or a small time route handler that returns the server's current UTC milliseconds.
- **Clock_Offset**: The estimated difference between server UTC time and the Device_Clock, corrected for half the measured round-trip time.
- **Scheduler**: The module in `src/lib/scheduler` that builds a Schedule from Schedule_Inputs and answers what is on air at a given Station_Time.
- **Schedule_Inputs**: The tuple (Schedule_Date, Seed, Playlist, License_Manifest, Segment_Manifest, Block_Config) from which a Schedule is built.
- **Schedule_Date**: A UTC calendar date (`YYYY-MM-DD`) covering the interval from 00:00:00.000 UTC on that date to 00:00:00.000 UTC on the next date.
- **Seed**: A string or integer that, together with the Schedule_Date, fixes all pseudo-random choices in schedule generation.
- **Playlist**: The list of candidate music tracks and their rotation rules, stored under `content/schedule/`, each referencing a file path.
- **License_Manifest**: The file `content/licenses.json`, with one row per media file under `public/audio/` (fields `file`, `kind`, `title`, `artist`, `license`, `sourceUrl`, `dateAdded`, `allowed`, and `generator` when `license` is `generated`).
- **Approved_Asset**: A media file whose License_Manifest row has `allowed: true` and, for `kind: music`, `license: "CC0-1.0"`; for `kind` `dj`, `ident` or `sfx`, `license` of `"CC0-1.0"` or `"generated"`.
- **Segment_Manifest**: The manifest under `content/dj-segments/` listing pre-generated DJ segments with segment id, persona id, segment kind, audio file path, stored text, and measured duration in milliseconds.
- **DJ_Segment_Slot**: A Schedule_Item that plays one pre-generated DJ segment from the Segment_Manifest.
- **Schedule**: An ordered list of Schedule_Items for one Schedule_Date, each with a start time, a duration, and an end time in Station_Time.
- **Schedule_Item**: One entry in a Schedule, with fields: item id, item type (`music`, `dj`, `ident`, `bed`, `silence`), asset file path (absent for `silence`), start time, duration in milliseconds, Program_Block id, and persona id (for `dj` items).
- **Playable_Item**: A Schedule_Item that is either a `silence` item or references an Approved_Asset that the Playback_Resolver has not marked unavailable.
- **Gap**: The time between the end of one Playable_Item and the start of the next Playable_Item, counting any `silence` items between them as part of the Gap.
- **Dead_Air_Bound**: The single documented constant `N`, in milliseconds, that bounds every Gap. Default value 2000 ms.
- **Program_Block**: A named time window of the Schedule with its own persona, playlist rules, and beds. MVP blocks: `evening` (daytime rotation) and `late-night`.
- **Block_Config**: The configuration under `content/schedule/` that defines each Program_Block's time window in UTC, persona id, playlist rules, and fallback beds.
- **Late_Night_Window**: The UTC time window configured in Block_Config for the `late-night` Program_Block. The window may cross midnight UTC.
- **Late_Night_Overrun_Bound**: The single documented constant, in milliseconds, that bounds how long a late-night Schedule_Item that started inside the Late_Night_Window may continue after the window ends. Default value 600000 ms (10 minutes).
- **Now_Playing**: The pair (Schedule_Item, offset in milliseconds into that item) that the Scheduler returns for a given Station_Time.
- **Fallback_Item**: A legal substitute for an unplayable Schedule_Item, chosen in order: the next Approved_Asset music track allowed in the current Program_Block, a station ident, a short DJ bed, or a `silence` item no longer than the Dead_Air_Bound.
- **Playback_Resolver**: The pure function in `src/lib/scheduler` that, given a Schedule, a Station_Time, and a set of asset paths reported unavailable by the client, returns the Now_Playing pair with any required Fallback_Item substitution.

## Requirements

### Requirement 1: Station time from the server

**User Story:** As a listener, I want my radio to use the station's time rather than my device clock, so that I hear the same program as every other listener even if my device clock is wrong.

#### Acceptance Criteria

1. WHEN the client starts, THE Station_Clock SHALL request one server time sample from the Time_Source and record the Device_Clock time before and after the request.
2. WHEN a server time sample is received, THE Station_Clock SHALL set the Clock_Offset to the server time plus half the measured round-trip time minus the Device_Clock time at receipt.
3. THE Station_Clock SHALL compute Station_Time as the Device_Clock time plus the Clock_Offset.
4. IF the Device_Clock differs from server UTC time by any amount, THEN THE Station_Clock SHALL return a Station_Time within the measured round-trip time plus 1000 ms of server UTC time.
5. IF the Time_Source request fails or times out after 5000 ms, THEN THE Station_Clock SHALL retry up to 3 times with a delay of 2000 ms between attempts.
6. IF all Time_Source attempts fail, THEN THE Station_Clock SHALL use the Device_Clock with a Clock_Offset of 0 and set a `degraded` flag that the UI can read.
7. WHEN a new server time sample is received, THE Station_Clock SHALL replace the Clock_Offset with the value from the sample that has the smallest round-trip time among the samples taken in the current session.
8. THE Time_Source SHALL return the server's current UTC time in milliseconds with no secrets, no listener data, and no per-listener state.

### Requirement 2: Join in progress

**User Story:** As a listener, I want to tune in at any moment and land in the middle of whatever is already on air, so that the station feels like a live broadcast.

#### Acceptance Criteria

1. WHEN a listener tunes in at Station_Time T, THE Playback_Resolver SHALL return the Schedule_Item whose start time is less than or equal to T and whose end time is greater than T.
2. WHEN a listener tunes in at Station_Time T, THE Playback_Resolver SHALL return an offset equal to T minus the start time of the returned Schedule_Item.
3. FOR ALL Station_Times T and all earlier tune-in times T0 with T0 less than or equal to T, THE Playback_Resolver SHALL return the same Now_Playing pair at T for a listener who tuned in at T0 as for a listener who tuned in at T (join-in-progress consistency).
4. WHEN Station_Time reaches the end time of the current Schedule_Item, THE Playback_Resolver SHALL return the next Schedule_Item with an offset of 0.
5. WHEN Station_Time T falls in the last Schedule_Item of a Schedule_Date and that item ends after midnight UTC, THE Scheduler SHALL start the Schedule of the next Schedule_Date at the end time of that item.

### Requirement 3: Deterministic schedule generation

**User Story:** As the station operator, I want the schedule to be reproducible from its inputs, so that every client computes the same program without a server.

#### Acceptance Criteria

1. FOR ALL Schedule_Inputs, THE Scheduler SHALL produce an identical Schedule each time the Scheduler is called with the same Schedule_Inputs (determinism).
2. THE Scheduler SHALL derive every pseudo-random choice from a seeded generator initialised from the Schedule_Date and the Seed.
3. THE Scheduler SHALL produce a Schedule whose first Schedule_Item starts at 00:00:00.000 UTC of the Schedule_Date, or at the end time of the previous date's overrunning last item when one exists.
4. THE Scheduler SHALL produce a Schedule whose Schedule_Items are ordered by start time with each item's start time equal to the previous item's end time.
5. THE Scheduler SHALL produce a Schedule whose last Schedule_Item ends at or after 00:00:00.000 UTC of the next Schedule_Date.
6. THE Scheduler SHALL set each Schedule_Item duration to a positive integer number of milliseconds.
7. THE Scheduler SHALL serialise a Schedule to JSON and parse that JSON back to a Schedule equal to the original (round-trip property).
8. THE Scheduler SHALL depend only on Schedule_Inputs and the given Schedule_Date, with no reads of the Device_Clock, environment variables, network, or file system inside schedule generation.

### Requirement 4: License closed world

**User Story:** As the station operator, I want only licensed assets on air, so that the station never plays copyrighted or unapproved media.

#### Acceptance Criteria

1. THE Scheduler SHALL place in a Schedule only `music` Schedule_Items whose asset is an Approved_Asset with `kind: music` and `license: "CC0-1.0"`.
2. THE Scheduler SHALL place in a Schedule only `dj`, `ident` and `bed` Schedule_Items whose asset is an Approved_Asset.
3. IF a Playlist entry references a file with no License_Manifest row, THEN THE Scheduler SHALL exclude that entry from the Schedule and add the file path to a list of excluded entries returned with the Schedule.
4. IF a Playlist entry references a License_Manifest row with `allowed: false` or a non-CC0 `license` for `kind: music`, THEN THE Scheduler SHALL exclude that entry from the Schedule and add the file path to the list of excluded entries.
5. IF the Playlist contains no Approved_Asset music track for a Program_Block, THEN THE Scheduler SHALL fill that Program_Block with Approved_Asset idents and beds, and `silence` items no longer than the Dead_Air_Bound between them.
6. THE Scheduler SHALL take music track titles and artists only from the License_Manifest row of the referenced asset.

### Requirement 5: Bounded dead air

**User Story:** As a listener, I want the station to keep sounding, so that it never goes quiet long enough to feel broken.

#### Acceptance Criteria

1. THE Scheduler SHALL define the Dead_Air_Bound as one exported constant named `DEAD_AIR_BOUND_MS` with a default value of 2000.
2. FOR ALL Schedules produced by the Scheduler, THE Scheduler SHALL produce no Gap longer than the Dead_Air_Bound between consecutive Playable_Items.
3. THE Scheduler SHALL produce no `silence` Schedule_Item with a duration longer than the Dead_Air_Bound.
4. THE Scheduler SHALL produce no two consecutive `silence` Schedule_Items.
5. FOR ALL Schedules, all Station_Times T, and all sets of unavailable asset paths, THE Playback_Resolver SHALL return Now_Playing pairs whose resulting Gap between consecutive Playable_Items is no longer than the Dead_Air_Bound.

### Requirement 6: Fallback substitution for unplayable audio

**User Story:** As a listener, I want missing or broken audio to be replaced with something legal, so that the station keeps playing instead of crashing or going silent.

#### Acceptance Criteria

1. WHEN the client reports that the asset of the current Schedule_Item is missing or unreadable, THE Playback_Resolver SHALL mark that asset path unavailable for the remainder of the session.
2. WHEN the current Schedule_Item references an unavailable asset or an asset that is not an Approved_Asset, THE Playback_Resolver SHALL substitute a Fallback_Item for the remaining time of that Schedule_Item.
3. THE Playback_Resolver SHALL choose the Fallback_Item in this order: the next Approved_Asset music track allowed in the current Program_Block and not unavailable, then a station ident, then a short DJ bed, then a `silence` item no longer than the Dead_Air_Bound.
4. THE Playback_Resolver SHALL end each Fallback_Item at or before the end time of the Schedule_Item it replaces, so that the next Schedule_Item starts at its scheduled start time.
5. FOR ALL Schedules and all sets of unavailable asset paths, THE Playback_Resolver SHALL return a Now_Playing pair whose Schedule_Item is a Playable_Item.
6. IF all music, ident and bed assets are unavailable, THEN THE Playback_Resolver SHALL return a `silence` item no longer than the Dead_Air_Bound and report a `no-legal-audio` status that the UI can read.
7. WHEN a DJ_Segment_Slot audio file is unavailable, THE Playback_Resolver SHALL return the DJ_Segment_Slot with a `speech-fallback` flag and the stored segment text, so that the client can read the text with browser speech synthesis.
8. IF an error occurs inside the Playback_Resolver, THEN THE Playback_Resolver SHALL return a Fallback_Item and an error code instead of throwing.

### Requirement 7: Late-night block

**User Story:** As a listener, I want a distinct late-night show at a fixed time of night, so that I can find the uncanny host by tuning in late.

#### Acceptance Criteria

1. THE Block_Config SHALL define the Late_Night_Window as a start time and an end time in UTC hours and minutes, where the end time may be earlier than the start time to cross midnight UTC.
2. WHILE Station_Time is inside the Late_Night_Window, THE Scheduler SHALL schedule Schedule_Items with the `late-night` Program_Block id, the late-night persona, the late-night beds, and the late-night playlist rules.
3. WHILE Station_Time is outside the Late_Night_Window, THE Scheduler SHALL schedule Schedule_Items with the `evening` Program_Block id and the daytime rotation rules.
4. THE Scheduler SHALL start each late-night Schedule_Item only at a start time inside the Late_Night_Window.
5. THE Scheduler SHALL end each late-night Schedule_Item no later than the Late_Night_Window end time plus the Late_Night_Overrun_Bound.
6. THE Scheduler SHALL define the Late_Night_Overrun_Bound as one exported constant named `LATE_NIGHT_OVERRUN_MS` with a default value of 600000.
7. THE Scheduler SHALL start the first Schedule_Item of each Late_Night_Window occurrence no later than the window start time plus the duration of the longest Approved_Asset `evening` music track in the Playlist.
8. THE Scheduler SHALL insert a DJ_Segment_Slot of kind `hand-off` as the first late-night Schedule_Item of each Late_Night_Window occurrence when the Segment_Manifest contains a late-night `hand-off` segment.

### Requirement 8: Late-night block identifiable in schedule data

**User Story:** As a UI developer, I want the late-night block marked in the schedule, so that the UI can switch its visual treatment without guessing from the time.

#### Acceptance Criteria

1. THE Scheduler SHALL set the Program_Block id on every Schedule_Item.
2. THE Scheduler SHALL return, with each Schedule, the list of Program_Block occurrences with block id, persona id, start time, and end time.
3. WHEN the Playback_Resolver returns a Now_Playing pair, THE Playback_Resolver SHALL include the Program_Block id and persona id of the returned Schedule_Item.

### Requirement 9: DJ segment slots

**User Story:** As a listener, I want short host segments between some tracks, so that the station sounds hosted rather than shuffled.

#### Acceptance Criteria

1. THE Scheduler SHALL place in a Schedule only DJ_Segment_Slots whose segment exists in the Segment_Manifest with an Approved_Asset audio file or with stored segment text.
2. THE Scheduler SHALL set each DJ_Segment_Slot duration to the measured duration in the Segment_Manifest.
3. THE Scheduler SHALL place in a Schedule only DJ_Segment_Slots whose measured duration is between 8000 ms and 45000 ms inclusive.
4. THE Scheduler SHALL place in a Program_Block only DJ_Segment_Slots whose persona id equals the persona id of the Program_Block that contains the slot's start time.
5. THE Scheduler SHALL place DJ_Segment_Slots only between two music Schedule_Items or at the start of a Program_Block occurrence.
6. THE Scheduler SHALL place no two consecutive DJ_Segment_Slots.
7. IF the Segment_Manifest has no valid segment for a slot position, THEN THE Scheduler SHALL omit the DJ_Segment_Slot and schedule the next music Schedule_Item at that position.

### Requirement 10: Pure, testable broadcast logic

**User Story:** As a developer, I want the clock and scheduler to be pure TypeScript, so that I can test the broadcast guarantees in Node with property-based tests.

#### Acceptance Criteria

1. THE Station_Clock SHALL reside in `src/lib/clock` and THE Scheduler and Playback_Resolver SHALL reside in `src/lib/scheduler`.
2. THE Station_Clock, THE Scheduler and THE Playback_Resolver SHALL import no React, Next.js, or browser-global modules.
3. THE Station_Clock SHALL receive the Device_Clock reading and the Time_Source fetch as injected functions, so that tests can supply fake clocks and fake responses.
4. THE Scheduler SHALL have fast-check property-based tests for determinism, join-in-progress consistency, license closed world, Dead_Air_Bound, Late_Night_Window mapping with overrun bound, DJ_Segment_Slot duration bounds, and Schedule JSON round-trip.
5. THE Scheduler and THE Station_Clock SHALL run on free-tier hosting as static client code plus at most one Next.js route handler for the Time_Source, with no streaming server and no paid service.
