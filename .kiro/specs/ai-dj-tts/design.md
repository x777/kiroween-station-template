# Design Document

## Overview

This feature gives Godwoken Air its hosts. It adds three things on top of the implemented broadcast engine:

1. **Build-time generation.** One npm script, `npm run dj:generate`, turns Persona files, Block_Config, the playlist and the License_Manifest into a deterministic Segment_Plan, asks an `LlmProvider` for copy, validates the copy, voices it with a `TtsProvider`, measures the audio, and writes `content/dj-segments/manifest.json`, the matching `dj` rows in `content/licenses.json`, and a Generation_Report.
2. **Runtime request reads.** A pure `composeRequestRead` builds the spoken text of a listener request from a fixed persona template. No LLM and no TTS run per listener request.
3. **Runtime speech fallback.** A small client-only module speaks stored segment text with the browser `speechSynthesis` API when the Playback_Resolver returns `speech-fallback`, and reports failure so the resolver tiles a legal Fallback_Item instead.

The design reuses, without redefining, the broadcast-engine pieces already in the repo:

| Reused item | Location |
|---|---|
| `SegmentRow`, `SegmentManifest`, `BlockId`, `BlockConfig`, `Playlist`, `ScheduleItem`, `NowPlaying` | `src/lib/scheduler/types.ts` |
| `DJ_SEGMENT_MIN_MS = 8000`, `DJ_SEGMENT_MAX_MS = 45000`, `DEAD_AIR_BOUND_MS = 2000` | `src/lib/scheduler/constants.ts` |
| `isValidSegment`, `chooseSegment`, `findHandOff` (scheduler side of DJ slots) | `src/lib/scheduler/dj-slots.ts` |
| `parseSegmentManifest`, `parseBlockConfig`, `parsePlaylist`, `parseLicenseManifest` | `src/lib/scheduler/load-inputs.ts` |
| `resolveBlockIntervals`, `blockAt`, `utcDateOf` | `src/lib/scheduler/blocks.ts` |
| `hashSeed`, `createRng` (FNV-1a + mulberry32) | `src/lib/scheduler/prng.ts` |
| `resolvePlayback`, `markUnavailable` | `src/lib/scheduler/resolve-playback.ts`, `unavailable.ts` |
| `indexManifest`, `LicenseRow`, `LicenseIndex` | `src/lib/licenses/` |
| Property-test helpers `NUM_RUNS`, `ok` | `src/lib/scheduler/testing/helpers.ts` |

### Decisions confirmed from the requirements

These were flagged during requirements and are fixed here.

1. **Request reads are template-based at runtime (Req 11).** `composeRequestRead` fills a Persona request-read template with the Request_Record display name, dedication, and the License_Manifest title and artist. It makes no LLM or TTS call. The resulting `dj` item carries text only (`speechText`, no `assetFile`), so the existing resolver returns `speech-fallback` and the Speech_Fallback_Player voices it. Rationale: listener text never reaches an LLM, there is no runtime cost or key, and the output is deterministic and checkable by the Copy_Validator. Trade-off: request reads use the browser voice, not the persona's pre-generated voice.
2. **Mock TTS writes no audio (Req 6.7).** `MockTtsProvider` returns `{ kind: "text-only", estimatedMs }`. A mock run produces text-only rows with `assetFile: ""` and Estimated_Duration, which the scheduler already accepts (`hasStoredText`). No fake audio ever lands in `public/audio/dj/`, so the license guard never sees a file without a real generator.
3. **Mentions-list validation (Req 4.2 to 4.4).** The LLM returns plain text. The generator derives `mentions` deterministically as the Allowed_Mentions strings that occur verbatim in the text (`extractMentions`). The Copy_Prompt tells the model to wrap every track title in double quotes, and the validator rejects any double-quoted phrase that is not an Allowed_Mention or the Station name (`unknown-mention`). The validator still checks `mentions ⊆ Allowed_Mentions` and `mention ∈ text` on every script, including scripts not produced by `extractMentions` (fallback lines, request reads, hand-edited rows). Limitation: an invented title that the model leaves unquoted is not detected by string checks. This is mitigated by decision 5 below, which keeps Allowed_Mentions empty for pre-generated segments, and by the Generation_Report for review.
4. **New constants (Req 2.7, 2.8, 7.3, 8.1, Estimated_Duration).** They live in `src/lib/dj/constants.ts`. The segment bounds and dead-air bound are re-exported from `src/lib/scheduler/constants.ts`, not copied.

   | Constant | Value | Used by |
   |---|---|---|
   | `SPEECH_WORDS_PER_MINUTE` | 150 | `estimateDurationMs` (400 ms per word) |
   | `LLM_TIMEOUT_MS` | 20000 | network LlmProviders (Req 2.7) |
   | `LLM_MIN_INTERVAL_MS` | 1000 | generator rate limiter (Req 2.8) |
   | `TTS_TIMEOUT_MS` | 60000 | TtsProviders (Req 8.1) |
   | `LENGTH_RETRY_LIMIT` | 2 | over-length retries (Req 7.3) |
   | `LENGTH_RETRY_WORD_FACTOR` | 0.75 | word-count reduction per retry (Req 7.3) |
   | `MIN_WORDS_FOR_SEGMENT` | 20 | derived: `ceil(DJ_SEGMENT_MIN_MS / 400)` |
   | `MAX_WORDS_FOR_SEGMENT` | 112 | derived: `floor(DJ_SEGMENT_MAX_MS / 400)` |
   | `STATION_NAME` | `"Godwoken Air"` | validator quote allow-list |

5. **Pre-generated `intro` and `back-announce` segments name no tracks by default.** The current scheduler (`chooseSegment`) picks any valid segment for a DJ slot without knowing the adjacent tracks. A pre-generated back-announce that says "that was \"Track A\"" would be false whenever it airs after Track B, which breaks the "names come from the schedule" rule even when Track A is in the catalog. So `buildSegmentPlan` sets Allowed_Mentions to `[]` for pre-generated segments, which satisfies Req 3.2 and 3.3. Track names reach the air through request reads (composed with the actual requested track) and the always-visible now-playing text. The prompt, validator and manifest fields all support non-empty Allowed_Mentions, so named back-announces can be switched on later if the scheduler learns to match segments to adjacent tracks. That change is outside this spec.
6. **Persona_Loader checks two extra bounds** that Req 1.6 implies but does not list: `maxWords` must also be at least `MIN_WORDS_FOR_SEGMENT`, and every Fallback_Line must be at most `maxWords` with an Estimated_Duration inside Segment_Length_Bounds. Without them a Persona could pass Req 1.6 yet never yield an in-bounds text-only segment, and Req 4.9 and 7.5 could not both hold.
7. **Speech failure is reported through the existing unavailable set.** The client adds the key `speech:<itemId>` with `markUnavailable`. `resolvePlayback` gets one additive check: it returns `speech-fallback` only when that key is absent; otherwise it falls through to the existing fallback tiling. This is a small change in broadcast-engine code, with an example test, and it keeps the resolver pure and total.
8. **TypeScript scripts run with `tsx`.** `dj:generate` is `tsx scripts/dj-generate.ts`. `tsx` is a free npm dev dependency that resolves the `@/*` alias from `tsconfig.json`, so the script imports `src/lib/**` directly. Node's built-in type stripping does not resolve path aliases.

### Research findings

- **Cloudflare Workers AI TTS.** `@cf/myshell-ai/melotts` is the free-plan TTS model ([model page](https://developers.cloudflare.com/workers-ai/models/melotts/)). The docs describe MP3 output, but a [community report](https://community.cloudflare.com/t/melotts-high-failure-rate-aierror-3043-and-undocumented-wav-output/952948) says successful calls sometimes return RIFF/WAV and that error 3043 is frequent. The design therefore sniffs the container from the returned bytes instead of trusting the content type, supports both WAV and MP3 in the duration reader, and treats provider errors as ordinary TTS failures (Req 8). Partner models on the same catalog that support cloned voices are excluded by the Voice_Registry (Req 6.6).
- **Piper.** Piper writes WAV, so duration is exact from the header. Each voice has its own model card and dataset license, and several popular voices have restrictive dataset terms. The Voice_Registry records the license per voice, and only voices whose card allows public use get `publicUseAllowed: true`. The LJSpeech-based voice is a likely candidate because the LJ Speech dataset is public domain. The exact voice is checked against its card when the registry row is added, not assumed here.
- **Free-tier LLMs.** Groq, Gemini and Workers AI all rate-limit free use. A fixed 1 request per second limiter (Req 2.8) and a 20 s timeout keep one full plan run (about 15 segments plus retries) well under per-minute limits. All three are called with `fetch` over their REST APIs, so no SDK dependency is added.

## Architecture

```mermaid
flowchart LR
  subgraph content["content/ (committed inputs and outputs)"]
    P[personas/*.json]
    BT[personas/banned-terms.json]
    VR[personas/voices.json]
    BC[schedule/block-config.json]
    PL[schedule/playlist.json]
    LM[licenses.json]
    SM[dj-segments/manifest.json]
    GR[dj-segments/generation-report.json]
    SS[dj-segments/scripts/*.json]
  end

  subgraph script["scripts/dj-generate.ts (Node, build time)"]
    IO[File I/O adapter]
  end

  subgraph dj["src/lib/dj (pure)"]
    PLD[Persona_Loader]
    PLAN[buildSegmentPlan]
    PROMPT[buildCopyPrompt]
    VAL[validateCopy]
    RUN[runGeneration]
    DUR[measureAudioDurationMs]
    CODEC[Segment_Manifest_Codec]
    MERGE[mergeOutputs]
    RRC[composeRequestRead]
    SO[speechStartAt]
  end

  subgraph prov["src/lib/providers"]
    LF[createLlmProvider] --> LP[LlmProvider: cloudflare / groq / gemini / mock]
    TF[createTtsProvider] --> TP[TtsProvider: cloudflare / piper / mock]
  end

  subgraph ui["src/components/radio (client)"]
    SFP[Speech_Fallback_Player]
  end

  P & BT & VR & BC & PL & LM & SM --> IO
  IO --> RUN
  RUN --> PLD & PLAN & PROMPT & VAL & DUR & MERGE
  RUN --> LP & TP
  MERGE --> CODEC
  IO --> SM & LM & GR & SS
  RRC --> VAL
  SFP --> SO
  SFP -- "speech:&lt;itemId&gt; unavailable" --> RES[resolvePlayback]
```

### Layering rules

- `src/lib/dj/**` is pure TypeScript: no React, no Next.js, no browser globals, no `node:fs`, no `node:child_process` (Req 10.6, 12.5). File access, clocks and sleeping are injected as ports by the script.
- `src/lib/providers/llm/types.ts` and `src/lib/providers/tts/types.ts` hold only interfaces. Concrete network providers use the global `fetch`, which exists in Node 20+. `PiperTtsProvider` is the only module that imports `node:child_process`; it is Node-only and never imported by app code.
- `createLlmProvider(env, log)` and `createTtsProvider(env, log)` are the only places that construct concrete providers (Req 2.4, 6.3). The env object is passed in, so tests never touch `process.env`.
- `app/` and `src/components/**` never import `src/lib/providers/**` (Req 12.4). A guard in `npm run guards` checks this by import scan.

### Generation flow (one segment)

```mermaid
sequenceDiagram
  participant G as runGeneration
  participant L as LlmProvider
  participant V as validateCopy
  participant T as TtsProvider
  participant D as measureAudioDurationMs

  G->>G: prompt = buildCopyPrompt(planItem, persona, rules, maxWords)
  G->>G: wait for rate limiter (1 req/s, network only)
  G->>L: generate(prompt) with 20 s timeout
  alt failure / timeout / rate limit
    G->>G: report llm-*; text = fallback line
  else copy returned
    G->>V: validateCopy(copy, prompt)
    alt rejected
      G->>G: report violation codes; text = fallback line
    end
  end
  alt voice not in Voice_Registry with publicUseAllowed
    G->>G: report voice-not-allowed; text-only, estimated duration
  else voice allowed
    G->>T: synthesize(text, voice) with 60 s timeout
    alt failure / timeout / unmeasurable
      G->>G: report tts-*; drop staged bytes; text-only, estimated duration
    else audio bytes
      G->>D: duration from WAV/MP3 bytes
    end
  end
  alt duration > 45000 and retries < 2
    G->>G: maxWords = floor(maxWords * 0.75); repeat from prompt
  end
  opt duration < 8000 and the copy came from the LlmProvider
    G->>G: report too-short; text = fallback line; speak it again (Req 7.6)
  end
  alt duration outside [8000, 45000]
    G->>G: report out-of-bounds; omit row; drop staged audio
  else in bounds
    G->>G: emit row (+ staged audio + license row)
  end
```

### Commit order at the end of a run (Req 9.5)

Audio bytes are staged in memory or in a gitignored `.cache/dj-staging/` directory during the run, never under `public/audio/` before the commit. After every planned segment is processed:

1. Move staged audio to `public/audio/dj/<segmentId>.<wav|mp3>`.
2. Write `content/licenses.json` (new `dj` rows added, rows for removed or omitted segment audio dropped).
3. Write `content/dj-segments/manifest.json`.
4. Write per-segment scripts and `generation-report.json`.
5. Delete audio files of removed or omitted segments (Req 7.4, 9.4).

If the process stops before step 1, `public/audio/`, `licenses.json` and `manifest.json` are unchanged. Steps 1 to 3 are ordered so that at no point does a media file under `public/audio/dj/` lack a license row for longer than one write; the license guard runs after the script, not during it.

## Components and Interfaces

### `src/lib/dj/constants.ts`

Exports the constants in the table above, plus re-exports of `DJ_SEGMENT_MIN_MS`, `DJ_SEGMENT_MAX_MS` and `DEAD_AIR_BOUND_MS` from `../scheduler/constants`.

### `src/lib/dj/words.ts`

```ts
/** Tokens split on whitespace that contain at least one letter or digit. */
export function countWords(text: string): number;
/** ceil(countWords(text) * 60000 / SPEECH_WORDS_PER_MINUTE). 0 for empty text. */
export function estimateDurationMs(text: string): number;
/** Same rule for a word count; used by the Persona_Loader bound checks. */
export function estimateDurationForWords(words: number): number;
```

### `src/lib/dj/persona.ts` (Persona_Loader)

```ts
export type PersonaLoadError = { file: string; field?: string; code: PersonaErrorCode; message: string };
export type PersonaErrorCode =
  | "missing-field" | "wrong-type"                 // Req 1.3
  | "missing-persona"                              // Req 1.4
  | "block-mismatch"                               // Req 1.5
  | "max-words-too-long" | "max-words-too-short"   // Req 1.6, decision 6
  | "fallback-out-of-bounds"                       // decision 6
  | "missing-fallback-kind" | "missing-voice";     // Req 1.2

/** Validate one parsed JSON value. Never throws. */
export function parsePersona(file: string, json: unknown, ttsProvidersInUse: readonly TtsProviderName[]):
  { ok: true; persona: Persona } | { ok: false; errors: PersonaLoadError[] };

/** Cross-checks against Block_Config (Req 1.4, 1.5). Returns all errors, not the first. */
export function checkPersonas(personas: readonly Persona[], blockConfig: BlockConfig): PersonaLoadError[];
```

Required fallback kinds per persona: `intro`, `back-announce`, `station-ident`, plus `hand-off` for a persona that owns the `late-night` block. `request-read` uses the persona `requestRead` templates instead of Fallback_Lines.

### `src/lib/dj/catalog.ts`

```ts
/** Catalog_Tracks for a block: playlist entries of the block whose license row is music, CC0-1.0, allowed. */
export function catalogTracks(blockId: BlockId, playlist: Playlist, licenses: LicenseIndex): CatalogTrack[];
/** Title and artist strings of the given tracks, de-duplicated, sorted. Empty strings removed. */
export function mentionsFor(tracks: readonly CatalogTrack[]): string[];
```

`catalogTracks` uses `licenses.isApproved(file, "music")`, which already enforces CC0-only music.

### `src/lib/dj/segment-plan.ts`

```ts
export const PLAN_COUNTS: Readonly<Record<PlannedKind, number>> = {
  intro: 2, "back-announce": 2, "station-ident": 2, "hand-off": 1,
};
export function segmentIdFor(personaId: string, kind: SegmentKind, index: number): string; // "evening-host-intro-01"
export function buildSegmentPlan(input: {
  personas: readonly Persona[]; blockConfig: BlockConfig; playlist: Playlist; licenses: LicenseIndex; seed: string;
}): SegmentPlanItem[];
```

- For each Block_Config block, the persona is the one Block_Config names (Req 5.3). Plan items are ordered by block order in Block_Config, then kind order `intro, back-announce, station-ident, hand-off`, then index.
- `hand-off` items are planned only for the block `late-night`, with the `late-night-host` persona (Req 3.4, 5.2).
- `allowedMentions` is `[]` for every planned kind (decision 5). The `seed` feeds `createRng("plan", seed)` and selects which persona `styleRules` subset and Fallback_Line index each item uses, so a different seed varies the copy while the same seed reproduces it (Req 5.4).
- Segment ids are `${personaId}-${kind}-${NN}` with `NN` the 1-based index, two digits (Req 5.5). Existing placeholder rows (`placeholder-*`) never collide and are preserved (Req 9.6).

### `src/lib/dj/copy-prompt.ts`

```ts
export function buildCopyPrompt(item: SegmentPlanItem, persona: Persona, rules: ContentRules, maxWords: number): CopyPrompt;
/** Render to provider-neutral system + user strings. Deterministic. */
export function renderPrompt(prompt: CopyPrompt): { system: string; user: string };
```

The rendered prompt contains: the persona card (display name, tone, style rules), the Segment_Kind with a one-line purpose, the Allowed_Mentions as a JSON array (or the sentence "Mention no song titles or artists."), the word limit, the instruction to put any song title in double quotes, and the Content_Rules text from `.kiro/steering/dj-voice.md` (front matter stripped) plus the Banned_Terms summary (Req 3.1). The steering file is read by the script and passed in as a string; `src/lib/dj` does not read files.

### `src/lib/dj/copy-validator.ts` (Copy_Validator)

```ts
export type ViolationCode = "empty" | "too-long" | "unknown-mention" | "mention-not-in-text" | "banned-term" | "disallowed-format";
export type Violation = { code: ViolationCode; detail?: string };
export type ValidationResult =
  | { ok: true; script: { text: string; mentions: string[] } }
  | { ok: false; violations: Violation[] }; // non-empty

/** Normalizes whitespace, derives mentions with extractMentions, then validates. */
export function validateCopy(candidate: string, prompt: CopyPrompt, rules: ContentRules): ValidationResult;
/** Validates text with a caller-supplied mentions list (fallback lines, request reads, stored rows). */
export function validateScript(text: string, mentions: readonly string[], prompt: Pick<CopyPrompt, "allowedMentions" | "maxWords">, rules: ContentRules): ValidationResult;
/** Allowed strings that occur verbatim in text, in order of first occurrence. */
export function extractMentions(text: string, allowed: readonly string[]): string[];
```

Checks, all run so the result lists every violation (Req 4.8):

| Check | Code | Req |
|---|---|---|
| `countWords(text) >= 1` | `empty` | 4.1 |
| `countWords(text) <= maxWords` | `too-long` | 4.1 |
| every mention is an exact Allowed_Mentions string | `unknown-mention` | 4.2 |
| every mention occurs verbatim in text | `mention-not-in-text` | 4.3 |
| every phrase inside `"..."` or `“...”` equals an Allowed_Mention or `STATION_NAME` | `unknown-mention` (detail = phrase) | 4.4 |
| case-insensitive whole-word match of any Banned_Terms term, or match of any Banned_Terms pattern | `banned-term` (detail = entry) | 4.5 |
| URL (`scheme://`, `www.`, bare `name.tld`), email, HTML/XML tag, Markdown link/emphasis/heading/code | `disallowed-format` | 4.6 |

Normalization before checks: trim, collapse whitespace, strip one pair of wrapping quotes that some models add around the whole reply. Normalization never adds words or mentions.

### `src/lib/dj/audio-duration.ts`

```ts
export type AudioFormat = "wav" | "mp3";
export function sniffAudioFormat(bytes: Uint8Array): AudioFormat | undefined;
/** Duration rounded to a whole millisecond (Req 7.1). undefined for unknown or corrupt data. */
export function measureAudioDurationMs(bytes: Uint8Array): number | undefined;
```

- WAV: walk RIFF chunks, read `fmt ` (byte rate) and `data` size; duration = `dataSize * 1000 / byteRate`.
- MP3: skip an ID3v2 tag, use a Xing/Info or VBRI frame count when present, otherwise walk MPEG frame headers and sum `samplesPerFrame / sampleRate`.
- `undefined` becomes the Generation_Report code `tts-unmeasurable` and is handled as a TTS failure (Req 8.1).

### `src/lib/dj/generate.ts` (core of Segment_Generator)

```ts
export interface GenerationPorts {
  llm: LlmProvider;
  tts: TtsProvider;
  sleep(ms: number): Promise<void>;
  now(): number;                      // for the rate limiter only; never affects output
  log(line: string): void;
}
export interface GenerationInput {
  plan: readonly SegmentPlanItem[];
  personas: readonly Persona[];
  rules: ContentRules;
  voices: VoiceRegistry;
  existing: DjSegmentManifest;        // current manifest, for Req 9.6
  licenses: LicenseManifest;          // current license manifest
  today: string;                      // YYYY-MM-DD for dateAdded
}
export interface GenerationOutput {
  manifest: DjSegmentManifest;
  licenses: LicenseManifest;
  stagedAudio: { file: string; bytes: Uint8Array }[];
  filesToDelete: string[];
  scripts: SegmentScript[];
  report: GenerationReport;
}
export function runGeneration(input: GenerationInput, ports: GenerationPorts): Promise<GenerationOutput>;
```

`runGeneration` does no file I/O. It is deterministic given the input and provider outputs; `now` and `sleep` affect only pacing. Rate limiting applies only when `llm.network === true`. Each plan item is processed in sequence by the flow above.

Row building per outcome:

| Outcome | `assetFile` | `durationMs` | License row | Report codes |
|---|---|---|---|---|
| audio measured, in bounds | `public/audio/dj/<id>.<ext>` | Measured_Duration | added (Req 9.3) | none, or LLM/validator codes |
| text-only (mock TTS, voice not allowed, TTS failure), estimate in bounds | `""` | Estimated_Duration | none | `voice-not-allowed` / `tts-*` |
| LLM copy below min, Fallback_Line in bounds | as for the Fallback_Line's speech | duration of the Fallback_Line | as above | `too-short` + the copy's duration (Req 7.6) |
| out of bounds after retries and the too-short replacement | row omitted | n/a | removed if one existed | `out-of-bounds` + duration |

### `src/lib/dj/merge.ts`

```ts
/** New rows replace rows with the same segmentId; rows outside the plan stay unchanged (Req 5.5, 9.6). */
export function mergeManifest(existing: DjSegmentManifest, planIds: ReadonlySet<string>, produced: readonly DjSegmentRow[]): DjSegmentManifest;
/** Adds/replaces dj rows for produced audio; drops rows for audio of omitted or replaced segments (Req 9.3, 9.4). */
export function mergeLicenses(existing: LicenseManifest, add: readonly LicenseRow[], removeFiles: ReadonlySet<string>): LicenseManifest;
```

A planned segment whose previous row had audio, and whose new row is text-only or omitted, puts the old file in `filesToDelete` and its license row in `removeFiles`.

### `src/lib/dj/manifest-codec.ts` (Segment_Manifest_Codec)

```ts
export class SegmentManifestParseError extends Error { rowIndex?: number; field?: string }
export function parseDjSegmentManifest(json: string): DjSegmentManifest;   // throws SegmentManifestParseError
export function serializeDjSegmentManifest(m: DjSegmentManifest): string;  // rows sorted by segmentId, 2-space indent, trailing newline
```

The codec accepts and preserves the optional `mentions` and `generator` fields and rejects them when present with the wrong type (Req 9.2, 9.7). The base fields use the same rules as the scheduler's `parseSegmentManifest`, which keeps ignoring the optional fields (Req 9.2). Error messages name `segments[<i>].<field>`.

### `src/lib/dj/request-read.ts` (Request_Read_Composer)

```ts
export type RequestReadError = "track-not-in-catalog" | "too-long" | "copy-rejected" | "no-persona";
export function composeRequestRead(input: {
  request: RequestRecord; slotStartMs: number; personas: readonly Persona[];
  blockConfig: BlockConfig; playlist: Playlist; licenses: LicenseIndex; rules: ContentRules;
}): { ok: true; read: RequestRead } | { ok: false; error: RequestReadError };
```

Steps:

1. Block = `blockAt(slotStartMs, resolveBlockIntervals(utcDateOf(slotStartMs), blockConfig))`; persona = Block_Config persona of that block (Req 11.2). No persona file means `no-persona`.
2. The track must be a Catalog_Track of that block, else `track-not-in-catalog` (Req 11.3). Title and artist come from the license row only.
3. Template choice: `requestRead.withDedication[i]` if the dedication is non-empty, else `requestRead.withoutDedication[i]`, with `i = hashSeed(requestId) mod length` (Req 11.7). Placeholders: `{name}`, `{dedication}`, `{title}`, `{artist}`. `{title}` is always rendered inside double quotes.
4. Listener strings are inserted with double quotes and angle brackets removed and whitespace collapsed, so they cannot open an unknown quoted phrase or markup.
5. If `estimateDurationMs(text) > DJ_SEGMENT_MAX_MS`, recompose without dedication; still too long gives `too-long` (Req 11.4).
6. If below `DJ_SEGMENT_MIN_MS`, append `requestRead.closingLine` (Req 11.5). Persona_Loader guarantees the shortest template plus closing line reaches the minimum.
7. Run `validateScript` with mentions `[title, artist]` filtered to those present, Allowed_Mentions `[title, artist]`, and `maxWords = MAX_WORDS_FOR_SEGMENT`. Failure gives `copy-rejected` (for example a dedication that passed moderation but contains a Banned_Term).

`RequestRead` = `{ requestId, segmentId: "request-<requestId>", personaId, blockId, kind: "request-read", text, mentions, durationMs }`, with `durationMs = estimateDurationMs(text)`. The requests spec turns it into a `dj` `ScheduleItem` with `speechText = text` and no `assetFile` (Req 11.8). This module does not import any provider.

### `src/lib/dj/speech-offset.ts`

```ts
/** Index into text of the sentence start whose estimated start time is nearest offsetMs (Req 10.1). */
export function speechStartAt(text: string, offsetMs: number, slotDurationMs: number): number;
```

Sentences split on `.`, `!`, `?` followed by whitespace. Each sentence's start time is its first word index times `slotDurationMs / countWords(text)`. Ties go to the earlier sentence. Offset `<= 0` returns 0.

### `src/components/radio/speech-fallback-player.ts` (Speech_Fallback_Player, client only)

```ts
export interface SpeechFallbackPlayer {
  /** Called whenever NowPlaying changes. */
  update(np: NowPlaying, stationNowMs: number): void;
  dispose(): void;
}
export function createSpeechFallbackPlayer(opts: {
  synth: SpeechSynthesis | undefined;            // window.speechSynthesis, injected
  onUnavailable(key: string): void;              // caller does markUnavailable(set, key)
  scheduleAt(ms: number, fn: () => void): () => void; // station-clock timer, injected
}): SpeechFallbackPlayer;
export const speechUnavailableKey = (itemId: string) => `speech:${itemId}`; // exported from src/lib/scheduler/unavailable.ts
```

- On `speech-fallback`: cancel any current utterance, slice text from `speechStartAt`, pick the first voice whose `lang` starts with `en` (else leave the default) (Req 10.4), speak, and schedule `cancel()` at the item's `endMs` (Req 10.2).
- `synth` undefined, or the utterance `error` event: call `onUnavailable(speechUnavailableKey(item.id))` (Req 10.3). The next resolve returns a tiled Fallback_Item.
- The now-playing component shows `np.speechText` while status is `speech-fallback` (Req 10.5). That rendering belongs to the retro-UI spec; this spec only requires the text to be present on `NowPlaying`, which the resolver already does.

### Change to `resolvePlayback` (broadcast-engine code)

```ts
if (item.type === "dj" && hasText(item.speechText) && !isUnavailable(speechUnavailableKey(item.id))) {
  return nowPlaying(item, t, "speech-fallback", { speechText: item.speechText });
}
```

Additive. Existing properties P13 and P14 still hold; one new example test covers the `speech:` key.

### Providers: `src/lib/providers/llm`

```ts
export type LlmProviderName = "cloudflare" | "groq" | "gemini" | "mock";
export type LlmResult = { ok: true; text: string } | { ok: false; code: "llm-timeout" | "llm-rate-limited" | "llm-error"; detail?: string };
export interface LlmProvider {
  readonly name: LlmProviderName;
  readonly network: boolean;
  generate(prompt: CopyPrompt, signal: AbortSignal): Promise<LlmResult>;
}
export function createLlmProvider(env: Readonly<Record<string, string | undefined>>, log: (msg: string) => void): LlmProvider;
```

| `LLM_PROVIDER` | Required env | Endpoint (REST via `fetch`) |
|---|---|---|
| `cloudflare` | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_LLM_MODEL` | Workers AI `ai/run/<model>` |
| `groq` | `GROQ_API_KEY`, `GROQ_MODEL` | OpenAI-compatible chat completions |
| `gemini` | `GEMINI_API_KEY`, `GEMINI_MODEL` | `generateContent` |
| `mock` or unset or unknown | none | none |

- Unset or unknown value: mock plus a warning naming the received value (Req 2.2). Missing variable: mock plus a warning naming the variable, never its value (Req 2.3).
- HTTP 429 maps to `llm-rate-limited`; abort after `LLM_TIMEOUT_MS` maps to `llm-timeout`; anything else non-2xx or unparsable maps to `llm-error` (Req 2.7). Error details never include request headers.
- All variables already exist in `.env.example`; none uses `NEXT_PUBLIC_` (Req 12.1, 12.2).

**Mock_LlmProvider** (Req 2.5, 2.6). Builds copy only from the prompt: picks sentences from a fixed, brand-free phrase bank keyed by `(kind, hashSeed(renderPrompt(prompt).user))`, names the station, adds each Allowed_Mention in double quotes when the list is non-empty, and stops adding sentences between `MIN_WORDS_FOR_SEGMENT` and `prompt.maxWords` words. The phrase bank contains no quote characters, URLs, markup or Banned_Terms, which is checked by a unit test. When `prompt.maxWords < MIN_WORDS_FOR_SEGMENT`, it returns the shortest text that fits `maxWords`; the segment is then omitted as below minimum by the normal rules.

### Providers: `src/lib/providers/tts`

```ts
export type TtsProviderName = "cloudflare" | "piper" | "mock";
export type TtsResult =
  | { ok: true; kind: "audio"; bytes: Uint8Array }
  | { ok: true; kind: "text-only"; estimatedMs: number }
  | { ok: false; code: "tts-timeout" | "tts-error"; detail?: string };
export interface TtsProvider {
  readonly name: TtsProviderName;
  synthesize(text: string, voiceId: string, signal: AbortSignal): Promise<TtsResult>;
}
export function createTtsProvider(env: Readonly<Record<string, string | undefined>>, log: (msg: string) => void,
  probe: { fileExists(path: string): boolean }): TtsProvider;
```

| `TTS_PROVIDER` | Required | Notes |
|---|---|---|
| `cloudflare` | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_TTS_MODEL` | returns MP3 or WAV bytes; format sniffed |
| `piper` | `PIPER_BIN` (file exists), `PIPER_VOICE_MODEL` (file exists) | spawns the binary with text on stdin, WAV to stdout |
| `mock` or unset or unknown | none | `text-only` with `estimateDurationMs(text)` (Req 6.7) |

Fallback to mock with a warning naming the cause follows the LLM rule (Req 6.2). `PiperTtsProvider` kills the child process on abort (Req 8.1). Providers return bytes only; `runGeneration` stages them and deletes nothing on disk itself, so a failed call never leaves a partial file under `public/audio/` (Req 8.2).

### Script: `scripts/dj-generate.ts`

Run with `npm run dj:generate [-- --seed <text>]`, default seed `"godwoken"`. Responsibilities, all I/O:

1. Load `.env` / `.env.local` with Node's `process.loadEnvFile` when the files exist (no `dotenv` dependency).
2. Read inputs, parse with the existing scheduler parsers, the codec and `parsePersona`; stop with a non-zero exit and the error list if `checkPersonas` reports errors.
3. Build providers with the factories, build the plan, call `runGeneration` with real `sleep` and `Date.now`.
4. Commit outputs in the order given in Architecture.
5. Print counts: with audio, text-only, omitted, failures (Req 8.3).

The script works fully with no keys (mock LLM, mock TTS) (Req 12.3). `package.json` gains `"dj:generate": "tsx scripts/dj-generate.ts"` and the `tsx` dev dependency.

## Data Models

### Persona file: `content/personas/<personaId>.json`

```ts
export interface Persona {
  personaId: string;                          // "evening-host"
  blockId: BlockId;                           // "evening"
  displayName: string;                        // fictional, e.g. "Mara Vell"
  tone: string;
  styleRules: string[];                       // non-empty
  maxWords: number;                           // integer, 20..112 (Req 1.6, decision 6)
  fallbackLines: Partial<Record<PlannedKind, string[]>>; // each required kind has >= 1 line (Req 1.2)
  requestRead: {
    withDedication: string[];                 // >= 1, contains {name} {title} {artist} {dedication}
    withoutDedication: string[];              // >= 1, contains {name} {title} {artist}
    closingLine: string;
  };
  voices: Partial<Record<Exclude<TtsProviderName, "mock">, string>>; // voice id per provider in use
}
export type SegmentKind = "intro" | "back-announce" | "request-read" | "hand-off" | "station-ident";
export type PlannedKind = Exclude<SegmentKind, "request-read">;
```

Example (shape only; final copy is written in the content task under `dj-voice.md` rules):

```json
{
  "personaId": "late-night-host",
  "blockId": "late-night",
  "displayName": "The Night Clerk",
  "tone": "Quiet, a little uncanny, kind.",
  "styleRules": ["Short sentences.", "No gore, no threats.", "Speak to one listener."],
  "maxWords": 80,
  "fallbackLines": {
    "intro": ["..."], "back-announce": ["..."], "station-ident": ["..."], "hand-off": ["..."]
  },
  "requestRead": {
    "withDedication": ["A note came in from {name}. They say: {dedication}. Here is {title} by {artist}."],
    "withoutDedication": ["{name} left a request on the line tonight. Here is {title} by {artist}."],
    "closingLine": "Keep the lamp low. This is Godwoken Air, and the night is still listening."
  },
  "voices": { "piper": "<voice id from voices.json>", "cloudflare": "<voice id from voices.json>" }
}
```

`{title}` is rendered as `"Title"` with quotes by the composer, so templates do not quote it themselves.

### Banned terms: `content/personas/banned-terms.json`

```ts
export interface BannedTermsFile { terms: string[]; patterns: string[] } // patterns are JS regex sources, flag "i"
export interface ContentRules { voiceRules: string; bannedTerms: string[]; bannedPatterns: RegExp[] }
```

Covers sponsor and ad phrases ("brought to you by", "sponsored by", "promo code"), brand names, real celebrity names, and news, weather and real-world time claims ("breaking news", "forecast", "degrees outside"). Invalid regex sources are a load error naming the index.

### Voice registry: `content/personas/voices.json`

```ts
export interface VoiceEntry {
  provider: "cloudflare" | "piper";
  voiceId: string;
  licenseName: string;
  licenseUrl: string;          // model card or license page
  publicUseAllowed: boolean;
  synthetic: true;             // Req 6.6: not a clone of a real, identifiable person
  notes?: string;
}
export interface VoiceRegistry { voices: VoiceEntry[] }
```

`isVoiceAllowed(registry, provider, voiceId)` is true only for an entry with `publicUseAllowed: true`, non-empty `licenseName` and `licenseUrl` (Req 6.4).

### Plan item and prompt

```ts
export interface SegmentPlanItem {
  segmentId: string; personaId: string; blockId: BlockId; kind: PlannedKind;
  index: number; allowedMentions: string[]; fallbackIndex: number; styleRuleIndexes: number[];
}
export interface CopyPrompt {
  persona: Pick<Persona, "personaId" | "displayName" | "tone" | "styleRules">;
  kind: SegmentKind; allowedMentions: string[]; maxWords: number; contentRules: string;
}
```

### Segment manifest rows (extends the existing type)

```ts
import type { SegmentRow } from "@/lib/scheduler/types";
export interface DjSegmentRow extends SegmentRow {
  mentions?: string[];                                   // Req 9.2
  generator?: { llm: LlmProviderName | "fallback"; tts: TtsProviderName | "none" };
}
export interface DjSegmentManifest { segments: DjSegmentRow[] }
```

Example generated row:

```json
{
  "segmentId": "late-night-host-station-ident-01",
  "personaId": "late-night-host",
  "kind": "station-ident",
  "assetFile": "public/audio/dj/late-night-host-station-ident-01.wav",
  "text": "Still here. Still Godwoken Air. ...",
  "durationMs": 11240,
  "blockId": "late-night",
  "mentions": [],
  "generator": { "llm": "groq", "tts": "piper" }
}
```

### License row for generated audio (existing `LicenseRow`)

```json
{
  "file": "public/audio/dj/late-night-host-station-ident-01.wav",
  "kind": "dj",
  "title": "Station ident (late-night-host)",
  "artist": "Godwoken Air",
  "license": "generated",
  "generator": "piper:<voice id>",
  "sourceUrl": "<Voice_Registry licenseUrl>",
  "dateAdded": "2026-11-28",
  "allowed": true
}
```

### Segment script file: `content/dj-segments/scripts/<segmentId>.json`

```ts
export interface SegmentScript {
  segmentId: string; personaId: string; blockId: BlockId; kind: SegmentKind;
  text: string; mentions: string[]; provider: LlmProviderName | "fallback";
}
```

### Generation report: `content/dj-segments/generation-report.json`

```ts
export type ReportCode =
  | "llm-timeout" | "llm-rate-limited" | "llm-error" | ViolationCode
  | "voice-not-allowed" | "tts-timeout" | "tts-error" | "tts-unmeasurable"
  | "length-retry" | "too-short" | "out-of-bounds";
export interface GenerationReport {
  seed: string;
  providers: { llm: LlmProviderName; tts: TtsProviderName };
  segments: {
    segmentId: string;
    llm: LlmProviderName | "fallback";
    validation: "accepted" | "fallback";
    tts: "audio" | "text-only" | "failed" | "skipped";
    outcome: "written" | "omitted";
    durationMs?: number;
    codes: { code: ReportCode; detail?: string }[];
  }[];
  counts: { withAudio: number; textOnly: number; omitted: number; failures: number };
}
```

No timestamps in the report or the manifest, so a rerun with the same inputs and mock providers produces byte-identical files (Req 5.4). `dateAdded` in license rows is kept from an existing row for the same file and set to `today` only for new rows.

### Request record (input from the requests spec)

```ts
export interface RequestRecord {
  requestId: string;
  displayName: string;          // already moderated by the requests feature
  dedication: string;           // moderated, may be empty
  trackFile: string;            // playlist / license manifest path
}
export interface RequestRead {
  requestId: string; segmentId: string; personaId: string; blockId: BlockId;
  kind: "request-read"; text: string; mentions: string[]; durationMs: number;
}
```

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

The five properties in `docs/02-KIRO-SPEC-PROMPTS.md` section 2 map as follows: bounded length is Property 17, persona and block agreement is Property 12 (plus 26 for request reads), no invented titles is Properties 7 and 9, request fidelity is Property 25, and failure is not dead air is Property 19.

Unless stated otherwise, "the generator" means `runGeneration` called with fake ports: an in-memory fake `LlmProvider` and `TtsProvider` whose results are drawn from fast-check arbitraries, a virtual clock for `now` and `sleep`, and arbitrary but valid Personas, Block_Config, playlist, License_Manifest and Voice_Registry.

### Property 1: Persona_Loader accepts exactly the complete persona files

*For any* valid Persona JSON value, `parsePersona` returns `ok: true`. *For any* valid Persona JSON with one required field removed or replaced by a value of the wrong type, or with `maxWords` outside 20..112, `parsePersona` returns `ok: false` with an error whose `file` is the given file name and whose `field` names the changed field.

**Validates: Requirements 1.2, 1.3, 1.6**

### Property 2: Persona and Block_Config cross-check is exact

*For any* Block_Config and set of Personas, the `missing-persona` errors from `checkPersonas` name exactly the Block_Config persona ids with no Persona, and the `block-mismatch` errors name exactly the Personas whose `blockId` differs from the block that Block_Config assigns to their persona id.

**Validates: Requirements 1.4, 1.5**

### Property 3: Provider factories fall back to the mock and never log secrets

*For any* environment map, `createLlmProvider` returns the provider named by `LLM_PROVIDER` only when the value is a known non-mock name and all its required variables are non-empty, and otherwise returns the Mock_LlmProvider and logs one warning that names the received value or the first missing variable. The same holds for `createTtsProvider` with `TTS_PROVIDER` and its required variables and files. *For all* such calls, no logged line contains any non-empty value of a variable whose name ends in `_KEY` or `_TOKEN`.

**Validates: Requirements 2.2, 2.3, 6.2**

### Property 4: Mock_LlmProvider is deterministic and always valid

*For any* valid Copy_Prompt (Allowed_Mentions made of catalog-like strings with no double quotes, `maxWords` in 20..112), two calls of the Mock_LlmProvider, including one on a structural clone of the prompt, return identical text, and that text is accepted by `validateCopy` for the same prompt.

**Validates: Requirements 2.5, 2.6**

### Property 5: Network LLM calls are rate limited

*For any* plan and any sequence of fake network-provider latencies and results, the virtual start times of consecutive `generate` calls made by the generator differ by at least `LLM_MIN_INTERVAL_MS`.

**Validates: Requirements 2.8**

### Property 6: Copy prompts carry every required part

*For any* plan item, Persona, Content_Rules and `maxWords`, `renderPrompt(buildCopyPrompt(...))` contains the persona display name, tone and every style rule selected for the item, the Segment_Kind, every Allowed_Mention verbatim, the decimal `maxWords`, the decimal minimum word count `min(MIN_WORDS_FOR_SEGMENT, maxWords)` whenever it is below `maxWords`, and the Content_Rules text.

**Validates: Requirements 3.1**

### Property 7: Allowed_Mentions come only from Catalog_Tracks

*For any* playlist and License_Manifest (mixing CC0 and non-CC0 music, `allowed: false` rows, non-music kinds, and playlist files with no row), every string returned by `mentionsFor(catalogTracks(block, ...))` and every Allowed_Mention of every plan item is the title or artist of a License_Manifest row with `kind: music`, `license: "CC0-1.0"`, `allowed: true`, whose file is in that block's playlist.

**Validates: Requirements 3.2**

### Property 8: Validator soundness and totality

*For any* candidate string and Copy_Prompt, `validateCopy` returns either `ok: true` with a script whose text has between 1 and `maxWords` words, whose every mention is an exact Allowed_Mention that occurs verbatim in the text, whose every double-quoted phrase is an Allowed_Mention or `STATION_NAME`, and which matches no Banned_Term and no URL, email or markup pattern according to an independent test oracle; or `ok: false` with a non-empty violation list. The same holds for `validateScript` with an arbitrary caller-supplied mentions list.

**Validates: Requirements 4.1, 4.2, 4.3, 4.8**

### Property 9: Injected forbidden content is always rejected

*For any* copy accepted by `validateCopy` and any insertion point between words, inserting (a) a double-quoted phrase that is not an Allowed_Mention or the Station name makes the result rejected with `unknown-mention`, (b) a Banned_Terms term in any letter case makes it rejected with `banned-term` naming that entry, and (c) a generated URL, email address or markup tag makes it rejected with `disallowed-format`.

**Validates: Requirements 4.4, 4.5, 4.6**

### Property 10: Fallback lines always validate

*For any* Persona accepted by `parsePersona` and any Fallback_Line of that Persona, `validateScript(line, extractMentions(line, allowed), ...)` with `allowed` the track strings the line names (empty for MVP lines) and the Persona `maxWords` returns `ok: true`, and the line's Estimated_Duration is inside Segment_Length_Bounds.

**Validates: Requirements 4.9**

### Property 11: LLM failure or rejected copy falls back to the persona line

*For any* plan and any per-call fake LLM outcome (valid copy, invalid copy, `llm-timeout`, `llm-rate-limited`, `llm-error`), every segment whose call failed or whose copy was rejected has text equal to a Fallback_Line of its Persona and Segment_Kind, `generator.llm` equal to `"fallback"`, and Generation_Report codes containing the failure code or every violation code that `validateCopy` returned for that copy.

**Validates: Requirements 2.7, 4.7**

### Property 12: Persona matches the Program_Block for every planned and written segment

*For any* valid Block_Config that assigns `late-night-host` to the `late-night` block (as Persona_Loader requires for the committed content), and any Personas, playlist and License_Manifest that pass `checkPersonas`, every plan item and every row written by the generator has `personaId` equal to the persona that Block_Config assigns to its `blockId`; every `hand-off` item has `blockId: "late-night"` and `personaId: "late-night-host"`; every `station-ident` item has empty Allowed_Mentions; and the plan contains, for each Persona, at least one `intro`, `back-announce` and `station-ident`, and for `late-night-host` at least one `hand-off`.

**Validates: Requirements 3.3, 3.4, 5.2, 5.3, 9.10**

### Property 13: Generation is deterministic

*For any* inputs and seed, two runs of the generator with the Mock_LlmProvider and Mock_TtsProvider produce deep-equal plans, scripts, manifests, license manifests and reports, and byte-identical `serializeDjSegmentManifest` output.

**Validates: Requirements 5.4**

### Property 14: Reruns update in place and keep foreign rows

*For any* existing manifest (including rows whose ids are outside the plan) and deterministic fake providers, running the generator on its own output yields the same manifest as the first run (idempotence), segment ids in the output are unique, and every existing row whose `segmentId` is not in the plan appears unchanged in the output.

**Validates: Requirements 5.5, 9.6**

### Property 15: Speech is synthesized only with publicly usable voices

*For any* Voice_Registry and Persona voice assignments, every `synthesize` call recorded by the fake TtsProvider uses a voice id with a registry entry for that provider with `publicUseAllowed: true`, non-empty `licenseName` and `licenseUrl`; and every segment of a Persona whose voice has no such entry is a text-only row with `voice-not-allowed` in its report codes.

**Validates: Requirements 6.4, 6.5**

### Property 16: Duration reader matches the encoded length

*For any* WAV parameters (sample rate, channels, bits per sample, sample count, extra chunks before `data`) and any MP3 frame sequence (MPEG-1 Layer III, sample rate, bitrate, frame count, optional ID3v2 tag and optional Xing header), encoding a byte buffer with those parameters and calling `measureAudioDurationMs` returns the integer `Math.round` of the exact duration in milliseconds; truncated or random buffers return `undefined` or a non-negative integer and never throw.

**Validates: Requirements 7.1**

### Property 17: Every written row has a bounded duration from the right source

*For any* fake provider behavior (LLM copy of any length, TTS returning audio of any measured duration, text-only results, or failures), every row written by the generator has an integer `durationMs` within [`DJ_SEGMENT_MIN_MS`, `DJ_SEGMENT_MAX_MS`]; rows with audio have `durationMs` equal to the measured duration of their staged bytes, and text-only rows have `durationMs` equal to `estimateDurationMs(text)`; each segment made at most `1 + LENGTH_RETRY_LIMIT` LLM calls, each retry with `maxWords` equal to `floor(previous * LENGTH_RETRY_WORD_FACTOR)`; and every planned segment with no written row has an `out-of-bounds` code with its last duration in the report.

**Validates: Requirements 6.7, 7.2, 7.3, 7.4, 7.5**

### Property 18: Outputs, staged audio, license rows and report agree

*For any* generator run with arbitrary TTS failures over an arbitrary existing manifest and License_Manifest, the set of staged audio files equals the set of non-empty `assetFile` values among rows produced in this run; every staged file has exactly one License_Manifest row with `kind: dj`, `license: "generated"`, `allowed: true`, `generator` of the form `<provider>:<voiceId>` and `sourceUrl` equal to the Voice_Registry `licenseUrl`; every segment whose TTS call failed is a text-only row with empty `assetFile` and its failure code in the report; every previous audio file of a planned segment that is now text-only or omitted is in `filesToDelete` and has no License_Manifest row; and the report counts equal the tallies of written-with-audio, text-only, omitted and failed segments.

**Validates: Requirements 8.1, 8.2, 8.3, 9.3, 9.4**

### Property 19: TTS failures never cause dead air

*For any* pattern of TTS failures across a plan, scheduling the resulting manifest and License_Manifest with the existing `buildSchedule` for any date and seed yields a Schedule in which every gap between consecutive playable items, and every `silence` item, is at most `DEAD_AIR_BOUND_MS`.

**Validates: Requirements 8.4**

### Property 20: The scheduler ignores the optional segment fields

*For any* generated manifest, `parseSegmentManifest` from `src/lib/scheduler/load-inputs.ts` accepts the serialized manifest, and `buildSchedule` produces the same Schedule from the manifest as from the same manifest with `mentions` and `generator` removed from every row.

**Validates: Requirements 9.1, 9.2**

### Property 21: Segment manifest round trip

*For any* valid `DjSegmentManifest` (with and without optional fields), `parseDjSegmentManifest(serializeDjSegmentManifest(m))` equals `m` with rows sorted by `segmentId`, and the serialized text equals `JSON.stringify(sorted, null, 2) + "\n"`.

**Validates: Requirements 9.7, 9.8, 9.9**

### Property 22: Manifest parse errors locate the bad field

*For any* valid manifest and any single row index and field, replacing that field with a value of the wrong type (or removing a required field) makes `parseDjSegmentManifest` throw a `SegmentManifestParseError` whose `rowIndex` and `field` are that index and field.

**Validates: Requirements 9.7**

### Property 23: Speech fallback starts at the nearest sentence

*For any* text of one or more sentences, slot duration and offset, `speechStartAt` returns the index of a sentence start, and no other sentence start has an estimated start time strictly closer to the offset.

**Validates: Requirements 10.1**

### Property 24: A failed speech fallback is replaced by a legal fallback

*For any* schedule and station time at which `resolvePlayback` returns `speech-fallback` for a `dj` item, calling it again with `speechUnavailableKey(item.id)` added to the unavailable set returns a status other than `speech-fallback` for the same time and never throws.

**Validates: Requirements 10.3**

### Property 25: Request reads are faithful, bounded and deterministic

*For any* Request_Record whose track is a Catalog_Track and whose display name (1 to 32 characters) and dedication (0 to 200 characters) pass `validateScript` on their own, and any slot start time, `composeRequestRead` returns either `too-long` or a read whose text contains the display name and the requested track title in double quotes, whose `requestId` equals the record's id, whose `personaId` is the persona of the slot's block, whose Estimated_Duration is within Segment_Length_Bounds, which passes `validateScript` with Allowed_Mentions equal to the track title and artist, and which equals a Persona template with only `{name}`, `{dedication}`, `{title}` and `{artist}` substituted plus, optionally, the closing line; calling it twice returns equal results. For records whose name and dedication are within these limits and whose title and artist are at most 80 characters each, the result is never `too-long`.

**Validates: Requirements 11.1, 11.4, 11.5, 11.6, 11.7**

### Property 26: Request reads use the persona on air at the slot start

*For any* Block_Config with a late-night window and any slot start time, the `personaId` of a successful `composeRequestRead` result equals `late-night-host` when the time is inside the late-night window according to the independent `insideLate` helper in `src/lib/scheduler/testing/helpers.ts`, and `evening-host` otherwise.

**Validates: Requirements 11.2**

### Property 27: Requests for tracks outside the catalog are refused

*For any* Request_Record whose `trackFile` has no License_Manifest row, is not CC0 music, has `allowed: false`, or is not in the playlist of the slot's block, `composeRequestRead` returns `track-not-in-catalog` and no text.

**Validates: Requirements 11.3**

### Property 28: Copy too short for a segment falls back to the persona line

*For any* plan and any fake provider behavior (including valid copy far below `MIN_WORDS_FOR_SEGMENT`), every `too-short` code in the Generation_Report carries a duration below `DJ_SEGMENT_MIN_MS` and its segment ends on a Fallback_Line of its Persona and Segment_Kind with `llm` equal to `"fallback"`; no segment is omitted with an `out-of-bounds` duration below `DJ_SEGMENT_MIN_MS` while its final copy came from the LlmProvider; and with text-only speech, every segment whose accepted LLM copy has an Estimated_Duration below the minimum is written with its Fallback_Line.

**Validates: Requirements 7.4, 7.6**

## Error Handling

All errors are values in `src/lib/dj`; only the script turns them into exit codes. Nothing in the runtime path throws to the UI.

| Situation | Where | Handling | Listener effect |
|---|---|---|---|
| Persona file invalid, missing, or mismatched with Block_Config | `parsePersona`, `checkPersonas` | Script prints every error with file and field, exits 1, writes nothing | None; previous manifest stays |
| `banned-terms.json` or `voices.json` invalid | script loader | Exit 1 with file and index | None |
| `LLM_PROVIDER` / `TTS_PROVIDER` unset, unknown, or missing keys/binary | factories | Mock provider plus one warning; no secret values logged | None |
| LLM timeout (20 s), HTTP 429, other error | network LlmProvider | `LlmResult` failure; generator uses Fallback_Line and records the code | Segment uses persona fallback copy |
| Copy rejected by validator | `validateCopy` | Fallback_Line; all violation codes recorded | Same |
| Voice not in Voice_Registry with public use | generator | Text-only row, `voice-not-allowed` | Browser voice reads the text |
| TTS timeout (60 s), error, or unmeasurable bytes | TtsProvider, `measureAudioDurationMs` | Bytes discarded (never staged), text-only row with estimate, code recorded | Browser voice reads the text |
| Duration above max | generator | Up to 2 retries at 75 % word count, then omit | Scheduler picks another valid segment or a bed |
| LLM copy below min (common with small local models) | generator | Fallback_Line, spoken again; `too-short` + duration (Req 7.6) | Segment uses persona fallback copy |
| Duration below min after all steps | generator | Omit, delete old audio and license row, `out-of-bounds` | Scheduler picks another valid segment or a bed |
| Run interrupted before commit | script | Nothing under `public/audio/dj/`, `licenses.json` or `manifest.json` is touched | None |
| Manifest JSON invalid | `parseDjSegmentManifest` | `SegmentManifestParseError` with row index and field; script exits 1 | None |
| Request track not in catalog | `composeRequestRead` | `track-not-in-catalog` | Requests feature rejects the request with a visible reason |
| Request read too long after dropping dedication | `composeRequestRead` | `too-long` | Same |
| Composed request read fails validator | `composeRequestRead` | `copy-rejected` | Same |
| `speechSynthesis` missing or utterance error | Speech_Fallback_Player | `markUnavailable(set, "speech:<itemId>")`; resolver tiles a Fallback_Item | Ident, bed or next in-block music within the Dead_Air_Bound |
| Slot end reached while speaking | Speech_Fallback_Player | `speechSynthesis.cancel()` | Talk never runs into the next item |

Rule from the product steering: when unsure, the station says less. Every failure path ends in a shorter legal line, a text-only read, an omitted segment, or the broadcast engine's existing fallback chain.

## Testing Strategy

### Tools and configuration

- Vitest with `npm test` (`vitest run`), fast-check 4 (already in `devDependencies`). No new test dependency.
- Each correctness property is implemented by exactly one fast-check property test with at least 100 runs (`{ numRuns: NUM_RUNS }`, reusing `NUM_RUNS = 100` from `src/lib/scheduler/testing/helpers.ts`).
- File naming follows the broadcast engine: `<module>.pNN-<short-name>.property.test.ts` next to the module, for example `src/lib/dj/copy-validator.p09-forbidden.property.test.ts`.
- Each property test starts with a tag comment in this format:
  `// Feature: ai-dj-tts, Property 9: Injected forbidden content is always rejected`
- Shared arbitraries live in `src/lib/dj/testing/arbitraries.ts` (personas, plan inputs, copy prompts, catalog strings, fake provider scripts, WAV/MP3 encoders) and independent oracles in `src/lib/dj/testing/oracles.ts`. Oracles are written separately from the implementation, as the scheduler helpers are.
- A Vitest setup file replaces `globalThis.fetch` with a function that throws, so no test can reach the network (Req 12.7). Provider HTTP tests inject their own fake `fetch`.

### Property tests (one per property)

| Property | Test file |
|---|---|
| 1, 2 | `src/lib/dj/persona.p01-…`, `persona.p02-…` |
| 3 | `src/lib/providers/factory.p03-fallback.property.test.ts` (covers both factories) |
| 4 | `src/lib/providers/llm/mock.p04-…` |
| 5, 11, 13, 14, 15, 17, 18, 28 | `src/lib/dj/generate.pNN-…` |
| 6 | `src/lib/dj/copy-prompt.p06-…` |
| 7, 12 | `src/lib/dj/segment-plan.p07-…`, `segment-plan.p12-…` (P12 also runs the generator for written rows) |
| 8, 9, 10 | `src/lib/dj/copy-validator.p08-…`, `p09-…`, `p10-…` |
| 16 | `src/lib/dj/audio-duration.p16-…` |
| 19, 20 | `src/lib/dj/generate.p19-dead-air…`, `generate.p20-scheduler-compat…` (use the real `buildSchedule`) |
| 21, 22 | `src/lib/dj/manifest-codec.p21-…`, `p22-…` |
| 23 | `src/lib/dj/speech-offset.p23-…` |
| 24 | `src/lib/scheduler/resolve-playback.p24-speech-unavailable.property.test.ts` |
| 25, 26, 27 | `src/lib/dj/request-read.p25-…`, `p26-…`, `p27-…` |

Generator notes:

- Copy strings mix words, Allowed_Mentions, double and curly quotes, apostrophes, URLs, emails, tags and Markdown so Property 8 sees the edge cases from Req 4.
- Persona generators include `maxWords` at 19, 20, 112 and 113 and fallback lines near the 20-word minimum (Req 1.6 edge cases).
- Fake TTS durations are drawn around 8000 and 45000 ms to exercise retries and omission (Req 7.3, 7.4).
- Fake LLM outcomes include valid 5-word copy, far below `MIN_WORDS_FOR_SEGMENT`, to exercise the too-short fallback (Req 7.6).
- Request generators include long dedications, names near 32 characters, and short templates, covering Req 11.4 and 11.5.

### Example and unit tests

- `persona.test.ts`: the committed `content/personas/*.json` files load, cover both blocks, and all Fallback_Lines validate (Req 1.1, 4.9 on real content).
- `voices.test.ts`: every committed Voice_Registry entry has `synthetic: true`, a license name and URL (Req 6.6). Choosing a voice still requires reading its model card by hand.
- Factory table tests for every `LLM_PROVIDER` and `TTS_PROVIDER` value (Req 2.1, 6.1).
- Provider HTTP tests with a fake `fetch`: request shape, 429 mapping, timeout mapping via a never-resolving fake and an aborted signal (Req 2.7).
- Mock phrase bank contains no quotes, URLs, markup or Banned_Terms.
- `speech-fallback-player.test.ts` with a fake `SpeechSynthesis` and fake timers: starts from the sentence index, cancels at `endMs`, picks an `en` voice or the default, reports `speech:<id>` on missing API and on error events (Req 10.1 to 10.4).
- `resolve-playback.test.ts`: one example for the `speech:` key (decision 7).
- `generate.test.ts`: with an LLM that always writes 5-word copy, every planned segment of the committed content is still written with its Fallback_Line; short copy that comes back as short audio is spoken again as the Fallback_Line (Req 7.6).
- Script integration test (`scripts/dj-generate.test.ts`): runs the script's `main` against a temp copy of `content/` and `public/audio/` with mock env; asserts files are written under `content/dj-segments/`, counts are printed, and a provider that throws mid-run leaves the temp `manifest.json`, `licenses.json` and `public/audio/dj/` unchanged (Req 5.1, 5.6, 8.3, 9.5, 12.3).
- Guard additions in `scripts/hooks/guards.mjs` with tests in `guards.test.ts`: `src/lib/dj` and provider interface files import no React, Next.js, `node:fs` or browser globals; `app/` and `src/components/` import nothing from `src/lib/providers`; every `process.env.X` / `env.X` read in `src/lib/providers` and `scripts/` is listed in `.env.example`; no `NEXT_PUBLIC_` name appears in provider code (Req 2.4, 6.3, 10.6, 11.8, 12.1, 12.2, 12.4, 12.5).

### What is not property tested, and why

- Real network providers and the real Piper binary: external services and processes. They get 1 to 3 fake-`fetch` or fake-process unit tests, and a manual run of `npm run dj:generate` with real keys before the demo. Tests never need a key.
- The now-playing text display (Req 10.5): UI rendering belongs to the retro-UI spec and gets example tests there.
- Persona tone and "kindness": human review of the Generation_Report and scripts, guided by `.kiro/steering/dj-voice.md` and the `dj-duration-check` hook.

## Implementation notes (2026-11-26)

Where the code differs from or adds to the text above:

- `PersonaErrorCode` also has `invalid-template` (a request-read template lacks its placeholders) and `request-read-too-short` (template words without placeholders plus the closing line stay under `MIN_WORDS_FOR_SEGMENT`).
- `GenerationInput` carries the `seed` for the report. `report.counts.failures` counts segments that ended on a Fallback_Line or whose last TTS attempt failed.
- `runGeneration` maps a provider result failure or a rejected promise to `llm-*` / `tts-*` codes. A provider that throws synchronously aborts the run; the script then writes nothing (covered by `scripts/dj-generate.test.ts`).
- The voice check runs only for non-mock TTS providers; the mock never synthesizes audio. Only files under `public/audio/dj/` are ever put in `filesToDelete`.
- The Mock_LlmProvider seeds from the whole rendered prompt (system and user), so plan items with different style rules get different copy, and aims for 20 to 36 words ("say less").
- The factories log exactly one line whenever they return the mock, including for an explicit `mock` value; a received value equal to a secret in the env is printed as `<redacted>`.
- The `disallowed-format` check is deliberately strict: besides URLs, `www.`, `name.tld` and emails it rejects any `<`, `>`, `*`, `_`, `#`, `[`, `]`, `|`, backtick or `~~`.
- Piper runs with `--output_raw`; the provider wraps the 16-bit mono PCM in a WAV header using the sample rate from `<model>.json`.

## Implementation notes (2026-12-01): short copy from local models

The first `dj:generate` run on a local Ollama model (`nemotron3.5-bolt-e4b`) dropped 7 of 13 segments: the validator accepted the copy, but it had 10 to 16 words (4000 to 6400 ms), below `DJ_SEGMENT_MIN_MS`, and only over-long copy was retried. Two changes:

- `renderPrompt` now asks for "at least `min(MIN_WORDS_FOR_SEGMENT, maxWords)` and at most `maxWords` words" (Req 3.1). The Mock_LlmProvider seeds from the rendered prompt, so mock copy differs from the copy committed before this change; a fresh mock run rewrites it.
- LLM copy below the minimum is replaced by the Fallback_Line and spoken again, with the code `too-short` (Req 7.6, Property 28). It counts in `report.counts.failures`, like any segment that ends on a Fallback_Line. The voice lookup now runs once per segment, so `voice-not-allowed` is recorded once even when a segment is spoken more than once.
- Voice_Registry: both entries (`piper:en_US-ljspeech-high`, `cloudflare:en` for `@cf/myshell-ai/melotts`) are committed with `publicUseAllowed: false`. Neither model card says the voice is not a likeness of a real speaker, and the Workers AI page marks MeloTTS as deprecated on 2026-11-20. With those flags, real TTS runs produce text-only rows with `voice-not-allowed`.
