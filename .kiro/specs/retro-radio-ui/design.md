# Design Document

## Overview

This feature replaces the placeholder `app/page.tsx` with the Godwoken Air listener interface: a haunted retro radio cabinet with a tuning dial, an on-air lamp, a now-playing panel, a request slip, a small ghost guide named Wisp, and a late-night look. One large "Tune in" button starts audio inside the listener's gesture, so the station is audible within seconds of opening the page.

The design adds no server logic. It reuses what the earlier specs built:

| Need | Existing code reused |
|---|---|
| Station_Time | `createStationClock` + `createFetchServerTime` (`src/lib/clock`), Time_Source `GET /api/time` |
| What is on air | `scheduleForStationTime`, `resolvePlayback`, `markUnavailable`, `speechUnavailableKey` (`src/lib/scheduler`) |
| Request reads in the program | `applyAirLog` (`src/lib/requests/overlay.ts`) with `GET /api/requests/air-log` |
| DJ text without audio | `createSpeechFallbackPlayer` (`src/components/radio/speech-fallback-player.ts`) |
| Request line | `POST /api/requests`, `GET /api/requests/catalog`, `GET /api/requests/:id` + `x-listener-token`, `REJECT_REASON_TEXT` |
| Bounds | `DEAD_AIR_BOUND_MS`, `STATION_SEED`, Block_Config late-night window, `DISPLAY_NAME_MAX`, `DEDICATION_MAX`, `LISTENER_TOKEN_MIN` |

New code lives in three places:

- `src/lib/radio/**`: the Radio_Model. Pure TypeScript functions and reducers for dial quantization, lock-on, Radio_State, lamp, audio decisions, now-playing text, Theme_Flag, Ghost_Guide steps, Haunted_Messages, request-slip display, debug-clock jump and palette contrast. No React, Next.js or browser globals.
- `src/components/radio/**`: the Station_Session controller (plain TypeScript with injected ports, so it runs under Vitest in Node), thin browser adapters for audio, static and storage, a React hook, and the React components.
- `app/page.tsx`, `app/globals.css`: the page shell and the evening and late-night themes as CSS custom properties.

No new env var, dependency, paid service, media file or host-specific code is added. `NEXT_PUBLIC_DEBUG_CLOCK` already exists in `.env.example` with value `false` (Req 13.5).

### Research findings that shape the design

- **Autoplay.** Chrome and Firefox allow media playback after the page has received a user activation; Safari on iOS additionally expects `play()` on a media element to be called inside the gesture, and an element that started in a gesture can then change `src` and keep playing. Web Audio needs `AudioContext.resume()` inside a gesture. Sources: [MDN Autoplay guide](https://developer.mozilla.org/en-US/docs/Web/Media/Autoplay_guide), [Chrome autoplay policy](https://developer.chrome.com/blog/autoplay), [WebKit iOS media policies](https://webkit.org/blog/6784/new-video-policies-for-ios/). Design consequence: the Tune in handler synchronously calls `audioElement.play()` on one long-lived `<audio>` element and `audioContext.resume()`, before any `await`. All later program audio goes through that same element.
- **Decoding whole tracks in Web Audio** costs about 85 MB of float samples for a 4-minute stereo 44.1 kHz track, too much for phones. Program audio therefore uses the media element (streams and seeks natively); Web Audio is used only for generated static.
- **Slider accessibility.** The [WAI-ARIA APG slider pattern](https://www.w3.org/WAI/ARIA/apg/patterns/slider/) defines `role="slider"`, `aria-valuemin/max/now/valuetext`, and the key map Arrow keys (one step), Page Up/Down (larger step), Home/End (bounds). Requirement 3 matches it, so the Dial follows the pattern exactly.
- **Contrast.** WCAG 2.x relative luminance and contrast ratio ([WCAG 2.2, contrast minimum](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)) are simple formulas, so the theme palettes are checked by a unit test instead of by eye (Req 10.5, 14.3).
- **Floating-point dial.** `0.1` is not exact in binary floating point (`96.6 + 0.1 - 0.1 !== 96.6` in some cases). The Radio_Model stores the Dial as an integer number of tenths of a MHz (`875` to `1080`) and converts to MHz only for display and ARIA values. This makes the dial-bounds and step round-trip properties exact.

### Key design decisions

1. **One `<audio>` element, primed in the gesture.** If the current Now_Playing item has an asset, the gesture handler sets that `src` and calls `play()`. If not (speech fallback, silence, clock not yet synced), it plays a 100 ms silent WAV generated in memory as a Blob URL. This is browser-generated sound, like Static_Noise, so it needs no License_Manifest row and no file under `public/audio/` (Req 15.2).
2. **Static is generated, not shipped.** A 2-second white-noise `AudioBuffer`, band-pass filtered and looped through a `GainNode`, filled from `Math.random()` at runtime (Req 15.2). Start and stop are gain ramps of 40 ms, well inside the 300 ms switch budget.
3. **Model decides, session applies.** Every UI and audio decision is a pure function of a small snapshot (`SessionSnapshot`). The Station_Session reads the clock and ports, builds the snapshot every tick (250 ms), asks the Radio_Model what should be happening, and applies the difference. This keeps all properties testable in Node and keeps the controller thin.
4. **Content is imported as JSON on the client.** The client imports the same committed JSON the Request_API uses (`content/licenses.json`, `content/schedule/*.json`, `content/dj-segments/manifest.json`, persona display names) so it computes the same Schedule as every other listener and the server (Req 12.2). A small `src/lib/radio/content.ts` mirrors `app/api/requests/_lib/content.ts` but loads only what the client needs; persona display names are read from the persona files, not hardcoded.
5. **Server-rendered first frame.** `app/page.tsx` is a server component with `dynamic = "force-dynamic"`. It renders the cabinet, Dial at 96.6, lamp "OFF AIR", Now_Playing_Panel and Tune in button in the initial HTML, and fills the "what is on air now" line from the server's own `Date.now()`, which is the Time_Source (Req 1.1, 1.8). The client hydrates and recomputes after the first clock sync.
6. **Theme by `data-theme` attribute.** The root cabinet element carries `data-theme="evening" | "late-night"`; `globals.css` defines both palettes as custom properties. Switching is one attribute change, well under 1000 ms (Req 10.3).

## Architecture

```mermaid
flowchart TB
  subgraph Server["Next.js server (existing routes)"]
    T["GET /api/time"]
    AL["GET /api/requests/air-log"]
    CAT["GET /api/requests/catalog"]
    SUB["POST /api/requests"]
    ST["GET /api/requests/:id"]
  end

  subgraph Page["app/page.tsx (server component, first frame)"]
  end

  subgraph UI["src/components/radio (client)"]
    HOOK["useStationSession (React hook)"]
    SS["Station_Session controller (.ts, injected ports)"]
    PORTS["browser-ports.ts: AudioPort, StaticPort, StoragePort, timers"]
    SFP["Speech_Fallback_Player (existing)"]
    COMP["RadioCabinet, TuningDial, OnAirLamp, NowPlayingPanel, RequestSlip, GhostGuide, HauntedNotice, PreviewClock, RadioErrorBoundary"]
    RS["useRequestSlip (React hook)"]
  end

  subgraph Model["src/lib/radio (pure)"]
    DIAL["dial.ts"]
    STATE["radio-state.ts"]
    NP["now-playing-text.ts"]
    THEME["theme.ts + palette.ts"]
    GUIDE["guide.ts"]
    MSG["haunted-messages.ts"]
    SLIP["request-slip.ts"]
    DBG["debug-clock.ts"]
    PLAN["program.ts"]
    CONTENT["content.ts"]
  end

  subgraph Existing["Existing pure modules"]
    CLK["src/lib/clock"]
    SCH["src/lib/scheduler"]
    OVL["src/lib/requests/overlay.ts"]
    RR["src/lib/requests/reject-reason.ts"]
  end

  Page --> COMP
  COMP --> HOOK --> SS
  COMP --> RS
  SS --> PORTS
  SS --> SFP
  SS --> CLK
  SS --> PLAN
  SS --> STATE
  SS --> DBG
  PLAN --> SCH
  PLAN --> OVL
  PLAN --> CONTENT
  COMP --> NP & THEME & GUIDE & MSG & DIAL
  RS --> SLIP --> RR
  CLK -. fetch .-> T
  SS -. fetch .-> AL
  RS -. fetch .-> CAT & SUB & ST
```

### Layering rules

- `src/lib/radio/**` imports only `src/lib/clock`, `src/lib/scheduler`, `src/lib/requests` (types, `reject-reason`, `overlay`, `constants`), `src/lib/licenses`, `src/lib/dj/types` and committed JSON under `content/`. It never imports React, Next.js, `window`, `document`, `localStorage`, `fetch`, `crypto` or `Audio` (Req 15.3). The structure guard already used for other `src/lib` modules covers it.
- `src/components/radio/**` and `app/page.tsx` never import `src/lib/providers` (Req 12.5, 15.4). The only network calls are to the five existing same-origin routes.
- Station_Session is plain TypeScript that receives ports (`AudioPort`, `StaticPort`, `SpeechFallbackPlayer`, `StationClock`, `fetchJson`, `setTimer`, `deviceNow`). Only `browser-ports.ts` touches `HTMLAudioElement`, `AudioContext`, `speechSynthesis`, `localStorage` and `crypto.getRandomValues`.

### Tick loop

```mermaid
sequenceDiagram
  participant L as Listener
  participant UI as React UI
  participant SS as Station_Session
  participant M as Radio_Model
  participant A as AudioPort / StaticPort
  participant S as Speech_Fallback_Player

  Note over SS: page load: clock.sync(), fetch air-log, start 250 ms tick (no audio)
  L->>UI: press Tune in
  UI->>SS: tuneIn() (same handler, no await before play)
  SS->>A: static.start(); audio.prime(src or silent blob)
  A-->>SS: play() resolves or rejects (NotAllowedError → audio-blocked, state off)
  loop every 250 ms and at item end
    SS->>M: programAt(stationNow, airLog, unavailable)
    M-->>SS: NowPlaying
    SS->>M: deriveRadioState(snapshot), audioDecision(...)
    M-->>SS: RadioState, {stationAudio, staticNoise}
    SS->>A: load/seek/play/stop, static start/stop
    SS->>S: update(nowPlaying, stationNow)
    SS-->>UI: emit SessionView
  end
  A-->>SS: error event on asset → markUnavailable(path), resolve again
  S-->>SS: onUnavailable(key) → markUnavailable(key), resolve again
```

Timing budgets come from the requirements: dial switch ≤ 300 ms (Req 2.4, 2.5, 4.3), next item ≤ 500 ms (Req 4.7), panel and theme updates ≤ 1000 ms (Req 6.10, 10.3, 13.2). The 250 ms tick plus an exact one-shot timer at the current item's `endMs` meets all of them. Dial changes and power changes apply immediately in their event handler instead of waiting for the tick.

### Station_Time in the browser

`stationNow() = clock.now() + debugOffsetMs` (Req 12.4). `debugOffsetMs` is always `0` unless `NEXT_PUBLIC_DEBUG_CLOCK === "true"` at build time (Req 13.3). Converting a station instant to a timer delay uses `stationMs - stationNow()`; the device clock is never read directly by the session except through the injected `deviceNow` the clock already uses. The session calls `clock.sync()` once at page load (Req 12.1), every 300 s while healthy, every 30 s while `degraded`, and on `visibilitychange` to visible.

## Components and Interfaces

### Radio_Model (`src/lib/radio`)

#### `constants.ts`

```ts
export const DIAL_MIN_TENTHS = 875;            // 87.5 MHz
export const DIAL_MAX_TENTHS = 1080;           // 108.0 MHz
export const DIAL_STEP_TENTHS = 1;             // 0.1 MHz
export const DIAL_PAGE_TENTHS = 10;            // 1.0 MHz (Req 3.4)
export const STATION_FREQUENCY_TENTHS = 966;   // 96.6 MHz
export const LOCK_ON_HALF_WIDTH_TENTHS = 2;    // ±0.2 MHz
// MHz views for display and ARIA: DIAL_MIN_MHZ = 87.5, DIAL_MAX_MHZ = 108.0, DIAL_STEP_MHZ = 0.1,
// STATION_FREQUENCY_MHZ = 96.6, LOCK_ON_HALF_WIDTH_MHZ = 0.2 (derived as tenths / 10).

export const JOINING_BOUND_MS = 5000;
export const DRIFT_TOLERANCE_MS = 1000;
export const SWITCH_BUDGET_MS = 300;           // documented budget for Req 1.5, 2.4, 2.5, 4.3
export const TICK_MS = 250;
export const AIR_LOG_POLL_MS = 20_000;         // ≤ 30000 (Req 12.3)
export const REQUEST_STATUS_POLL_MS = 10_000;  // ≤ 15000 (Req 11.7)
export const DEAD_AIR_RETRY_MS = 5000;         // Req 7.5
export const CLOCK_RESYNC_MS = 300_000;
export const CLOCK_RESYNC_DEGRADED_MS = 30_000;
export const DEBUG_JUMP_LEAD_MS = 30_000;      // Req 13.1
export const HAUNTED_MESSAGE_MAX = 160;        // Req 8.3
export const GUIDE_STEP_MAX = 140;             // Req 9.6
export const STATION_DISPLAY_NAME = "Godwoken Air";
```

#### `dial.ts`

```ts
export type Tenths = number;               // integer in [DIAL_MIN_TENTHS, DIAL_MAX_TENTHS]
export type DialKey = "ArrowUp" | "ArrowRight" | "ArrowDown" | "ArrowLeft" | "PageUp" | "PageDown" | "Home" | "End";

export function quantizeMhz(mhz: number): Tenths;          // round to nearest tenth, clamp; NaN → station frequency
export function clampTenths(t: number): Tenths;             // integer + clamp
export function stepDial(t: Tenths, key: DialKey): Tenths;  // Req 3.2 to 3.5, clamped
export function dragDial(start: Tenths, deltaPx: number, pxPerTenth: number): Tenths; // Req 2.2, proportional
export function isLockedOn(t: Tenths): boolean;             // |t - 966| <= 2 (Req 2.3)
export function formatFrequency(t: Tenths): string;         // "96.6 MHz" (one decimal, Req 2.2)
export function dialValueText(t: Tenths): string;           // "96.6 MHz, Godwoken Air" | "92.1 MHz, static" (Req 3.1)
export function isDialKey(key: string): key is DialKey;
```

`dragDial` maps horizontal pointer movement (or rotation angle converted to pixels by the component) to tenths with `Math.round(deltaPx / pxPerTenth)`, then clamps. The component uses Pointer Events with `setPointerCapture`, so mouse, pen and touch share one path (Req 2.2).

#### `radio-state.ts`

```ts
export type RadioState = "off" | "static" | "joining" | "on-air" | "dead-air";

export interface SessionSnapshot {
  sessionActive: boolean;            // Tuned_In_Session
  dial: Tenths;
  nowMs: number;                     // device-monotonic ms used for bounds (performance.now based)
  lockedSinceMs?: number;            // when the dial entered the Lock_On_Range in this session
  audible: boolean;                  // station element playing, or speech speaking, right now
  lastAudibleMs?: number;            // last instant audible was true since lockedSinceMs
}

export function stationOutputActive(s: SessionSnapshot): boolean;
export function deriveRadioState(s: SessionSnapshot): RadioState;
export function audioDecision(s: SessionSnapshot): { stationAudio: boolean; staticNoise: boolean };
export function lampOf(state: RadioState): { lit: boolean; label: "ON AIR" | "OFF AIR" | "TUNING…" };
```

Rules:

- `stationOutputActive = audible || (lastAudibleMs !== undefined && nowMs - lastAudibleMs <= DEAD_AIR_BOUND_MS)`. The grace window covers a `silence` item of at most `DEAD_AIR_BOUND_MS` after audible audio and the short `src` swap between items, as the Station_Output_Active definition allows. Past it, output is inactive (Req 5.5).
- `deriveRadioState`:
  - `!sessionActive` → `off`
  - `!isLockedOn(dial)` → `static`
  - `stationOutputActive` → `on-air`
  - `lastAudibleMs === undefined && nowMs - lockedSinceMs <= JOINING_BOUND_MS` → `joining`
  - otherwise → `dead-air`
- `audioDecision`: `stationAudio = sessionActive && isLockedOn(dial)` (Req 4.1); `staticNoise = sessionActive && (!stationAudio || state ∈ {joining, dead-air})` (Req 4.2, 7.4).
- `lampOf`: lit iff `on-air`; label "ON AIR" when lit, "TUNING…" for `joining`, otherwise "OFF AIR" (Req 5.1 to 5.3).

`nowMs` is a monotonic device reading (`performance.now()`), used only to measure local bounds (joining, dead air). It never decides what is on air.

#### `program.ts`

```ts
export interface ProgramContext {
  base: BaseScheduleInputs;      // from content.ts, seed STATION_SEED
  overlay: OverlayContext;       // licenses, blockConfig, playlist
  resolve: ResolveContext;       // licenses, blockConfig
}

/** On_Air_Schedule at t: scheduleForStationTime(t).schedule with applyAirLog(airLog). */
export function onAirSchedule(t: EpochMs, airLog: AirLog, ctx: ProgramContext): Schedule;
/** Now_Playing at t, plus the previous item for "fading out" text. Never throws. */
export function programAt(t: EpochMs, airLog: AirLog, unavailable: ReadonlySet<string>, ctx: ProgramContext):
  { nowPlaying: NowPlaying; previous?: ScheduleItem };
```

`programAt` calls `resolvePlayback(onAirSchedule(t, ...), t, unavailable, ctx.resolve)`. `previous` is the last non-`silence` item of the On_Air_Schedule whose `endMs <= nowPlaying.item.startMs`, used only for the silence text (Req 6.8). The overlay result is memoised per `(schedule object, airLog object)` so a 250 ms tick does not re-splice.

#### `now-playing-text.ts`

```ts
export interface NowPlayingText {
  primary: string;          // e.g. "Lanterns at Dusk — The Hollow Choir"
  secondary?: string;       // e.g. request-read text, or block line
}
export interface TextContext {
  personaNames: Readonly<Record<string, string>>;   // personaId → displayName from content/personas
}
export const JOINING_TEXT = "Joining the broadcast…";
export const UNKNOWN_TRACK_TEXT = "A record from the station library";
export const STATION_BREAK_TEXT = "Godwoken Air, station break";

export function itemText(item: ScheduleItem, ctx: TextContext): NowPlayingText;
export function nowPlayingText(
  state: RadioState,
  np: NowPlaying | undefined,
  previous: ScheduleItem | undefined,
  ctx: TextContext,
): NowPlayingText;
export function offAirLine(np: NowPlaying | undefined, ctx: TextContext): string; // Req 1.8
```

`itemText` rules (Req 6.3 to 6.8):

| Item | primary | secondary |
|---|---|---|
| `music` with title and artist | `${title} — ${artist}` | — |
| `music` missing title or artist | title or "A record from the station library", plus ` — ${artist}` only when artist is present | — |
| `dj` | `${displayName} on the mic` (display name from `personaNames[personaId]`, or "Your host" when unknown) | `speechText` when `segmentId` starts with `request-` (request read, Req 6.6) |
| `ident`, `bed` | "Godwoken Air, station break" | — |
| `silence` | `itemText(previous).primary + " fading out"`, or "Godwoken Air fading out" when no previous | — |

`nowPlayingText` returns `JOINING_TEXT` for `joining` (Req 6.9), the Haunted_Message for `empty-frequency` in `static` (Req 2.9), and `itemText(np.item)` for `on-air` and `dead-air` (the panel stays honest about what the program is while the radio retries). For `off` it returns the `offAirLine`, "Now on Godwoken Air: The Night Clerk, late-night" style text naming the Program_Block and Persona (Req 1.8). Titles and artists are taken only from the Schedule_Item, which the scheduler copied from the License_Manifest; the model never invents text. A final `sanitize` step drops any text that looks like a file path, id, or millisecond value (Req 6.12): such fields are never used as sources, and the sanitizer is a belt-and-braces check that the property test exercises.

#### `theme.ts` and `palette.ts`

```ts
export type ThemeName = "evening" | "late-night";
export function themeFlag(np: NowPlaying | undefined, firstSyncDone: boolean): boolean; // Req 10.1, 10.6
export function themeName(flag: boolean): ThemeName;
export const LATE_NIGHT_LABEL = "After Dark with The Night Clerk"; // built from persona display name, Req 10.4

// palette.ts
export interface Palette { background: string; surface: string; text: string; mutedText: string; accent: string; outline: string; lampOn: string; lampOff: string; }
export const PALETTES: Readonly<Record<ThemeName, Palette>>;
export function contrastRatio(fgHex: string, bgHex: string): number; // WCAG 2.x formula
```

`themeFlag = firstSyncDone && np?.item.blockId === "late-night"`. The block comes from the Schedule_Item, so the theme follows the program including the late-night overrun item (Req 10.1). `firstSyncDone` is true after the first `clock.sync()` settles, success or degraded (Req 10.6). `globals.css` uses the same hex values as `PALETTES`; a unit test reads both and checks they match, so the contrast test covers the shipped CSS.

The late-night label is derived from the persona display name in `content/personas/late-night-host.json`, so renaming the persona updates the label.

#### `haunted-messages.ts` (Haunted_Message_Catalog)

```ts
export type HauntedCode =
  | "audio-blocked" | "empty-frequency" | "dead-air" | "no-legal-audio" | "clock-degraded"
  | "request-network" | "request-retry-later" | "request-not-found" | "unknown";
export const HAUNTED_CODES: readonly HauntedCode[];
export interface HauntedMessage { code: HauntedCode; opening: string; plain: string; }
export const HAUNTED_MESSAGES: Readonly<Record<HauntedCode, HauntedMessage>>;
export function hauntedMessage(code: HauntedCode): HauntedMessage;   // total over HauntedCode
export function hauntedText(code: HauntedCode): string;              // `${opening} ${plain}`
/** Highest-priority active condition for the shared notice. */
export function activeCondition(flags: ConditionFlags): HauntedCode | undefined;
```

The full catalogue text is in Error Handling below. `activeCondition` orders conditions `unknown` > `audio-blocked` > `no-legal-audio` > `dead-air` > `empty-frequency` > `clock-degraded`; request conditions are shown inside the Request_Slip, not in the shared notice. `clock-degraded` is a separate non-blocking line that can show alongside another message (Req 7.7).

#### `guide.ts` (Ghost_Guide reducer)

```ts
export type GuideStep = "tune-in" | "dial" | "request";
export const GUIDE_ORDER: readonly GuideStep[] = ["tune-in", "dial", "request"];
export const GUIDE_TEXT: Readonly<Record<GuideStep, string>>;
export type GuideEvent =
  | { type: "load"; seen: boolean }
  | { type: "tuned-in" } | { type: "dial-moved" } | { type: "request-submitted" }
  | { type: "dismiss" } | { type: "escape" } | { type: "ask-wisp" };
export interface GuideState { step?: GuideStep; seen: boolean; }
export function guideReducer(s: GuideState, e: GuideEvent): { state: GuideState; persistSeen: boolean };
```

- `load{seen:false}` → `step = "tune-in"`; `load{seen:true}` → no step (Req 9.1).
- An action event advances only when it matches the current step: `tuned-in` on `tune-in` → `dial`; `dial-moved` on `dial` → `request`; `request-submitted` on `request` → hidden, `seen = true`, `persistSeen` (Req 9.2, 9.3). Non-matching events change nothing.
- `dismiss` or `escape` while a step is shown → hidden, `seen = true`, `persistSeen` (Req 9.4).
- `ask-wisp` → `step = "tune-in"` regardless of `seen` (Req 9.7).
- When `seen` is true and no `ask-wisp` happened, action events never produce a step (Req 9.10).

Guide texts (each ≤ 140 characters, Req 9.6):

- `tune-in`: "Psst, I'm Wisp. Press Tune in and the station will find you. I promise it only haunts a little."
- `dial`: "Turn the dial, or use the arrow keys. Static means nobody's home. The lamp glows when you land on Godwoken Air."
- `request`: "Got a song in mind? Fill in a request slip and send it. The host may read your name on air."

The component that stores the flag wraps `localStorage` in try/catch. When storage throws or is missing, `load{seen:false}` is dispatched on every page load and `persistSeen` is ignored (Req 9.9).

#### `request-slip.ts`

```ts
export type SlipResponse =
  | { kind: "submitted"; status: "queued"; requestId: string }
  | { kind: "submitted"; status: "rejected"; reason: RejectReason; requestId?: string }
  | { kind: "status"; status: RequestStatus; reason?: RejectReason; airedMs?: number; trackTitle: string; utcMs?: number }
  | { kind: "retry-later" } | { kind: "not-found" } | { kind: "network" };

/** Parse an untrusted fetch outcome into a SlipResponse. Unknown shapes → { kind: "network" }. */
export function parseSubmitResponse(httpStatus: number, body: unknown): SlipResponse;
export function parseStatusResponse(httpStatus: number, body: unknown): SlipResponse;

export interface SlipDisplay {
  status?: RequestStatus;
  reason?: RejectReason;
  statusText?: string;           // "On the request board" | "Coming up" | "Read on air" | "Sent back"
  reasonText?: string;           // REJECT_REASON_TEXT[reason]
  trackTitle?: string;
  minutesUntil?: number;         // scheduled only
  message?: HauntedCode;         // request-network | request-retry-later | request-not-found
  keepForm: boolean;             // true for network and retry-later (Req 11.12, 11.13)
  clearTracked: boolean;         // true for not-found (Req 11.14)
  poll: boolean;                 // true iff status ∈ {queued, scheduled} (Req 11.7, 11.8)
}
export function slipDisplay(prev: SlipDisplay | undefined, r: SlipResponse, stationNowMs: number): SlipDisplay;
export function minutesUntil(airedMs: number, stationNowMs: number): number; // max(0, ceil(Δ / 60000))
export const SLIP_STATUS_TEXT: Readonly<Record<RequestStatus, string>>;

export function encodeListenerToken(bytes: Uint8Array): string;   // base64url, 16 bytes → 22 chars
export function isStoredTokenValid(t: unknown): t is string;      // LISTENER_TOKEN_MIN..MAX, no whitespace
export function remaining(value: string, max: number): number;    // code points left (Req 11.2)
```

`slipDisplay` copies `status` and `reason` from the response unchanged (Req 11.9). `reasonText` is `REJECT_REASON_TEXT[reason]`; the Request_API returns the same vocabulary text (`reasonText`) for the same code, so the slip shows the API's text without re-wording it (Req 11.6). For network and retry-later responses, `status` and `reason` keep the previous display so a tracked request is not forgotten, and `message` names the condition. `minutesUntil` uses Station_Time (Req 11.10); 0 is shown as "any moment now".

#### `debug-clock.ts`

```ts
export function debugClockEnabled(flag: string | undefined): boolean;   // flag === "true"
export function nextLateNightStart(t: EpochMs, blockConfig: BlockConfig): EpochMs;  // via resolveBlockIntervals
export function jumpOffset(stationNowMs: EpochMs, blockConfig: BlockConfig): number; // nextStart - 30000 - now
```

`nextLateNightStart` walks `resolveBlockIntervals` for today and tomorrow and returns the first `late-night` interval start strictly after `t + DEBUG_JUMP_LEAD_MS`, so a jump always lands before the hand-off. With `debugClockEnabled` false, the session ignores the function and keeps offset 0.

#### `content.ts`

Imports `content/licenses.json`, `content/schedule/playlist.json`, `content/schedule/block-config.json`, `content/dj-segments/manifest.json` and both persona files, parses them with the existing `parseLicenseManifest`, `parsePlaylist`, `parseBlockConfig`, `parseSegmentManifest`, `indexManifest` and `parsePersona`, and returns `{ program: ProgramContext, personaNames }`. JSON import keeps the module free of `fs` and browser APIs and gives the client and server the same inputs.

### Station_Session (`src/components/radio/station-session.ts`)

```ts
export interface AudioPort {
  /** Called synchronously inside the gesture. Plays src, or a silent blob when src is undefined. */
  prime(src: string | undefined): Promise<void>;     // rejects with { blocked: true } on NotAllowedError
  load(src: string, offsetMs: number): void;          // set src, seek on loadedmetadata, play
  seek(offsetMs: number): void;
  stop(): void;
  positionMs(): number | undefined;
  isAudible(): boolean;                               // !paused && !ended && readyState >= HAVE_FUTURE_DATA
  onError(cb: (src: string) => void): void;           // load or decode failure
}
export interface StaticPort { resumeInGesture(): void; start(): void; stop(): void; }
export interface SessionDeps {
  clock: StationClock;
  audio: AudioPort;
  noise: StaticPort;
  speech: SpeechFallbackPlayer;    // created with onUnavailable → session.markUnavailable
  speaking: () => boolean;         // speechSynthesis.speaking
  fetchAirLog: () => Promise<AirLog>;
  program: ProgramContext;
  monotonicNow: () => number;
  setTimer: (ms: number, fn: () => void) => () => void;
  debugEnabled: boolean;
}
export interface SessionView {
  radioState: RadioState;
  lamp: ReturnType<typeof lampOf>;
  dial: Tenths;
  nowPlaying?: NowPlaying;
  previous?: ScheduleItem;
  themeFlag: boolean;
  clockDegraded: boolean;
  firstSyncDone: boolean;
  debugOffsetMs: number;
  condition?: HauntedCode;
  stationNowMs: number;
}
export interface StationSession {
  start(): void;                         // page load: sync, poll air-log, tick (no audio)
  tuneIn(): void;                        // Tune_In_Button and Power on (Req 1.4, 4.4)
  powerOff(): void;                      // Req 4.3
  setDial(t: Tenths): void;              // applies lock-on change immediately (Req 2.4, 2.5)
  jumpToLateNight(): void; resetDebugClock(): void;   // no-ops unless debugEnabled (Req 13)
  retune(): void;                        // powerOff + clear unavailable-free state + tuneIn (Req 7.9)
  subscribe(fn: (v: SessionView) => void): () => void;
  dispose(): void;
}
export function createStationSession(deps: SessionDeps): StationSession;
```

Behaviour:

- **`start`** calls `clock.sync()` first (Req 12.1), then marks `firstSyncDone`, fetches the Air_Log and schedules polling every `AIR_LOG_POLL_MS` (Req 12.3). A failed fetch keeps the last Air_Log silently (Req 7.8). The tick runs from page load so the off-state panel and the theme are live before Tune in.
- **`tuneIn`** must not `await` before audio calls. It sets `sessionActive`, sets the dial to the station frequency when called from the Tune_In_Button (Req 1.4) or keeps the current dial for Power on (Req 4.4), calls `noise.resumeInGesture()` and `noise.start()` (Req 1.5), resolves the current Now_Playing with the clock as it is now, and calls `audio.prime(asset src or undefined)`. If `prime` rejects with `blocked`, the session goes back to `off` with condition `audio-blocked` (Req 1.7). Otherwise the next tick seeks to the exact offset.
- **Tick** (every `TICK_MS`, and at the one-shot timer set for `nowPlaying.item.endMs`):
  1. `t = clock.now() + debugOffsetMs`; `programAt(t, airLog, unavailable)`.
  2. If the item id changed and `stationAudio` is true: for an item with `assetFile` and status `ok` or `fallback`, `audio.load("/" + path-without-public-prefix, offsetMs)` (Req 4.5, 4.7); for `speech-fallback` stop the element; for `silence` stop the element.
  3. If the item is unchanged and `positionMs` differs from `offsetMs` by more than `DRIFT_TOLERANCE_MS`, `audio.seek(offsetMs)` (Req 4.6).
  4. `speech.update(np, t)` when `stationAudio`, else `speech.update` with an `off` placeholder so it stops (Req 2.5, 7.2).
  5. Update `audible = audio.isAudible() || speaking()`, `lastAudibleMs`, derive Radio_State, apply `audioDecision` (start or stop static; stop the element when `stationAudio` is false, Req 2.6).
  6. In `dead-air`, retry the current item at most every `DEAD_AIR_RETRY_MS` by calling `audio.load` again (Req 7.5).
  7. Emit `SessionView`.
- **Asset failure**: `audio.onError(src)` maps the URL back to the manifest path, `unavailable = markUnavailable(unavailable, path)`, and runs a tick immediately so the resolver's Fallback_Item starts within the Dead_Air_Bound (Req 7.1). The speech player's `onUnavailable(key)` does the same with the speech key (Req 7.3).
- **`setDial`** quantizes, records `lockedSinceMs` on entering the Lock_On_Range and clears `lastAudibleMs`, then runs a tick immediately so static and program audio swap within `SWITCH_BUDGET_MS` (Req 2.4, 2.5).
- **`powerOff`** stops element, speech and static synchronously and sets `sessionActive = false` (Req 4.3).
- The session never calls an LLM or TTS provider and never reads the device clock for Station_Time (Req 12.4, 12.5).

Asset URLs: manifest paths are `public/audio/...`; the browser URL is the same path without `public`, for example `/audio/music/x.mp3`. `assetUrl(path)` and its inverse live in `src/lib/radio/program.ts` and only accept paths under `public/audio/`.

### Browser adapters (`src/components/radio/browser-ports.ts`)

- `createAudioPort(el: HTMLAudioElement)`: `prime` calls `el.play()` synchronously; for `undefined` it uses a Blob URL of a 100 ms silent 8 kHz mono PCM WAV built in memory. `load` sets `src`, waits for `loadedmetadata`, sets `currentTime = offsetMs / 1000` (clamped to duration), plays. `error` and `play()` rejections other than `NotAllowedError` call `onError`.
- `createStaticPort()`: lazily creates one `AudioContext`; `resumeInGesture` calls `resume()`; `start` connects a looping noise buffer → band-pass `BiquadFilterNode` → `GainNode` and ramps gain to 0.08 in 40 ms; `stop` ramps to 0 in 40 ms. If Web Audio is missing, static is silently skipped (the program audio still plays).
- `createStorage()`: `get/set` over `localStorage` with try/catch, returning `undefined` when storage is unavailable (Req 9.9).
- `createListenerToken(storage)`: returns the stored token when `isStoredTokenValid`, otherwise `encodeListenerToken(crypto.getRandomValues(new Uint8Array(16)))` and stores it (Req 11.4). 16 bytes = 128 bits.
- `synth`: `window.speechSynthesis` or `undefined`, passed to the existing `createSpeechFallbackPlayer`.

### React layer (`src/components/radio`)

| Component | Responsibility | Key attributes |
|---|---|---|
| `RadioApp.tsx` (`"use client"`) | Creates ports and session in `useEffect`, owns guide reducer, wraps children in `RadioErrorBoundary` | root `data-radio-state`, `data-theme`, `data-lamp` (Req 14.7) |
| `RadioCabinet.tsx` | CSS/SVG cabinet, speaker grille, late-night label (Req 10.4, 15.1) | `data-theme` |
| `TuneInButton.tsx` | Largest control, "Tune in"; calls `session.tuneIn()` directly in `onClick` (Req 1.2, 1.4) | |
| `PowerSwitch.tsx` | Toggle button `aria-pressed`, label "Power" | |
| `TuningDial.tsx` | `role="slider"`, `aria-label="Tuning dial"`, `aria-valuemin=87.5`, `aria-valuemax=108`, `aria-valuenow`, `aria-valuetext=dialValueText`; `onKeyDown` → `stepDial`; pointer drag → `dragDial`; scale mark "Godwoken Air" at 96.6; helper text "Arrow keys tune by 0.1 MHz. Page Up and Page Down by 1 MHz. Home and End jump to the ends."; "Back to Godwoken Air" button (Req 2.7, 2.8, 3.1 to 3.8) | `data-frequency`, `data-locked` |
| `OnAirLamp.tsx` | Lamp shape (filled circle with glow when lit, hollow ring when not) plus text label (Req 5.2 to 5.4) | `data-lamp="on" \| "off" \| "tuning"` |
| `NowPlayingPanel.tsx` | `aria-live="polite"` region with primary and secondary lines; "Preview clock" tag when offset ≠ 0 (Req 6.11, 13.4) | `data-item-type` |
| `HauntedNotice.tsx` | Visible message text next to the Wisp figure; "Retune" button for `unknown` (Req 7.9, 8.6, 9.8) | `data-condition` |
| `GhostGuide.tsx` | Wisp SVG, step bubble, dismiss button, "Ask Wisp" button, Escape handler; bubble uses `position: absolute` and `pointer-events: none` except on its own buttons so it never blocks controls (Req 9.5) | `data-guide-step` |
| `RequestSlip.tsx` + `useRequestSlip.ts` | Catalog picker, name and dedication fields with `maxLength` and remaining counts, submit disabled while in flight, status line, status polling (Req 11) | `data-request-status` |
| `PreviewClock.tsx` | Rendered only when `debugClockEnabled(process.env.NEXT_PUBLIC_DEBUG_CLOCK)`; "Jump to late night" and "Reset clock" buttons (Req 13.1, 13.3) | |
| `RadioErrorBoundary.tsx` | Class error boundary; renders the `unknown` Haunted_Message and "Retune" which remounts the session (Req 7.9) | |

Tab order follows DOM order: Power, Tune in, Dial, Back to Godwoken Air, Request slip fields, submit, Ask Wisp, Preview clock. Every control uses a visible `:focus-visible` outline of at least 3:1 contrast (Req 3.9, 14.3). All pointer targets have `min-width` and `min-height` of 44 px (Req 14.2). Layout is a single CSS grid that stacks to one column below 640 px and uses `max-width: 100%` with `clamp()` sizes, so nothing scrolls horizontally from 320 px to 1920 px (Req 14.1). `@media (prefers-reduced-motion: reduce)` turns off needle transitions, lamp flicker and the static shimmer animation (Req 14.4).

### Page (`app/page.tsx`)

Server component, `export const dynamic = "force-dynamic"`. It computes `programAt(Date.now(), { assignments: [] }, new Set(), ctx)` on the server to render the off-air line and initial theme, then renders `<RadioApp initial={...} />`. `RadioApp` is server-rendered too, so the cabinet, Dial, lamp, panel and Tune in button are in the initial HTML (Req 1.1). The server's `Date.now()` is the Time_Source itself, so this does not violate the shared-clock rule. No host-specific API is used.

## Data Models

```ts
// Dial (integer tenths of a MHz)
type Tenths = number; // 875..1080

// Radio state
type RadioState = "off" | "static" | "joining" | "on-air" | "dead-air";
interface SessionSnapshot { sessionActive: boolean; dial: Tenths; nowMs: number; lockedSinceMs?: number; audible: boolean; lastAudibleMs?: number; }
interface Lamp { lit: boolean; label: "ON AIR" | "OFF AIR" | "TUNING…"; }
interface AudioDecision { stationAudio: boolean; staticNoise: boolean; }

// Program (existing types reused: Schedule, ScheduleItem, NowPlaying, AirLog, BlockConfig)
interface ProgramAt { nowPlaying: NowPlaying; previous?: ScheduleItem; }

// Text
interface NowPlayingText { primary: string; secondary?: string; }

// Messages
type HauntedCode = "audio-blocked" | "empty-frequency" | "dead-air" | "no-legal-audio" | "clock-degraded"
  | "request-network" | "request-retry-later" | "request-not-found" | "unknown";
interface HauntedMessage { code: HauntedCode; opening: string; plain: string; }

// Guide
type GuideStep = "tune-in" | "dial" | "request";
interface GuideState { step?: GuideStep; seen: boolean; }

// Request slip
interface TrackedRequest { requestId: string; status: RequestStatus; reason?: RejectReason; trackTitle?: string; airedMs?: number; }
interface SlipDisplay { status?: RequestStatus; reason?: RejectReason; statusText?: string; reasonText?: string; trackTitle?: string;
  minutesUntil?: number; message?: HauntedCode; keepForm: boolean; clearTracked: boolean; poll: boolean; }
```

### Browser storage keys

| Key | Value | Written when |
|---|---|---|
| `godwoken-air:listener-token` | base64url string, 22 chars (128 bits) | first time a token is needed (Req 11.4) |
| `godwoken-air:tracked-request` | JSON `TrackedRequest` (no token, no name, no dedication) | after a `queued` submit and on each status update (Req 11.5, 11.11) |
| `godwoken-air:guide-seen` | `"1"` | guide completed or dismissed (Req 9.3, 9.4) |

The tracked-request record stores only the Request_Id and display fields returned by the API, so no free text the listener typed is kept beyond the form. Values read from storage are untrusted: the token is checked with `isStoredTokenValid`, the tracked request with a small shape parser that drops the record on any mismatch.

### API payloads consumed (existing, unchanged)

| Route | Success body | Other outcomes |
|---|---|---|
| `GET /api/time` | `{ utcMs }` | `Date` header fallback (existing `createFetchServerTime`) |
| `GET /api/requests/air-log` | `{ utcMs, assignments: AirAssignment[] }` | 503 `retry_later` → keep last Air_Log |
| `GET /api/requests/catalog` | `{ tracks: { file, title, artist, blockId }[] }` | failure → slip shows `request-network` |
| `POST /api/requests` | 201 `{ requestId, status: "queued" }` | 422/429 `{ status: "rejected", reason, reasonText, requestId? }`; 503 `retry_later` |
| `GET /api/requests/:id` | 200 `{ requestId, status, reason?, reasonText?, track: { title, artist }, airedMs?, utcMs }` | 404 `not_found`; 503 `retry_later` |

The submit body is `{ trackFile, displayName, dedication, listenerToken }` (Req 11.3); the status call sends `x-listener-token`.

### Theme palettes

| Token | Evening | Late-night |
|---|---|---|
| background | `#1b120c` (dark walnut) | `#07090d` (near black) |
| surface | `#2c1d12` | `#0f1620` |
| text | `#f4e6cf` | `#d7e3e8` |
| mutedText | `#cdb79a` | `#9fb3bd` |
| accent (dial needle, focus outline) | `#ffb347` | `#7fe0c4` |
| lampOn | `#ff5a36` | `#7fe0c4` |
| lampOff | `#5a4636` | `#2a3a44` |

All text tokens are checked against `background` and `surface` at ≥ 4.5:1 and accent and outline at ≥ 3:1 by unit test; if a value fails, the palette is adjusted, not the test.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

All properties target the pure Radio_Model in `src/lib/radio`. Generators build `SessionSnapshot`s, integer dial values (including out-of-range and non-integer raw inputs), key sequences, On_Air_Schedules from the existing scheduler arbitraries (`src/lib/scheduler/testing/arbitraries.ts`) and Air_Logs from `src/lib/requests/testing/arbitraries.ts`, guide event sequences, and Request_API responses (well-formed and malformed). Property numbering is local to this spec and prefixed `RUI-` in test file names to avoid clashing with earlier specs.

During reflection, several criteria were merged: no-audio-while-off (1.3), no-station-audio-on-empty-frequency (2.6) and static during joining/dead-air (7.4) all follow from the audio-decision property; lamp labels (5.2, 5.3) and the dead-air bound on output (5.5) are part of the lamp property; every now-playing rule (1.8, 2.9, 6.3 to 6.9, 6.12, 12.2) is one honest now-playing property with a reference oracle; all request-slip rules are one request echo property.

### Property 1: Dial–audio coupling

*For any* `SessionSnapshot` s, `audioDecision(s).stationAudio` is true if and only if `s.sessionActive` and `isLockedOn(s.dial)`; and `audioDecision(s).staticNoise` is true if and only if `s.sessionActive` and (`stationAudio` is false or `deriveRadioState(s)` is `joining` or `dead-air`). In particular, when `sessionActive` is false both decisions are false.

**Validates: Requirements 1.3, 1.5, 2.6, 4.1, 4.2, 7.4**

### Property 2: Lamp matches state

*For any* `SessionSnapshot` s, with `r = deriveRadioState(s)`: `lampOf(r).lit` is true if and only if `r` is `on-air`; the label is "ON AIR" when lit, "TUNING…" when `r` is `joining`, and "OFF AIR" otherwise; and whenever `s.audible` is false and `s.lastAudibleMs` is defined with `s.nowMs - s.lastAudibleMs > DEAD_AIR_BOUND_MS`, `r` is not `on-air`. Also `r` is `joining` only while `s.nowMs - s.lockedSinceMs <= JOINING_BOUND_MS`.

**Validates: Requirements 5.1, 5.2, 5.3, 5.5, 6.9**

### Property 3: Honest now-playing

*For any* base Schedule inputs, Air_Log, unavailable set, Station_Time T and Radio_State r: `programAt(T, ...)` returns the same `NowPlaying` as `resolvePlayback(applyAirLog(scheduleForStationTime(T).schedule, airLog), T, ...)` (oracle), and `nowPlayingText(r, np, previous, ctx)` equals the reference text table applied to that item: title and artist from the item for `music` (with "A record from the station library" for a missing title and no artist when missing), "<display name> on the mic" for `dj` plus the stored `speechText` for request-read items, "Godwoken Air, station break" for `ident` and `bed`, the previous item's text plus " fading out" for `silence`, "Joining the broadcast…" for `joining`, the `empty-frequency` Haunted_Message for `static`, and a line naming the Program_Block and Persona display name for `off`. The returned text never contains the item id, the asset path, a `public/` or `.wav`/`.mp3` path fragment, the error code, or a run of four or more digits that is not part of a title or artist from the item.

**Validates: Requirements 1.8, 2.9, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.12, 12.2, 14.6**

### Property 4: Request echo

*For any* HTTP status and response body sent to `parseSubmitResponse` or `parseStatusResponse`, and any previous `SlipDisplay` and Station_Time, `slipDisplay(prev, response, now)` satisfies: for `submitted` and `status` responses, `display.status` equals the response status and `display.reason` equals the response Reject_Reason; `statusText` equals `SLIP_STATUS_TEXT[status]`; `reasonText` equals `REJECT_REASON_TEXT[reason]` exactly when a reason is present; `poll` is true if and only if status is `queued` or `scheduled`; `minutesUntil` equals `max(0, ceil((airedMs - now) / 60000))` exactly when status is `scheduled`; for `network` and `retry-later` responses, status and reason equal `prev`'s, `keepForm` is true, and `message` is `request-network` or `request-retry-later`; for `not-found`, `clearTracked` is true and `message` is `request-not-found`. Any body that does not match the documented route shapes parses to `network`, never to an invented status or reason.

**Validates: Requirements 11.5, 11.6, 11.7, 11.8, 11.9, 11.10, 11.12, 11.13, 11.14, 11.16**

### Property 5: Late-night theme bound

*For any* On_Air_Schedule, Station_Time T and boolean `firstSyncDone`, `themeFlag(programAt(T).nowPlaying, firstSyncDone)` is true if and only if `firstSyncDone` is true and the `blockId` of the Schedule_Item the Playback_Resolver returns at T is `late-night`.

**Validates: Requirements 10.1, 10.6**

### Property 6: Dial bounds

*For any* starting value (any finite or non-finite number passed through `quantizeMhz` or `clampTenths`) and any sequence of `DialKey`s and drag deltas applied with `stepDial` and `dragDial`, every intermediate and final value is an integer in `[DIAL_MIN_TENTHS, DIAL_MAX_TENTHS]`; each step equals the reference `clamp(t + delta(key))` with delta +1 for Arrow Up/Right, −1 for Arrow Down/Left, ±10 for Page Up/Down, and Home/End giving the bounds; and each drag equals `clamp(start + round(deltaPx / pxPerTenth))`.

**Validates: Requirements 2.1, 2.2, 3.2, 3.3, 3.4, 3.5, 3.7**

### Property 7: Step round-trip

*For any* dial value t with `DIAL_MIN_TENTHS < t < DIAL_MAX_TENTHS`, and either up key and either down key, `stepDial(stepDial(t, up), down) === t`.

**Validates: Requirements 3.6**

### Property 8: Lock-on and value text

*For any* integer dial value t in range, `isLockedOn(t)` is true if and only if `|t − STATION_FREQUENCY_TENTHS| <= LOCK_ON_HALF_WIDTH_TENTHS`; `formatFrequency(t)` matches `/^\d{2,3}\.\d MHz$/` and parses back to `t / 10`; and `dialValueText(t)` contains `formatFrequency(t)` and contains "Godwoken Air" if and only if `isLockedOn(t)`.

**Validates: Requirements 2.2, 2.3, 3.1**

### Property 9: Guide order

*For any* initial `seen` value and any sequence of `GuideEvent`s folded through `guideReducer`, the sequence of distinct visible steps between two `ask-wisp` events (or from load) is a prefix of `tune-in`, `dial`, `request` with no repetition; a step advances only on its matching action event; `dismiss`, `escape` and `request-submitted` on `request` hide the guide and set `seen` with `persistSeen` true; and after `seen` becomes true no step is visible until the next `ask-wisp`, which always shows `tune-in`.

**Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.7, 9.10**

### Property 10: Message coverage

*For any* `HauntedCode` c in `HAUNTED_CODES`, `hauntedMessage(c)` returns a message with `code === c`, a non-empty `opening` and a non-empty `plain` sentence ending in a full stop, `hauntedText(c).length <= HAUNTED_MESSAGE_MAX`, and the text contains no URL (`://` or `www.`), no file path fragment (`/audio/`, `public/`, `.json`, `.wav`, `.mp3`), no three-digit HTTP status code, no stack-trace marker (`at ` followed by `(`, `Error:`), and no Banned_Term from `content/personas/banned-terms.json` (case-insensitive word match).

**Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.5**

### Property 11: Listener token shape

*For any* 16-byte array b, `encodeListenerToken(b)` is a 22-character base64url string accepted by `isStoredTokenValid` and within `LISTENER_TOKEN_MIN..LISTENER_TOKEN_MAX`, and for any two different byte arrays the tokens differ (injective encoding, so all 128 bits are kept).

**Validates: Requirements 11.4**

### Property 12: Debug jump lands before the late-night start

*For any* Station_Time t and the committed Block_Config (and generated late-night windows from the scheduler arbitraries), `s = nextLateNightStart(t, blockConfig)` is the start of a `late-night` interval from `resolveBlockIntervals`, `s > t + DEBUG_JUMP_LEAD_MS`, no other `late-night` interval starts in `(t + DEBUG_JUMP_LEAD_MS, s)`, and `t + jumpOffset(t, blockConfig) === s − DEBUG_JUMP_LEAD_MS`.

**Validates: Requirements 13.1, 13.2**

## Error Handling

### Haunted_Message_Catalog

Every listener-visible failure maps to one condition code. Each message has a spooky opening and a plain sentence that names the cause and the next action (Req 8.2). All are under 160 characters (Req 8.3) and contain no ids, paths, codes, URLs, brands or Banned_Terms (Req 8.4).

| Code | Trigger | Opening | Plain sentence |
|---|---|---|---|
| `audio-blocked` | `prime()` rejects with `NotAllowedError` (Req 1.7) | The speaker is holding its breath. | Your browser kept the sound off. Press Tune in again to let it out. |
| `empty-frequency` | Radio_State `static` (Req 2.9) | Only the wind lives on this frequency. | Nothing broadcasts here. Turn the dial back, or press Back to Godwoken Air. |
| `dead-air` | Radio_State `dead-air` (Req 7.5) | Something swallowed the signal. | The station went quiet on this radio. It is trying again by itself every few seconds. |
| `no-legal-audio` | resolver status `no-legal-audio` (Req 7.6) | The record shelf is bare for a moment. | No playable record is ready, so the station holds still. The next item will try soon. |
| `clock-degraded` | `clock.degraded` true (Req 7.7) | The station clock lost its tick. | Your radio is keeping its own time and may run a little early or late. It will resync on its own. |
| `request-network` | submit, status or catalog fetch throws or returns an unparseable body (Req 11.12) | Your slip blew away in the night wind. | It did not reach the station. Check your connection and send it again. |
| `request-retry-later` | Request_API 503 `retry_later` (Req 11.13) | The request board is crowded with ghosts. | The line is busy for a moment. Your slip is still here, so send it again shortly. |
| `request-not-found` | status route 404 `not_found` (Req 11.14) | That slip has vanished from the board. | The station no longer has this request. Fill in a new slip if you like. |
| `unknown` | React error boundary or unexpected exception in the session (Req 7.9) | Something rattled loose inside the cabinet. | The radio hit a fault it did not expect. Press Retune to start it again. |

The Ghost_Guide shows the active message next to Wisp (Req 9.8). Request messages appear inside the Request_Slip status line. All messages are visible text; the Wisp icon and colours are decoration (Req 8.6).

### Failure behaviour

| Failure | Handling | Listener sees |
|---|---|---|
| Autoplay refused | Session returns to `off`, static stops, Tune in stays (Req 1.7) | `audio-blocked` |
| Time_Source unreachable | Existing clock retries, then `degraded`; session keeps ticking on device-plus-zero offset and resyncs every 30 s | `clock-degraded` notice, non-blocking |
| Asset 404 or decode error | `markUnavailable(path)`, immediate re-resolve, Fallback_Item starts within `DEAD_AIR_BOUND_MS` (Req 7.1) | Panel shows the fallback item; nothing else |
| Speech unavailable | Speech_Fallback_Player reports key; `markUnavailable(key)`, re-resolve (Req 7.3) | Fallback ident or bed text |
| Nothing legal to play | Bounded silence from resolver with static under it (Req 7.4, 7.6) | `no-legal-audio` |
| Output silent past bound | State `dead-air`, static on, retry `audio.load` every 5 s (Req 7.5) | `dead-air` |
| Air_Log fetch fails or 503 | Keep last Air_Log, retry at next poll, no message (Req 7.8) | Nothing |
| Catalog fetch fails | Picker shows an empty list with a retry button | `request-network` |
| Submit or status network error | Form values kept, tracked request kept (Req 11.12) | `request-network` |
| Request_API 503 | Same, with retry message (Req 11.13) | `request-retry-later` |
| Status 404 | Tracked request cleared from storage (Req 11.14) | `request-not-found` |
| `localStorage` throws | Guide shows every load; token is kept in memory for the page; tracked request not restored (Req 9.9) | Nothing |
| `speechSynthesis` missing | Existing player reports unavailable; resolver falls back to ident/bed | Nothing beyond the fallback text |
| Web Audio missing | Static skipped; program audio still plays | Nothing |
| Render exception | `RadioErrorBoundary` renders the notice with Retune, which remounts `RadioApp` and creates a new session (Req 7.9) | `unknown` |

Untrusted inputs are parsed at the boundary: API bodies through `parseSubmitResponse`/`parseStatusResponse`, storage values through `isStoredTokenValid` and the tracked-request parser, dial input through `quantizeMhz`/`clampTenths`. Listener text (name, dedication) is sent only to `POST /api/requests`, never inserted as HTML (React escapes it), and never logged.

## Testing Strategy

### Tools

- **Vitest** (`npm test` = `vitest run`, Node environment, existing no-network setup) and **fast-check**, both already in `devDependencies`. No new dependency, no jsdom: every test targets `.ts` modules (the Radio_Model and the port-injected Station_Session), which keeps tests inside the existing `include` globs and Node environment (Req 15.6).
- Station_Time in tests comes from the existing `src/lib/clock/testing.ts` fakes or from plain numbers; timers are injected (`setTimer`) or use `vi.useFakeTimers()`.

### Property-based tests

- Each correctness property is implemented by exactly one fast-check property test, configured with `{ numRuns: 100 }` or more.
- Files sit next to the code as `src/lib/radio/<module>.rui-pNN-<name>.property.test.ts`, for example `radio-state.rui-p01-coupling.property.test.ts`.
- Each test starts with a tag comment: `// Feature: retro-radio-ui, Property 1: Dial–audio coupling`.
- Shared generators go in `src/lib/radio/testing/arbitraries.ts` and reuse the scheduler and requests arbitraries for Schedules and Air_Logs. Property 3 uses a small reference oracle (`src/lib/radio/testing/oracles.ts`) for the text table so the test does not call the code under test to compute the expected value.

| Property | Module | Required by Req 15.5 |
|---|---|---|
| P1 Dial–audio coupling | `radio-state.ts` | dial–audio coupling |
| P2 Lamp matches state | `radio-state.ts` | lamp matches state |
| P3 Honest now-playing | `program.ts`, `now-playing-text.ts` | honest now-playing |
| P4 Request echo | `request-slip.ts` | request echo |
| P5 Late-night theme bound | `theme.ts` | late-night theme bound |
| P6 Dial bounds | `dial.ts` | dial bounds |
| P7 Step round-trip | `dial.ts` | step round-trip |
| P8 Lock-on and value text | `dial.ts` | (supporting) |
| P9 Guide order | `guide.ts` | guide order |
| P10 Message coverage | `haunted-messages.ts` | message coverage |
| P11 Listener token shape | `request-slip.ts` | (supporting) |
| P12 Debug jump | `debug-clock.ts` | (supporting) |

### Example-based unit tests

Kept small; they cover concrete behaviour the properties do not:

- `palette.test.ts`: every text token ≥ 4.5:1 on background and surface, accent and outline ≥ 3:1, in both themes; `globals.css` custom-property values equal `PALETTES` (Req 10.5, 14.3).
- `guide.test.ts`: each `GUIDE_TEXT` ≤ 140 characters (Req 9.6).
- `now-playing-text.test.ts`: one example per item type with the real persona names ("Mara Vell on the mic", "The Night Clerk on the mic").
- `debug-clock.test.ts`: `debugClockEnabled` is true only for `"true"`; `.env.example` contains `NEXT_PUBLIC_DEBUG_CLOCK=false` (Req 13.3, 13.5).
- `program.test.ts`: `assetUrl` maps `public/audio/x.mp3` to `/audio/x.mp3` and rejects paths outside `public/audio/` (Req 15.2); drift helper reseeks only past `DRIFT_TOLERANCE_MS` (Req 4.6).
- `station-session.test.ts` with fake ports and fake timers:
  - Tune in calls `noise.start` and `audio.prime` synchronously, before any awaited promise (Req 1.4, 1.5).
  - `prime` rejecting with `blocked` returns to `off` with `audio-blocked` (Req 1.7).
  - Fake audio that becomes audible makes the state `on-air` before `JOINING_BOUND_MS` (Req 1.6).
  - Entering and leaving the Lock_On_Range swaps static and program audio within one call, and leaving stops speech (Req 2.4, 2.5).
  - Power off stops element, speech and static (Req 4.3); power on keeps the current dial (Req 4.4).
  - Load uses the resolver offset (Req 4.5); the next item loads at `endMs` within 500 ms of fake time (Req 4.7); the panel view changes at a boundary within 1000 ms (Req 6.10).
  - An audio error marks the path unavailable and loads the fallback in the same tick (Req 7.1); a speech `onUnavailable` marks the key (Req 7.2, 7.3).
  - Dead air retries every 5000 ms (Req 7.5); a failing Air_Log fetch keeps the previous Air_Log (Req 7.8).
  - `clock.sync` is awaited before the first `programAt` (Req 12.1); the Air_Log poll interval is ≤ 30000 ms (Req 12.3); Station_Time equals `clock.now() + debugOffset` (Req 12.4); jumps re-resolve within 1000 ms and are ignored when disabled (Req 13.2, 13.3).
- `use-request-slip` logic is split into a plain `request-slip-controller.ts` with injected `fetchJson` and storage; tests cover catalog load (Req 11.1), submit body and header (Req 11.3), stored tracked request on load (Req 11.11), polling interval ≤ 15000 ms and stop at terminal (Req 11.7, 11.8), and single submit while in flight (Req 11.15).

### Guards and smoke checks

- The existing structure guard (`npm run guards`) is extended to cover `src/lib/radio` (no React, Next.js or browser-global imports) and `src/components/radio` plus `app/page.tsx` (no `src/lib/providers` import) (Req 12.5, 15.3, 15.4). The license guard already ensures no unlisted media under `public/audio/` (Req 15.2); this feature adds none.
- Visual and layout criteria (Req 1.2, 2.7, 3.8, 3.9, 5.4, 6.11, 8.6, 9.5, 10.2, 10.4, 14.1, 14.2, 14.4, 14.5) are checked manually and later with Chrome DevTools MCP through the `data-` attributes (Req 14.7). Visual verification tooling is out of scope for this spec.

### Why PBT fits here

The Radio_Model is a set of pure functions over large input spaces (all dial values and key sequences, all snapshots, all schedules and times, all guide event orders, all API bodies). Bugs in these areas are boundary bugs (clamping, lock-on edges, item boundaries, state transitions), which generated inputs find better than a handful of examples. The React components and browser adapters are thin and are covered by example tests on the session controller and by manual or automated browser checks, not by PBT.
