# Requirements Document

## Introduction

This spec covers the Godwoken Air listener interface: a single-page, haunted Halloween retro radio. The listener sees a radio cabinet with a tuning dial, an on-air lamp, a now-playing panel and a request slip. One large "Tune in" button starts the station with the user gesture that browsers require for audio. Turning the dial off the station frequency plays static. During the late-night block the radio switches to a darker, uncanny look. A small mischievous ghost guide helps first-time listeners, and failures (dead air, a failed request, a lost clock) are reported with short, funny, spooky messages that still say plainly what happened.

The judge tip "Scare me, then make it easy" sets the tone: the first screen looks eerie, and the station is audibly working within 10 seconds of opening the page with one press.

This spec builds on the implemented `broadcast-engine`, `ai-dj-tts` and `listener-requests` specs and does not redefine them:

- Station_Time comes from the Station_Clock in `src/lib/clock` (`createStationClock` returns a `StationClock` with `sync()`, `now()` and a `degraded` flag) and the Time_Source route `app/api/time`.
- What is on air comes from `scheduleForStationTime` and the Playback_Resolver in `src/lib/scheduler`, which return a `NowPlaying` (`item`, `offsetMs`, `blockId`, `personaId`, `status` of `ok`, `fallback`, `speech-fallback`, `no-legal-audio` or `error`, optional `speechText`).
- Request reads are applied by the Air_Log_Overlay in `src/lib/requests` using the Air_Log from `GET /api/requests/air-log`.
- DJ text without audio is spoken by the existing Speech_Fallback_Player in `src/components/radio/speech-fallback-player.ts`.
- Requests are submitted with `POST /api/requests`, listed with `GET /api/requests/catalog`, and checked with `GET /api/requests/:id` plus the `x-listener-token` header. Reject reasons and their English texts come from the Reject_Reason_Vocabulary in `src/lib/requests/reject-reason.ts`.
- The Dead_Air_Bound is `DEAD_AIR_BOUND_MS = 2000` from `src/lib/scheduler/constants.ts`. The late-night window and overrun rule come from Block_Config and `LATE_NIGHT_OVERRUN_MS`.
- The preview-only debug clock is gated by the existing `NEXT_PUBLIC_DEBUG_CLOCK` variable in `.env.example`.

UI state decisions (dial lock-on, lamp, now-playing text, theme, guide steps, message choice, request-slip display) are pure TypeScript under `src/lib/radio`, testable in Node with Vitest and fast-check. React components live in `src/components/radio` and the page in `app/page.tsx`. The UI uses only free tooling, makes no paid or keyed call, adds no secret, and adds no media file without a License_Manifest row.

Out of scope: extra stations, volume mixing beyond start and stop, listener chat, call-ins, accounts, extra UI languages, and visual verification tooling itself (the UI only exposes state so that Chrome DevTools MCP can check it later).

## Glossary

- **Station**: The single Godwoken Air radio station.
- **Listener**: A person using the web app in a browser.
- **Radio_UI**: The React components in `src/components/radio` and the page `app/page.tsx` that render the radio and connect it to audio and the network.
- **Radio_Model**: The pure TypeScript modules in `src/lib/radio` that compute UI state (lock-on, lamp, now-playing text, theme, guide, messages, request-slip display) from plain inputs, with no React, Next.js or browser-global imports.
- **Station_Session**: The client-side controller in `src/components/radio` that owns the Station_Clock instance, builds the on-air Schedule, calls the Playback_Resolver, drives the Station_Audio and Static_Noise, and reports unavailable assets.
- **Station_Time**: The UTC instant agreed by the Station, as defined in the broadcast-engine spec, read from the Station_Clock.
- **Station_Clock**: The module in `src/lib/clock`, as defined in the broadcast-engine spec, including its `degraded` flag.
- **Debug_Clock**: A Listener-local offset added to Station_Time in preview builds only, used to jump to the late-night block for the demo.
- **Debug_Clock_Enabled**: True only when the build-time variable `NEXT_PUBLIC_DEBUG_CLOCK` equals the string `true`.
- **On_Air_Schedule**: The Schedule returned by `scheduleForStationTime` for the current Station_Time with the latest fetched Air_Log applied by the Air_Log_Overlay.
- **Now_Playing**: The `NowPlaying` value the Playback_Resolver returns for the On_Air_Schedule at a Station_Time, as defined in the broadcast-engine spec.
- **Joining_Bound**: The constant `JOINING_BOUND_MS`, default 5000 ms, the longest time the Radio_UI may show the Joining state.
- **Drift_Tolerance**: The constant `DRIFT_TOLERANCE_MS`, default 1000 ms, the largest allowed difference between the Station_Audio playback position and the Now_Playing offset before the Station_Session seeks again.
- **Dead_Air_Bound**: The constant `DEAD_AIR_BOUND_MS` (2000 ms) from the broadcast-engine spec.
- **Dial**: The tuning control of the Radio_UI. Its value is a Frequency.
- **Frequency**: A number in MHz between `DIAL_MIN_MHZ` (87.5) and `DIAL_MAX_MHZ` (108.0) inclusive, quantized to steps of `DIAL_STEP_MHZ` (0.1).
- **Station_Frequency**: The constant `STATION_FREQUENCY_MHZ`, default 96.6, the Frequency of Godwoken Air.
- **Lock_On_Range**: The closed interval of Frequencies within `LOCK_ON_HALF_WIDTH_MHZ` (default 0.2) of the Station_Frequency.
- **Empty_Frequency**: Any Frequency outside the Lock_On_Range. MVP has no other real station.
- **Tune_In_Button**: The single large primary button labelled "Tune in" that starts the Station with the Listener's gesture.
- **Power_Switch**: The control that switches the radio off (all audio stops) and back on.
- **Tuned_In_Session**: The state that begins when the Listener presses the Tune_In_Button or switches the Power_Switch on, and ends when the Listener switches the Power_Switch off or closes the page.
- **Station_Audio**: Station program output: the audio element playing the current Playable_Item asset, or the Speech_Fallback_Player speaking stored DJ text.
- **Static_Noise**: Radio static generated in the browser at runtime, with no media file.
- **Station_Output_Active**: True while the Station_Audio is audibly playing the current Now_Playing item, or while the current Now_Playing item is a `silence` item no longer than the Dead_Air_Bound that directly follows audible Station_Audio.
- **Radio_State**: One of `off` (no Tuned_In_Session), `static` (Tuned_In_Session on an Empty_Frequency), `joining` (Tuned_In_Session in the Lock_On_Range, Station_Output_Active false, within the Joining_Bound), `on-air` (Tuned_In_Session in the Lock_On_Range and Station_Output_Active true), and `dead-air` (Tuned_In_Session in the Lock_On_Range and Station_Output_Active false beyond the Joining_Bound or the Dead_Air_Bound).
- **On_Air_Lamp**: The lamp on the radio cabinet with a visible text label.
- **Now_Playing_Panel**: The text panel that describes the current Now_Playing item.
- **Late_Night_Theme**: The darker, uncanny visual treatment of the Radio_UI for the `late-night` Program_Block.
- **Theme_Flag**: The boolean the Radio_Model returns that selects the Late_Night_Theme.
- **Ghost_Guide**: A small fictional ghost character named "Wisp" that shows short hints to first-time Listeners and comments on Haunted_Messages.
- **Guide_Step**: One Ghost_Guide hint. MVP steps: `tune-in`, `dial`, `request`.
- **Guide_Seen_Flag**: A value in browser local storage that records that the Listener finished or dismissed the Ghost_Guide steps.
- **Haunted_Message**: One fixed English message in the Station voice for a UI condition, with a spooky, playful opening and a plain statement of what happened and what the Listener can do.
- **Haunted_Message_Catalog**: The single module in `src/lib/radio` that defines every Haunted_Message by condition code.
- **Request_Slip**: The request form of the Radio_UI: track picker, display name field, optional dedication field, and submit control.
- **Tracked_Request**: The most recent Request_Id the Listener submitted from this browser, stored in browser local storage with its submission result.
- **Listener_Token**: As defined in the listener-requests spec: a random opaque identifier of at least 128 bits created once by the client and kept in browser storage.
- **Request_Status**, **Reject_Reason**, **Reject_Reason_Vocabulary**, **Catalog_Track**, **Air_Log**, **Aired_Time**, **Display_Name_Max** (32), **Dedication_Max** (200): As defined in the listener-requests spec.
- **Persona**: As defined in the ai-dj-tts spec, including its fictional display name.
- **Inherited terms**: Schedule, Schedule_Item, Program_Block, Playable_Item, Playback_Resolver, Late_Night_Window, Late_Night_Overrun_Bound, Fallback_Item and License_Manifest have the meanings defined in the broadcast-engine spec. Speech_Fallback_Player has the meaning defined in the ai-dj-tts spec. Air_Log_Overlay and Request_API have the meanings defined in the listener-requests spec.
- **Supported_Browser**: Current stable desktop Chrome and Firefox, and current mobile Chrome on Android and Safari on iOS.

## Requirements

### Requirement 1: First screen and the Tune in button

**User Story:** As a first-time listener, I want one obvious button that starts the station, so that the radio feels alive within seconds without reading anything.

#### Acceptance Criteria

1. WHEN the Listener opens the page, THE Radio_UI SHALL render the radio cabinet, the Dial at the Station_Frequency, the On_Air_Lamp in its off state, the Now_Playing_Panel, and the Tune_In_Button in the initial HTML response.
2. WHILE the Radio_State is `off`, THE Radio_UI SHALL show the Tune_In_Button as the largest control on the screen with the visible label "Tune in".
3. WHILE the Radio_State is `off`, THE Radio_UI SHALL produce no audio output.
4. WHEN the Listener presses the Tune_In_Button, THE Station_Session SHALL start a Tuned_In_Session, set the Dial to the Station_Frequency, and start the Station_Audio inside the same user-gesture handler.
5. WHEN the Listener presses the Tune_In_Button, THE Station_Session SHALL start Static_Noise within 300 ms and keep Static_Noise audible until Station_Output_Active becomes true or the Joining_Bound elapses.
6. WHEN the Listener presses the Tune_In_Button and the Station_Clock has synced and the current asset loads, THE Station_Session SHALL make Station_Output_Active true within the Joining_Bound.
7. IF the browser refuses to start audio after the Tune_In_Button press, THEN THE Radio_UI SHALL return to the Radio_State `off`, keep the Tune_In_Button visible, and show the Haunted_Message for `audio-blocked`.
8. WHILE the Radio_State is `off`, THE Radio_UI SHALL show the name of the Program_Block and Persona currently on air at Station_Time as text, so that the Listener knows what the Tune_In_Button will play.

### Requirement 2: Tuning dial

**User Story:** As a listener, I want to turn a real-feeling dial and land on the station through static, so that finding Godwoken Air feels like tuning an old radio.

#### Acceptance Criteria

1. THE Radio_Model SHALL quantize every Dial value to a Frequency between `DIAL_MIN_MHZ` and `DIAL_MAX_MHZ` inclusive in steps of `DIAL_STEP_MHZ`.
2. WHEN the Listener drags the Dial with a mouse, pen or touch pointer, THE Radio_UI SHALL change the Dial value in proportion to the pointer movement and show the new Frequency as text with one decimal and the unit "MHz".
3. THE Radio_Model SHALL report a Frequency as locked on exactly when the Frequency lies inside the Lock_On_Range.
4. WHEN the Dial value enters the Lock_On_Range during a Tuned_In_Session, THE Station_Session SHALL stop Static_Noise and start the Station_Audio at the current Now_Playing offset within 300 ms.
5. WHEN the Dial value leaves the Lock_On_Range during a Tuned_In_Session, THE Station_Session SHALL stop the Station_Audio and the Speech_Fallback_Player and start Static_Noise within 300 ms.
6. WHILE the Dial value is an Empty_Frequency, THE Station_Session SHALL produce no Station_Audio output.
7. THE Radio_UI SHALL show the Station_Frequency on the Dial scale with the text label "Godwoken Air".
8. THE Radio_UI SHALL provide a control labelled "Back to Godwoken Air" that sets the Dial to the Station_Frequency.
9. WHILE the Dial value is an Empty_Frequency during a Tuned_In_Session, THE Radio_UI SHALL show the Haunted_Message for `empty-frequency` in the Now_Playing_Panel.

### Requirement 3: Keyboard and assistive access to the dial

**User Story:** As a keyboard or screen-reader user, I want to tune the dial without a mouse, so that I can find the station the same way as everyone else.

#### Acceptance Criteria

1. THE Radio_UI SHALL expose the Dial as a focusable slider with an accessible name "Tuning dial", minimum `DIAL_MIN_MHZ`, maximum `DIAL_MAX_MHZ`, current value, and a value text that states the Frequency and whether the Dial is on Godwoken Air.
2. WHEN the Dial has keyboard focus and the Listener presses Arrow Right or Arrow Up, THE Radio_Model SHALL increase the Frequency by `DIAL_STEP_MHZ`, clamped at `DIAL_MAX_MHZ`.
3. WHEN the Dial has keyboard focus and the Listener presses Arrow Left or Arrow Down, THE Radio_Model SHALL decrease the Frequency by `DIAL_STEP_MHZ`, clamped at `DIAL_MIN_MHZ`.
4. WHEN the Dial has keyboard focus and the Listener presses Page Up or Page Down, THE Radio_Model SHALL change the Frequency by 1.0 MHz up or down, clamped to the Dial range.
5. WHEN the Dial has keyboard focus and the Listener presses Home or End, THE Radio_Model SHALL set the Frequency to `DIAL_MIN_MHZ` or `DIAL_MAX_MHZ`.
6. FOR ALL Frequencies F strictly between `DIAL_MIN_MHZ` and `DIAL_MAX_MHZ`, THE Radio_Model SHALL return F after one step up followed by one step down (step round-trip property).
7. FOR ALL Frequencies and all key sequences, THE Radio_Model SHALL return a Frequency inside the Dial range and on the `DIAL_STEP_MHZ` grid (dial bounds property).
8. THE Radio_UI SHALL show the keys that move the Dial as visible helper text next to the Dial.
9. THE Radio_UI SHALL make every interactive control reachable with the Tab key in visual order and show a visible focus indicator on each.

### Requirement 4: Dial and audio coupling

**User Story:** As a listener, I want the station to play only when I am tuned to it, so that the dial behaves like a real radio.

#### Acceptance Criteria

1. FOR ALL Frequencies and Tuned_In_Session states, THE Radio_Model SHALL return a Station_Audio play decision that is true if and only if the Frequency is inside the Lock_On_Range and a Tuned_In_Session is active (dial–audio coupling property).
2. FOR ALL Frequencies and Tuned_In_Session states, THE Radio_Model SHALL return a Static_Noise play decision that is true if and only if a Tuned_In_Session is active and the Station_Audio play decision is false or the Radio_State is `joining` or `dead-air`.
3. WHEN the Listener switches the Power_Switch off, THE Station_Session SHALL stop the Station_Audio, the Speech_Fallback_Player and Static_Noise within 300 ms and set the Radio_State to `off`.
4. WHEN the Listener switches the Power_Switch on, THE Station_Session SHALL start a Tuned_In_Session at the current Dial value with the same user-gesture handling as the Tune_In_Button.
5. WHEN the Station_Audio starts or restarts while locked on, THE Station_Session SHALL seek the Station_Audio to the Now_Playing offset at that Station_Time, so that a Listener joins the program already in progress.
6. WHILE the Radio_State is `on-air`, IF the Station_Audio playback position differs from the Now_Playing offset by more than the Drift_Tolerance, THEN THE Station_Session SHALL seek the Station_Audio to the Now_Playing offset.
7. WHEN Station_Time reaches the end time of the current Now_Playing item, THE Station_Session SHALL start the next Now_Playing item within 500 ms.

### Requirement 5: On-air lamp

**User Story:** As a listener, I want a lamp that lights only when the station is really on air, so that I can trust what the radio tells me.

#### Acceptance Criteria

1. FOR ALL Radio_State inputs, THE Radio_Model SHALL return the On_Air_Lamp as lit if and only if the Radio_State is `on-air` (lamp matches state property).
2. WHILE the On_Air_Lamp is lit, THE Radio_UI SHALL show the lamp text "ON AIR".
3. WHILE the On_Air_Lamp is not lit, THE Radio_UI SHALL show the lamp text "OFF AIR" in the `off`, `static` and `dead-air` Radio_States and "TUNING…" in the `joining` Radio_State.
4. THE Radio_UI SHALL convey the On_Air_Lamp state by its text label and by a shape or glow difference in addition to color.
5. WHEN the Station_Audio stops being audible for longer than the Dead_Air_Bound during the Radio_State `on-air`, THE Station_Session SHALL set Station_Output_Active to false, so that the On_Air_Lamp turns off.

### Requirement 6: Honest now-playing

**User Story:** As a listener, I want to read what is on air right now, so that I know the song, the artist or the host without guessing.

#### Acceptance Criteria

1. WHILE the Radio_State is `on-air`, THE Now_Playing_Panel SHALL show text that the Radio_Model derives from the Now_Playing item at the current Station_Time.
2. FOR ALL On_Air_Schedules and Station_Times T, THE Radio_Model SHALL return now-playing text derived from the Schedule_Item that the Playback_Resolver returns at T, or the joining text while the Radio_State is `joining` (honest now-playing property).
3. WHEN the Now_Playing item is a `music` item with a title and an artist, THE Radio_Model SHALL return the title and the artist taken from the Schedule_Item.
4. IF a `music` Now_Playing item lacks a title or an artist, THEN THE Radio_Model SHALL return the text "A record from the station library" in place of the missing title and omit the missing artist.
5. WHEN the Now_Playing item is a `dj` item, THE Radio_Model SHALL return the Persona display name with the text "on the mic".
6. WHEN the Now_Playing item is a request-read `dj` item, THE Radio_Model SHALL also return the stored request-read text, as listener-requests Requirement 8.2 requires.
7. WHEN the Now_Playing item is an `ident` or `bed` item, THE Radio_Model SHALL return the text "Godwoken Air, station break".
8. WHEN the Now_Playing item is a `silence` item, THE Radio_Model SHALL return the text of the previous Now_Playing item with the suffix "fading out".
9. WHILE the Radio_State is `joining`, THE Now_Playing_Panel SHALL show the text "Joining the broadcast…" for no longer than the Joining_Bound.
10. WHEN Station_Time crosses a Schedule_Item boundary, THE Now_Playing_Panel SHALL show the text of the new item within 1000 ms.
11. THE Now_Playing_Panel SHALL announce text changes to assistive technology through a polite live region.
12. THE Radio_Model SHALL return now-playing text that contains no item id, file path, millisecond value, status code or error code.

### Requirement 7: Dead air, fallbacks and failure messages

**User Story:** As a listener, I want the radio to keep sounding and to tell me in plain, spooky words when something goes wrong, so that a glitch feels like part of the station instead of a broken page.

#### Acceptance Criteria

1. IF the Station_Audio fails to load or decode the current asset, THEN THE Station_Session SHALL mark that asset path unavailable, resolve Now_Playing again, and start the returned Fallback_Item within the Dead_Air_Bound.
2. WHEN the Playback_Resolver returns status `speech-fallback`, THE Station_Session SHALL pass the Now_Playing to the Speech_Fallback_Player.
3. WHEN the Speech_Fallback_Player reports an unavailable speech key, THE Station_Session SHALL mark the key unavailable and resolve Now_Playing again.
4. WHILE the Radio_State is `joining` or `dead-air` during a Tuned_In_Session, THE Station_Session SHALL play Static_Noise, so that no silence longer than the Dead_Air_Bound reaches the Listener.
5. WHEN the Radio_State becomes `dead-air`, THE Radio_UI SHALL show the Haunted_Message for `dead-air` and keep retrying the current Now_Playing item every 5000 ms.
6. WHEN the Playback_Resolver returns status `no-legal-audio`, THE Radio_UI SHALL show the Haunted_Message for `no-legal-audio`.
7. WHILE the Station_Clock `degraded` flag is true, THE Radio_UI SHALL show the Haunted_Message for `clock-degraded` in a non-blocking notice.
8. IF a fetch of the Air_Log fails, THEN THE Station_Session SHALL keep the last fetched Air_Log and retry at the next fetch interval without showing an error to the Listener.
9. IF an unexpected error occurs inside the Radio_UI, THEN THE Radio_UI SHALL show the Haunted_Message for `unknown` with a "Retune" control that restarts the Station_Session, in place of a blank page.

### Requirement 8: Haunted messages

**User Story:** As a listener, I want error messages that are a little funny and a little spooky but still clear, so that I smile and know what to do next.

#### Acceptance Criteria

1. THE Haunted_Message_Catalog SHALL define one Haunted_Message for each of the condition codes `audio-blocked`, `empty-frequency`, `dead-air`, `no-legal-audio`, `clock-degraded`, `request-network`, `request-retry-later`, `request-not-found` and `unknown`.
2. THE Haunted_Message_Catalog SHALL give each Haunted_Message a spooky opening line and a plain sentence that names the cause and the next action available to the Listener.
3. THE Haunted_Message_Catalog SHALL keep each Haunted_Message at or below 160 characters in English.
4. THE Haunted_Message_Catalog SHALL contain no item id, file path, status code, stack trace, URL, brand name or Banned_Term from `content/personas/banned-terms.json`.
5. FOR ALL condition codes in the Haunted_Message_Catalog, THE Radio_Model SHALL return a non-empty Haunted_Message (message coverage property).
6. THE Radio_UI SHALL show every Haunted_Message as visible text, with any icon or color as decoration only.

### Requirement 9: Ghost guide for first-time listeners

**User Story:** As a first-time listener, I want a mischievous ghost to point me at the few things I can do, so that the eerie radio is easy to use.

#### Acceptance Criteria

1. WHEN the page loads and no Guide_Seen_Flag is stored, THE Ghost_Guide SHALL show the Guide_Step `tune-in` next to the Tune_In_Button.
2. WHEN the Listener completes the action of the current Guide_Step, THE Ghost_Guide SHALL show the next Guide_Step in the order `tune-in`, `dial`, `request`.
3. WHEN the Listener completes or dismisses the Guide_Step `request`, THE Ghost_Guide SHALL store the Guide_Seen_Flag and hide the Guide_Steps.
4. WHEN the Listener presses the Ghost_Guide dismiss control or the Escape key while a Guide_Step is shown, THE Ghost_Guide SHALL hide the Guide_Steps and store the Guide_Seen_Flag.
5. WHILE a Guide_Step is shown, THE Ghost_Guide SHALL leave the Tune_In_Button, the Dial, the Now_Playing_Panel and the Request_Slip visible and operable.
6. THE Ghost_Guide SHALL limit each Guide_Step text to 140 characters in English.
7. WHEN the Listener presses the "Ask Wisp" control, THE Ghost_Guide SHALL show the Guide_Steps again from `tune-in`.
8. WHEN the Radio_UI shows a Haunted_Message, THE Ghost_Guide SHALL show the message next to the Ghost_Guide figure.
9. IF browser local storage is unavailable, THEN THE Ghost_Guide SHALL show the Guide_Steps on each page load and continue without error.
10. FOR ALL sequences of guide events, THE Radio_Model SHALL return Guide_Steps only in the order `tune-in`, `dial`, `request` and no Guide_Step after the Guide_Seen_Flag is set, except after "Ask Wisp" (guide order property).

### Requirement 10: Late-night theme

**User Story:** As a listener, I want the radio to look different during the late-night show, so that I feel I have found the uncanny host.

#### Acceptance Criteria

1. FOR ALL On_Air_Schedules and Station_Times T, THE Radio_Model SHALL return a Theme_Flag that is true if and only if the Program_Block id of the Schedule_Item on air at T is `late-night` (late-night theme bound property).
2. WHILE the Theme_Flag is true, THE Radio_UI SHALL apply the Late_Night_Theme.
3. WHEN the Theme_Flag changes, THE Radio_UI SHALL switch between the evening look and the Late_Night_Theme within 1000 ms.
4. THE Radio_UI SHALL convey the Late_Night_Theme by a visible text label naming the late-night show in addition to color.
5. WHILE the Theme_Flag is true, THE Radio_UI SHALL keep a text-to-background contrast ratio of at least 4.5:1 for all text.
6. WHILE the Station_Clock has not completed its first sync attempt, THE Radio_Model SHALL return a Theme_Flag of false.

### Requirement 11: Request slip

**User Story:** As a listener, I want to fill in a request slip and see what happened to it, so that the request line feels real.

#### Acceptance Criteria

1. WHEN the Request_Slip opens, THE Radio_UI SHALL load the Catalog_Tracks from the Request_API catalog route and list each track by title and artist.
2. THE Request_Slip SHALL provide a track picker, a display name field limited to Display_Name_Max characters, and an optional dedication field limited to Dedication_Max characters, each with a visible text label and a visible remaining-character count.
3. WHEN the Listener submits the Request_Slip, THE Radio_UI SHALL send the track file, display name, dedication and Listener_Token to the Request_API submit route.
4. WHEN the Radio_UI first needs a Listener_Token and none is stored, THE Radio_UI SHALL create a Listener_Token of at least 128 random bits with the browser cryptographic random source and store the Listener_Token in browser local storage.
5. WHEN the Request_API returns a Request_Id with Request_Status `queued`, THE Radio_UI SHALL store the Request_Id as the Tracked_Request and show the status text for `queued`.
6. WHEN the Request_API returns a Reject_Reason, THE Radio_UI SHALL show the Reject_Reason text from the Reject_Reason_Vocabulary as returned by the Request_API.
7. WHILE the Tracked_Request has Request_Status `queued` or `scheduled`, THE Radio_UI SHALL fetch the Tracked_Request status from the Request_API status route at an interval of at most 15000 ms.
8. WHEN the Tracked_Request reaches Request_Status `aired` or `rejected`, THE Radio_UI SHALL stop fetching its status.
9. FOR ALL Request_API responses, THE Radio_Model SHALL return a Request_Slip display whose status and Reject_Reason equal the status and Reject_Reason of the response (request echo property).
10. WHILE the Tracked_Request has Request_Status `scheduled`, THE Request_Slip SHALL show the requested track title and the time until the Aired_Time in whole minutes, computed from Station_Time.
11. WHEN the page loads and a Tracked_Request is stored, THE Radio_UI SHALL fetch and show the Tracked_Request status.
12. IF a submit or status call fails with a network error, THEN THE Radio_UI SHALL show the Haunted_Message for `request-network` and keep the entered form values.
13. IF the Request_API returns a retry-later response, THEN THE Radio_UI SHALL show the Haunted_Message for `request-retry-later` and keep the entered form values.
14. IF the Request_API status route returns not-found for the Tracked_Request, THEN THE Radio_UI SHALL clear the Tracked_Request and show the Haunted_Message for `request-not-found`.
15. WHILE a submit call is in progress, THE Request_Slip SHALL disable the submit control, so that one press sends one Request_Submission.
16. THE Request_Slip SHALL show each Request_Status as text: `queued` as "On the request board", `scheduled` as "Coming up", `aired` as "Read on air", and `rejected` as "Sent back" followed by the Reject_Reason text.

### Requirement 12: Shared program in the browser

**User Story:** As a listener, I want my radio to compute the same program as everyone else, so that we all hear the same request read at the same moment.

#### Acceptance Criteria

1. WHEN the page loads, THE Station_Session SHALL sync the Station_Clock with the Time_Source before computing Now_Playing for the Station_Audio.
2. THE Station_Session SHALL build the On_Air_Schedule from the committed Schedule_Inputs with `scheduleForStationTime` and the latest fetched Air_Log with the Air_Log_Overlay.
3. WHILE the page is open, THE Station_Session SHALL fetch the Air_Log at an interval of at most 30000 ms, as listener-requests Requirement 7.10 requires.
4. THE Station_Session SHALL read Station_Time only from the Station_Clock plus the Debug_Clock offset and use the Device_Clock only through the Station_Clock.
5. THE Station_Session SHALL make no LlmProvider call, no TtsProvider call, and no call to a paid or keyed service.

### Requirement 13: Preview-only debug clock

**User Story:** As the demo presenter, I want to jump to the late-night show in a preview build, so that the video can show both hosts in under three minutes.

#### Acceptance Criteria

1. WHERE Debug_Clock_Enabled is true, THE Radio_UI SHALL show a control labelled "Preview clock" that offers a jump to 30 seconds before the next Late_Night_Window start and a reset to zero offset.
2. WHERE Debug_Clock_Enabled is true, WHEN the Listener uses a Preview clock jump, THE Station_Session SHALL add the Debug_Clock offset to Station_Time and resolve Now_Playing again within 1000 ms.
3. WHILE Debug_Clock_Enabled is false, THE Radio_UI SHALL render no Preview clock control and THE Station_Session SHALL use a Debug_Clock offset of 0.
4. WHILE the Debug_Clock offset is not 0, THE Radio_UI SHALL show the text "Preview clock" next to the Now_Playing_Panel.
5. THE Station SHALL keep `NEXT_PUBLIC_DEBUG_CLOCK` as a non-secret flag listed in `.env.example` with the value `false`.

### Requirement 14: Layout, devices and accessibility

**User Story:** As a listener on a phone or a laptop, I want the radio to fit my screen and work with my input, so that I can listen anywhere.

#### Acceptance Criteria

1. THE Radio_UI SHALL render all controls and the Now_Playing_Panel without horizontal scrolling at viewport widths from 320 px to 1920 px in each Supported_Browser.
2. THE Radio_UI SHALL give every pointer target a size of at least 44 by 44 CSS pixels.
3. THE Radio_UI SHALL keep a text-to-background contrast ratio of at least 4.5:1 for body text and 3:1 for large text and control outlines.
4. WHERE the Listener has enabled the reduced-motion preference, THE Radio_UI SHALL replace dial needle sweeps, lamp flicker and static animation with immediate state changes.
5. THE Radio_UI SHALL convey every state (lamp, Radio_State, theme, request status, messages) with visible text in addition to color.
6. THE Radio_UI SHALL write all visible copy in English and in the Station voice, with no developer-dashboard elements such as raw ids, JSON, debug logs or millisecond values outside the Preview clock control.
7. THE Radio_UI SHALL expose the Radio_State, On_Air_Lamp state, Theme_Flag and Tracked_Request status as `data-` attributes on stable elements, so that browser automation can read the UI state.

### Requirement 15: Content, licensing and purity

**User Story:** As the project owner, I want the radio to use only legal assets and testable logic, so that the submission is safe to publish and easy to verify.

#### Acceptance Criteria

1. THE Radio_UI SHALL use only imagery drawn in the repository as CSS or SVG, and fonts that are system fonts or bundled under a license that allows public use, with no trademarked logo, brand name or slogan.
2. THE Radio_UI SHALL play only media files that have an allowed row in the License_Manifest, plus browser-generated Static_Noise and speech synthesis.
3. THE Radio_Model SHALL reside in `src/lib/radio` and import no React, Next.js or browser-global modules.
4. THE Radio_UI SHALL import nothing from `src/lib/providers`.
5. THE Radio_Model SHALL have fast-check property-based tests for dial–audio coupling, lamp matches state, honest now-playing, request echo, late-night theme bound, dial bounds, step round-trip, guide order and message coverage.
6. THE Station SHALL run all tests for this feature with `npm test`, a controllable Station_Time, and no network access.
