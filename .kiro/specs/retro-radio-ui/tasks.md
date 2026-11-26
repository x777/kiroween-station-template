# Implementation Plan: Retro Radio UI

## Overview

Build the listener interface bottom-up in TypeScript. First the pure Radio_Model in `src/lib/radio` (constants, dial, radio state, program, now-playing text, theme, messages, guide, request slip, debug clock), each with its fast-check property test next to the code. Next, the port-injected Station_Session and request-slip controller in `src/components/radio`, tested in Node with fake ports. Then thin browser adapters, React hooks and components. Last, wire them into `app/page.tsx` and `app/globals.css`.

Existing code is reused and not redefined: `src/lib/clock`, `src/lib/scheduler` (`scheduleForStationTime`, `resolvePlayback`, `markUnavailable`, `speechUnavailableKey`, `resolveBlockIntervals`, `DEAD_AIR_BOUND_MS`), `src/lib/requests` (`applyAirLog`, `REJECT_REASON_TEXT`, constants), `src/components/radio/speech-fallback-player.ts`, and the existing request and time routes. No new env var, dependency, media file or host-specific code is added.

Property tests are required by steering, so they are not marked optional. Module-specific generators live inside each property test file. Only task 4.1 writes the shared `src/lib/radio/testing/arbitraries.ts`, and only task 5.1 writes `src/lib/radio/testing/oracles.ts`.

## Tasks

- [x] 1. Radio_Model constants and dial
  - [x] 1.1 Create `src/lib/radio/constants.ts`
    - Define every constant listed in the design `constants.ts` block: dial tenths bounds, step, page step, station frequency, lock-on half-width, derived MHz views, `JOINING_BOUND_MS`, `DRIFT_TOLERANCE_MS`, `SWITCH_BUDGET_MS`, `TICK_MS`, `AIR_LOG_POLL_MS` (≤ 30000), `REQUEST_STATUS_POLL_MS` (≤ 15000), `DEAD_AIR_RETRY_MS`, clock resync intervals, `DEBUG_JUMP_LEAD_MS`, `HAUNTED_MESSAGE_MAX`, `GUIDE_STEP_MAX`, `STATION_DISPLAY_NAME`
    - Pure module: no React, Next.js or browser globals
    - _Requirements: 2.1, 4.6, 7.5, 8.3, 9.6, 11.7, 12.3, 13.1, 15.3_

  - [x] 1.2 Implement `src/lib/radio/dial.ts`
    - `quantizeMhz`, `clampTenths`, `stepDial`, `dragDial`, `isLockedOn`, `formatFrequency`, `dialValueText`, `isDialKey`, with the dial stored as integer tenths of a MHz
    - Non-finite input maps to the station frequency; all outputs are clamped integers
    - _Requirements: 2.1, 2.2, 2.3, 3.1, 3.2, 3.3, 3.4, 3.5_

  - [x] 1.3 Write property test for dial bounds
    - File: `src/lib/radio/dial.rui-p06-bounds.property.test.ts`, tag `// Feature: retro-radio-ui, Property 6: Dial bounds`, `numRuns >= 100`
    - **Property 6: Dial bounds**
    - **Validates: Requirements 2.1, 2.2, 3.2, 3.3, 3.4, 3.5, 3.7**

  - [x] 1.4 Write property test for step round-trip
    - File: `src/lib/radio/dial.rui-p07-round-trip.property.test.ts`
    - **Property 7: Step round-trip**
    - **Validates: Requirements 3.6**

  - [x] 1.5 Write property test for lock-on and value text
    - File: `src/lib/radio/dial.rui-p08-lock-on.property.test.ts`
    - **Property 8: Lock-on and value text**
    - **Validates: Requirements 2.2, 2.3, 3.1**

- [x] 2. Extend the structure guard to the radio modules
  - [x] 2.1 Extend `scripts/hooks/guards.mjs`
    - Add a purity check for `src/lib/radio/**` (no React, Next.js, `fs`, `child_process` imports and no browser globals such as `window`, `document`, `localStorage`, `fetch`, `crypto`, `Audio`), following the existing `checkDjPurity` pattern, and register it in `scripts/hooks/run-guards.mjs` if checks are listed there
    - Confirm the existing `checkUiProviderImports` covers `src/components/radio/**` and `app/page.tsx`; keep it unchanged if it already does
    - _Requirements: 12.5, 15.3, 15.4_

  - [x] 2.2 Add guard tests in `scripts/hooks/guards.test.ts`
    - A `src/lib/radio` file importing `react` or using `window` is reported; a clean `src/lib/radio` file passes; a `src/components/radio` file importing `@/lib/providers/...` is reported
    - _Requirements: 15.3, 15.4_

- [x] 3. Radio state, lamp and audio decision
  - [x] 3.1 Implement `src/lib/radio/radio-state.ts`
    - `SessionSnapshot`, `stationOutputActive`, `deriveRadioState`, `audioDecision`, `lampOf`, following the rules in the design (grace window of `DEAD_AIR_BOUND_MS`, joining within `JOINING_BOUND_MS`)
    - _Requirements: 1.3, 1.5, 2.6, 4.1, 4.2, 5.1, 5.2, 5.3, 5.5, 7.4_

  - [x] 3.2 Write property test for dial–audio coupling
    - File: `src/lib/radio/radio-state.rui-p01-coupling.property.test.ts`
    - **Property 1: Dial–audio coupling**
    - **Validates: Requirements 1.3, 1.5, 2.6, 4.1, 4.2, 7.4**

  - [x] 3.3 Write property test for lamp matches state
    - File: `src/lib/radio/radio-state.rui-p02-lamp.property.test.ts`
    - **Property 2: Lamp matches state**
    - **Validates: Requirements 5.1, 5.2, 5.3, 5.5, 6.9**

- [x] 4. Content loading and the on-air program
  - [x] 4.1 Implement `src/lib/radio/content.ts` and `src/lib/radio/testing/arbitraries.ts`
    - `content.ts` imports the committed JSON (`content/licenses.json`, `content/schedule/playlist.json`, `content/schedule/block-config.json`, `content/dj-segments/manifest.json`, both persona files) and parses them with the existing parsers, returning `{ program: ProgramContext, personaNames }`; persona display names are read from the files, not hardcoded
    - `arbitraries.ts` exports shared generators for `SessionSnapshot`s, On_Air_Schedules and Air_Logs, reusing `src/lib/scheduler/testing/arbitraries.ts` and `src/lib/requests/testing/arbitraries.ts`
    - _Requirements: 12.2, 15.3_

  - [x] 4.2 Implement `src/lib/radio/program.ts`
    - `ProgramContext`, `onAirSchedule`, `programAt` (with `previous` for silence text, memoised overlay per schedule and Air_Log object, never throws), `assetUrl` and its inverse accepting only `public/audio/` paths, and a pure drift helper that says whether to reseek beyond `DRIFT_TOLERANCE_MS`
    - _Requirements: 4.5, 4.6, 6.2, 12.2, 15.2_

  - [x]* 4.3 Write unit tests in `src/lib/radio/program.test.ts`
    - `assetUrl` maps `public/audio/x.mp3` to `/audio/x.mp3` and rejects other paths; the inverse round-trips; drift helper reseeks only past the tolerance; `programAt` on the committed content returns a `NowPlaying` for a fixed Station_Time
    - _Requirements: 4.6, 15.2_

- [x] 5. Honest now-playing text
  - [x] 5.1 Implement `src/lib/radio/now-playing-text.ts` and `src/lib/radio/testing/oracles.ts`
    - `itemText`, `nowPlayingText`, `offAirLine`, `JOINING_TEXT`, `UNKNOWN_TRACK_TEXT`, `STATION_BREAK_TEXT`, and the final `sanitize` step, following the design text table; the `static` state returns the `empty-frequency` Haunted_Message text (import from task 7.1)
    - `oracles.ts` holds an independent reference implementation of the text table for Property 3
    - _Requirements: 1.8, 2.9, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.12, 14.6_

  - [x] 5.2 Write property test for honest now-playing
    - File: `src/lib/radio/now-playing-text.rui-p03-honest.property.test.ts`; compare `programAt` with the `resolvePlayback(applyAirLog(...))` oracle and the text with `oracles.ts`; check the forbidden fragments (ids, paths, error codes, long digit runs)
    - **Property 3: Honest now-playing**
    - **Validates: Requirements 1.8, 2.9, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.12, 12.2, 14.6**

  - [x]* 5.3 Write unit tests in `src/lib/radio/now-playing-text.test.ts`
    - One example per item type using the real persona display names from `content/personas`
    - _Requirements: 6.3, 6.5, 6.7, 6.8_

- [x] 6. Late-night theme and palettes
  - [x] 6.1 Implement `src/lib/radio/theme.ts` and `src/lib/radio/palette.ts`
    - `themeFlag(np, firstSyncDone)`, `themeName`, the late-night label built from the late-night persona display name
    - `PALETTES` for `evening` and `late-night` with the hex values from the design, and `contrastRatio` using the WCAG 2.x relative luminance formula
    - _Requirements: 10.1, 10.4, 10.5, 10.6, 14.3_

  - [x] 6.2 Write property test for the late-night theme bound
    - File: `src/lib/radio/theme.rui-p05-late-night.property.test.ts`
    - **Property 5: Late-night theme bound**
    - **Validates: Requirements 10.1, 10.6**

  - [x] 6.3 Write the theme contrast unit test in `src/lib/radio/palette.test.ts`
    - In both themes: `text` and `mutedText` ≥ 4.5:1 on `background` and `surface`; `accent` and `outline` ≥ 3:1 on `background` and `surface`; `contrastRatio` matches known WCAG values (black on white = 21)
    - If a palette value fails, adjust the palette, not the test
    - _Requirements: 10.5, 14.3_

- [x] 7. Haunted_Message_Catalog
  - [x] 7.1 Implement `src/lib/radio/haunted-messages.ts`
    - `HauntedCode`, `HAUNTED_CODES`, `HAUNTED_MESSAGES` with the opening and plain text from the design Error Handling table, `hauntedMessage`, `hauntedText`, `activeCondition` with the documented priority order
    - _Requirements: 7.5, 7.6, 7.7, 8.1, 8.2, 8.3, 8.4_

  - [x] 7.2 Write property test for message coverage
    - File: `src/lib/radio/haunted-messages.rui-p10-coverage.property.test.ts`; read Banned_Terms from `content/personas/banned-terms.json`
    - **Property 10: Message coverage**
    - **Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.5**

- [x] 8. Ghost guide reducer
  - [x] 8.1 Implement `src/lib/radio/guide.ts`
    - `GuideStep`, `GUIDE_ORDER`, `GUIDE_TEXT` (design wording), `GuideEvent`, `GuideState`, `guideReducer` returning `{ state, persistSeen }`
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.6, 9.7, 9.10_

  - [x] 8.2 Write property test for guide order
    - File: `src/lib/radio/guide.rui-p09-order.property.test.ts`
    - **Property 9: Guide order**
    - **Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.7, 9.10**

  - [x]* 8.3 Write unit test in `src/lib/radio/guide.test.ts`
    - Each `GUIDE_TEXT` entry is non-empty and ≤ `GUIDE_STEP_MAX` characters
    - _Requirements: 9.6_

- [x] 9. Request slip model
  - [x] 9.1 Implement `src/lib/radio/request-slip.ts`
    - `SlipResponse`, `parseSubmitResponse`, `parseStatusResponse` (any unknown shape → `network`), `SlipDisplay`, `slipDisplay`, `minutesUntil`, `SLIP_STATUS_TEXT`, `encodeListenerToken` (base64url, 16 bytes → 22 chars), `isStoredTokenValid` (using `LISTENER_TOKEN_MIN`/`MAX` from `src/lib/requests`), `remaining` (code points), and a tracked-request shape parser
    - Reason text comes from `REJECT_REASON_TEXT`
    - _Requirements: 11.2, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9, 11.10, 11.12, 11.13, 11.14, 11.16_

  - [x] 9.2 Write property test for request echo
    - File: `src/lib/radio/request-slip.rui-p04-echo.property.test.ts`; generate well-formed and malformed bodies for every route outcome in the design API table
    - **Property 4: Request echo**
    - **Validates: Requirements 11.5, 11.6, 11.7, 11.8, 11.9, 11.10, 11.12, 11.13, 11.14, 11.16**

  - [x] 9.3 Write property test for listener token shape
    - File: `src/lib/radio/request-slip.rui-p11-token.property.test.ts`
    - **Property 11: Listener token shape**
    - **Validates: Requirements 11.4**

- [x] 10. Debug clock model
  - [x] 10.1 Implement `src/lib/radio/debug-clock.ts`
    - `debugClockEnabled(flag)` (true only for `"true"`), `nextLateNightStart` via `resolveBlockIntervals` for today and tomorrow, `jumpOffset`
    - _Requirements: 13.1, 13.2, 13.3_

  - [x] 10.2 Write property test for the debug jump
    - File: `src/lib/radio/debug-clock.rui-p12-jump.property.test.ts`; use the committed Block_Config and generated late-night windows from the scheduler arbitraries
    - **Property 12: Debug jump lands before the late-night start**
    - **Validates: Requirements 13.1, 13.2**

  - [x]* 10.3 Write unit tests in `src/lib/radio/debug-clock.test.ts`
    - `debugClockEnabled` is true only for `"true"`; `.env.example` contains `NEXT_PUBLIC_DEBUG_CLOCK=false`
    - _Requirements: 13.3, 13.5_

- [x] 11. Checkpoint - Radio_Model complete
  - Run `npm run check` (typecheck, lint, guards, tests). Ensure all tests pass, ask the user if questions arise.

- [x] 12. Station_Session and request-slip controller
  - [x] 12.1 Implement `src/components/radio/station-session.ts`
    - `AudioPort`, `StaticPort`, `SessionDeps`, `SessionView`, `StationSession`, `createStationSession` as in the design
    - `start` awaits `clock.sync()` before the first `programAt`, then polls the Air_Log every `AIR_LOG_POLL_MS` (keeps the last Air_Log on failure) and resyncs on the healthy, degraded and visibility schedule
    - `tuneIn` calls `noise.resumeInGesture()`, `noise.start()` and `audio.prime(...)` synchronously with no `await` before them; `blocked` rejection returns to `off` with `audio-blocked`
    - Tick every `TICK_MS` plus a one-shot timer at `endMs`: load or seek with the resolver offset, drift reseek, speech update, audible tracking, `audioDecision`, dead-air retry every `DEAD_AIR_RETRY_MS`, emit `SessionView`
    - Asset `onError` and speech `onUnavailable` call `markUnavailable` and re-tick immediately
    - `setDial`, `powerOff`, `jumpToLateNight`, `resetDebugClock` (no-ops unless `debugEnabled`), `retune`, `subscribe`, `dispose`
    - Station_Time is `clock.now() + debugOffsetMs` only; no provider imports
    - _Requirements: 1.4, 1.5, 1.6, 1.7, 2.4, 2.5, 2.6, 4.3, 4.4, 4.5, 4.6, 4.7, 5.5, 6.10, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 12.1, 12.2, 12.3, 12.4, 12.5, 13.2, 13.3_

  - [x] 12.2 Implement `src/components/radio/request-slip-controller.ts`
    - Plain TypeScript with injected `fetchJson`, storage, timer and Station_Time: load catalog, submit `{ trackFile, displayName, dedication, listenerToken }`, single submit while in flight, store and restore the Tracked_Request, poll status with `x-listener-token` every `REQUEST_STATUS_POLL_MS` and stop at `aired`/`rejected`, clear on not-found, keep form values on network and retry-later
    - Store only the fields listed in the design storage table; parse stored values with `isStoredTokenValid` and the tracked-request parser
    - _Requirements: 11.1, 11.3, 11.4, 11.5, 11.7, 11.8, 11.11, 11.12, 11.13, 11.14, 11.15_

  - [x]* 12.3 Write unit tests in `src/components/radio/station-session.test.ts`
    - Fake ports and fake timers covering the session cases listed in the design Testing Strategy (synchronous prime and static in Tune in, blocked autoplay, on-air within the Joining_Bound, lock-on swap, power off/on, offset seek, next item within 500 ms, panel update within 1000 ms, asset error fallback, speech unavailable, dead-air retry, Air_Log failure, sync before program, poll interval, debug jump enabled and disabled)
    - _Requirements: 1.4, 1.5, 1.6, 1.7, 2.4, 2.5, 4.3, 4.4, 4.5, 4.7, 6.10, 7.1, 7.2, 7.3, 7.5, 7.8, 12.1, 12.3, 12.4, 13.2, 13.3_

  - [x]* 12.4 Write unit tests in `src/components/radio/request-slip-controller.test.ts`
    - Catalog load, submit body and header, stored Tracked_Request fetched on load, poll interval and stop at terminal status, not-found clears storage, one submit while in flight, storage that throws
    - _Requirements: 11.1, 11.3, 11.7, 11.8, 11.11, 11.14, 11.15_

  - [x] 12.5 Implement `src/components/radio/browser-ports.ts`
    - `createAudioPort(el)` with synchronous `play()` in `prime` and an in-memory 100 ms silent WAV Blob URL, `loadedmetadata` seek, `NotAllowedError` mapped to `blocked`, other failures to `onError`
    - `createStaticPort()` with one lazy `AudioContext`, looping generated noise buffer → band-pass filter → gain, 40 ms ramps, silent skip without Web Audio
    - `createStorage()` with try/catch over `localStorage`, `createListenerToken(storage)` using `crypto.getRandomValues(new Uint8Array(16))`, and the `speechSynthesis` accessor
    - _Requirements: 1.4, 1.5, 1.7, 7.1, 9.9, 11.4, 15.2_

- [x] 13. Checkpoint - session layer complete
  - Run `npm run check`. Ensure all tests pass, ask the user if questions arise.

- [x] 14. React UI and page wiring
  - [x] 14.1 Add the theme styles to `app/globals.css` and the CSS-match test
    - Define both palettes as custom properties under `[data-theme="evening"]` and `[data-theme="late-night"]` with the exact `PALETTES` hex values; single-column grid below 640 px, `clamp()` sizes, no horizontal scroll from 320 px to 1920 px; 44 px minimum targets; visible `:focus-visible` outline using the accent; `prefers-reduced-motion` disables needle, lamp and static animations
    - Add a case to `src/lib/radio/palette.test.ts` that reads `app/globals.css` and checks its custom-property values equal `PALETTES`
    - _Requirements: 3.9, 10.2, 10.3, 10.5, 14.1, 14.2, 14.3, 14.4_

  - [x] 14.2 Implement `src/components/radio/useStationSession.ts` and `src/components/radio/useRequestSlip.ts`
    - Client hooks that create the browser ports and the session or controller in `useEffect`, subscribe to views, and dispose on unmount; no logic beyond wiring
    - _Requirements: 1.4, 11.1, 11.11_

  - [x] 14.3 Implement the leaf components in `src/components/radio`
    - `TuneInButton.tsx` (calls `session.tuneIn()` directly in `onClick`), `PowerSwitch.tsx` (`aria-pressed`), `TuningDial.tsx` (APG slider attributes, `stepDial` on keys, pointer-capture drag via `dragDial`, "Godwoken Air" scale mark, helper text, "Back to Godwoken Air" button, `data-frequency`, `data-locked`), `OnAirLamp.tsx` (shape plus text, `data-lamp`), `NowPlayingPanel.tsx` (`aria-live="polite"`, "Preview clock" tag when offset ≠ 0, `data-item-type`), `HauntedNotice.tsx` (visible text, "Retune" for `unknown`, `data-condition`), `PreviewClock.tsx` (rendered only when `debugClockEnabled(process.env.NEXT_PUBLIC_DEBUG_CLOCK)`), `RadioErrorBoundary.tsx`
    - Imagery is CSS or inline SVG only; system fonts only
    - _Requirements: 1.2, 2.2, 2.7, 2.8, 2.9, 3.1, 3.8, 3.9, 5.2, 5.3, 5.4, 6.1, 6.9, 6.11, 7.7, 7.9, 8.6, 13.1, 13.3, 13.4, 14.5, 14.7, 15.1_

  - [x] 14.4 Implement `src/components/radio/GhostGuide.tsx`
    - Wisp SVG, step bubble from `guideReducer`, dismiss button, Escape handler, "Ask Wisp" button, active Haunted_Message shown next to Wisp, `pointer-events: none` except on its own buttons, Guide_Seen_Flag through `createStorage`, `data-guide-step`
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.7, 9.8, 9.9_

  - [x] 14.5 Implement `src/components/radio/RequestSlip.tsx`
    - Track picker (title and artist), labelled name and dedication fields with `maxLength` and visible remaining counts, submit disabled in flight, status line from `slipDisplay` with track title and minutes until airing, request Haunted_Messages, catalog retry button, `data-request-status`
    - _Requirements: 11.1, 11.2, 11.6, 11.10, 11.12, 11.13, 11.14, 11.15, 11.16, 14.5, 14.7_

  - [x] 14.6 Implement `src/components/radio/RadioCabinet.tsx` and `src/components/radio/RadioApp.tsx`
    - `RadioCabinet`: CSS/SVG cabinet, speaker grille, late-night show label when the Theme_Flag is true
    - `RadioApp` (`"use client"`): uses the hooks, owns the guide reducer, renders controls in tab order (Power, Tune in, Dial, Back to Godwoken Air, Request slip, Ask Wisp, Preview clock), sets `data-radio-state`, `data-theme`, `data-lamp` on the root, wraps everything in `RadioErrorBoundary` whose Retune remounts the session
    - _Requirements: 1.1, 1.2, 3.9, 7.9, 10.2, 10.3, 10.4, 14.5, 14.7, 15.1_

  - [x] 14.7 Replace `app/page.tsx` with the radio page
    - Server component with `export const dynamic = "force-dynamic"`; computes `programAt(Date.now(), { assignments: [] }, new Set(), ctx)` for the off-air line and initial theme, and renders `<RadioApp initial={...} />` so the cabinet, Dial at 96.6, lamp "OFF AIR", panel and Tune in button are in the initial HTML
    - _Requirements: 1.1, 1.8, 10.1, 12.2_

- [x] 15. Final checkpoint - Ensure all tests pass
  - Run `npm run check` and `npm run build`. Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional example-based unit tests. Property tests (tasks 1.3–1.5, 3.2, 3.3, 5.2, 6.2, 7.2, 8.2, 9.2, 9.3, 10.2), the guard tests (2.2) and the theme contrast test (6.3) are required.
- Each property test uses fast-check with `numRuns >= 100`, sits next to its module as `*.rui-pNN-*.property.test.ts`, and starts with `// Feature: retro-radio-ui, Property N: <title>`.
- All tests run in Node with `npm test`, controllable Station_Time and no network (Req 15.6). No jsdom or other new dependency.
- Visual and layout criteria (Req 1.2, 2.7, 3.8, 3.9, 5.4, 6.11, 8.6, 9.5, 10.2, 10.4, 14.1, 14.2, 14.4, 14.5) are implemented in tasks 14.x and verified later through the `data-` attributes; browser verification tooling is out of scope.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "2.1"] },
    { "id": 1, "tasks": ["1.2", "2.2", "4.1", "7.1", "10.1"] },
    { "id": 2, "tasks": ["1.3", "1.4", "1.5", "3.1", "4.2", "7.2", "8.1", "9.1", "10.2", "10.3"] },
    { "id": 3, "tasks": ["3.2", "3.3", "4.3", "5.1", "6.1", "8.2", "8.3", "9.2", "9.3"] },
    { "id": 4, "tasks": ["5.2", "5.3", "6.2", "6.3"] },
    { "id": 5, "tasks": ["11"] },
    { "id": 6, "tasks": ["12.1", "12.2"] },
    { "id": 7, "tasks": ["12.3", "12.4", "12.5"] },
    { "id": 8, "tasks": ["13"] },
    { "id": 9, "tasks": ["14.1", "14.2"] },
    { "id": 10, "tasks": ["14.3", "14.4", "14.5"] },
    { "id": 11, "tasks": ["14.6"] },
    { "id": 12, "tasks": ["14.7"] },
    { "id": 13, "tasks": ["15"] }
  ]
}
```
