# Implementation Plan: AI DJ + TTS

## Overview

The feature is built bottom-up in TypeScript on top of the implemented broadcast engine. Shared constants, types and provider interfaces come first, then the pure DJ modules (Persona_Loader, content rules, Copy_Validator, catalog, Segment_Plan, Copy_Prompt), then the committed persona content, then audio duration and the Segment_Manifest_Codec, then the LLM and TTS providers with their factories, then `runGeneration`, then the `dj:generate` script. Runtime pieces follow: the Request_Read_Composer, the speech offset helper, the `speech:` key in `resolvePlayback`, the client Speech_Fallback_Player, and the new guards.

Each correctness property from `design.md` gets its own fast-check test file (`*.pNN-<name>.property.test.ts`, `{ numRuns: NUM_RUNS }` with `NUM_RUNS = 100` from `src/lib/scheduler/testing/helpers.ts`) next to the code it checks. Per project steering, property tests for DJ segment bounds, persona and block agreement, no invented titles, request fidelity and failure-not-dead-air are required, so no property test in this plan is marked optional. Checkpoints run `npm run check` (typecheck + lint + guards + tests). No test may reach the network or need a real key.

## Tasks

- [x] 1. Constants, types, provider interfaces and test isolation
  - [x] 1.1 Implement DJ constants and word helpers
    - `src/lib/dj/constants.ts`: `SPEECH_WORDS_PER_MINUTE = 150`, `LLM_TIMEOUT_MS = 20000`, `LLM_MIN_INTERVAL_MS = 1000`, `TTS_TIMEOUT_MS = 60000`, `LENGTH_RETRY_LIMIT = 2`, `LENGTH_RETRY_WORD_FACTOR = 0.75`, `MIN_WORDS_FOR_SEGMENT` and `MAX_WORDS_FOR_SEGMENT` derived from the segment bounds (20 and 112), `STATION_NAME = "Godwoken Air"`
    - Re-export `DJ_SEGMENT_MIN_MS`, `DJ_SEGMENT_MAX_MS`, `DEAD_AIR_BOUND_MS` from `../scheduler/constants` (no copies)
    - `src/lib/dj/words.ts`: `countWords`, `estimateDurationMs`, `estimateDurationForWords` as in the design
    - _Requirements: 1.6, 2.7, 2.8, 7.2, 7.3, 8.1_
  - [x] 1.2 Define provider interfaces
    - `src/lib/providers/llm/types.ts`: `LlmProviderName`, `LlmResult`, `LlmProvider` (`name`, `network`, `generate(prompt, signal)`)
    - `src/lib/providers/tts/types.ts`: `TtsProviderName`, `TtsResult` (`audio` / `text-only` / failure), `TtsProvider`
    - Interface files only: no `fetch`, no Node or browser imports
    - _Requirements: 2.4, 6.3, 12.5_
  - [x] 1.3 Define DJ data types in `src/lib/dj/types.ts`
    - `SegmentKind`, `PlannedKind`, `Persona`, `BannedTermsFile`, `ContentRules`, `VoiceEntry`, `VoiceRegistry`, `CatalogTrack`, `SegmentPlanItem`, `CopyPrompt`, `DjSegmentRow` (extends `SegmentRow` with optional `mentions`, `generator`), `DjSegmentManifest`, `SegmentScript`, `ReportCode`, `GenerationReport`, `RequestRecord`, `RequestRead`
    - Import `SegmentRow`, `BlockId` from `@/lib/scheduler/types` and provider names from task 1.2; do not redefine broadcast-engine types
    - _Requirements: 1.2, 9.1, 9.2, 11.1_
  - [x] 1.4 Block network access in tests
    - Add a Vitest setup file (for example `src/test/no-network.setup.ts`) that replaces `globalThis.fetch` with a function that throws, and register it in `vitest.config.mts`
    - Provider HTTP tests inject their own fake `fetch` and never use the global
    - _Requirements: 12.7_
  - [x] 1.5 Extend the purity lint rule in `eslint.config.mjs`
    - For `src/lib/dj/**` and `src/lib/providers/**/types.ts`: also restrict `node:fs`, `fs`, `node:child_process`, `child_process` (React, Next.js and browser globals are already restricted for `src/lib/**`)
    - For `app/**` and `src/components/**`: restrict imports from `@/lib/providers/*`
    - _Requirements: 10.6, 12.4, 12.5_
  - [x] 1.6 Write unit tests in `src/lib/dj/words.test.ts`
    - Constant values, derived word bounds (20 and 112), re-exported bounds equal the scheduler constants, `countWords` on punctuation-only tokens, `estimateDurationMs("") === 0`, 150 wpm rounding
    - _Requirements: 1.6, 7.2_
  - [x] 1.7 Implement shared test arbitraries and oracles
    - `src/lib/dj/testing/arbitraries.ts`: valid and broken Persona JSON (including `maxWords` 19, 20, 112, 113 and fallback lines near 20 words), Block_Config with a late-night window, playlists and License_Manifests mixing CC0, non-CC0, `allowed: false`, non-music and missing rows, catalog-like title and artist strings, Copy_Prompts, copy strings mixing words, Allowed_Mentions, straight and curly quotes, apostrophes, URLs, emails, tags and Markdown, Request_Records
    - `src/lib/dj/testing/oracles.ts`: independent checks for words, quoted phrases, Banned_Terms, URL/email/markup detection, written separately from the implementation
    - _Requirements: 12.6_

- [x] 2. Persona_Loader, content rules and voice registry
  - [x] 2.1 Implement the Persona_Loader in `src/lib/dj/persona.ts`
    - `parsePersona(file, json, ttsProvidersInUse)` never throws and returns every error with `file`, `field` and `code`
    - Required fields, types, `maxWords` integer in `MIN_WORDS_FOR_SEGMENT..MAX_WORDS_FOR_SEGMENT`, required fallback kinds (`hand-off` only for the persona of the `late-night` block, checked in `checkPersonas`), every Fallback_Line within `maxWords` and with Estimated_Duration inside Segment_Length_Bounds, `requestRead` templates with their placeholders, shortest request template plus closing line reaching `DJ_SEGMENT_MIN_MS`, voice id per TtsProvider in use
    - `checkPersonas(personas, blockConfig)`: `missing-persona` and `block-mismatch` for all offending entries
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 1.6_
  - [x] 2.2 Write property test `src/lib/dj/persona.p01-accepts-complete.property.test.ts`
    - **Property 1: Persona_Loader accepts exactly the complete persona files**
    - **Validates: Requirements 1.2, 1.3, 1.6**
  - [x] 2.3 Write property test `src/lib/dj/persona.p02-block-cross-check.property.test.ts`
    - **Property 2: Persona and Block_Config cross-check is exact**
    - **Validates: Requirements 1.4, 1.5**
  - [x] 2.4 Implement content rules and voice registry parsers
    - `src/lib/dj/content-rules.ts`: `parseBannedTerms(json)` (invalid regex source is an error naming the index), `buildContentRules(voiceRulesText, bannedTerms)` with front matter stripped from the steering text
    - `src/lib/dj/voices.ts`: `parseVoiceRegistry(json)` (requires `synthetic: true`), `isVoiceAllowed(registry, provider, voiceId)` true only with `publicUseAllowed: true` and non-empty `licenseName` and `licenseUrl`
    - _Requirements: 4.5, 6.4, 6.6_
  - [x]* 2.5 Write unit tests in `src/lib/dj/content-rules.test.ts` and `src/lib/dj/voices.test.ts`
    - Invalid regex index, front matter stripping, `isVoiceAllowed` for missing entry, `publicUseAllowed: false`, empty license URL, wrong provider
    - _Requirements: 4.5, 6.4_

- [x] 3. Copy_Validator
  - [x] 3.1 Implement `src/lib/dj/copy-validator.ts`
    - `validateCopy`, `validateScript`, `extractMentions` as in the design
    - Normalization: trim, collapse whitespace, strip one wrapping quote pair; never adds words or mentions
    - All checks run and every violation is listed: `empty`, `too-long`, `unknown-mention` (mentions list and quoted phrases in `"..."` or `“...”` other than Allowed_Mentions and `STATION_NAME`), `mention-not-in-text`, `banned-term` (case-insensitive whole word or pattern, detail = entry), `disallowed-format` (URL, `www.`, bare `name.tld`, email, HTML/XML tag, Markdown link, emphasis, heading, code)
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.8_
  - [x] 3.2 Write property test `src/lib/dj/copy-validator.p08-sound-total.property.test.ts`
    - **Property 8: Validator soundness and totality**
    - **Validates: Requirements 4.1, 4.2, 4.3, 4.8**
  - [x] 3.3 Write property test `src/lib/dj/copy-validator.p09-forbidden.property.test.ts`
    - **Property 9: Injected forbidden content is always rejected**
    - **Validates: Requirements 4.4, 4.5, 4.6**

- [x] 4. Catalog, Segment_Plan and Copy_Prompt
  - [x] 4.1 Implement `src/lib/dj/catalog.ts`
    - `catalogTracks(blockId, playlist, licenses)` via `licenses.isApproved(file, "music")` and the block's playlist entries; `mentionsFor(tracks)` de-duplicated, sorted, empty strings removed
    - _Requirements: 3.2_
  - [x] 4.2 Implement `src/lib/dj/segment-plan.ts`
    - `PLAN_COUNTS`, `segmentIdFor(personaId, kind, index)` (`<personaId>-<kind>-NN`), `buildSegmentPlan(...)`
    - Persona from Block_Config per block; order by block, then kind order, then index; `hand-off` only for `late-night` with `late-night-host`; `allowedMentions: []` for all planned kinds (design decision 5); seed via `createRng("plan", seed)` selects `fallbackIndex` and `styleRuleIndexes`
    - _Requirements: 3.3, 3.4, 5.2, 5.3, 5.4, 5.5_
  - [x] 4.3 Implement `src/lib/dj/copy-prompt.ts`
    - `buildCopyPrompt(item, persona, rules, maxWords)` and deterministic `renderPrompt(prompt)` returning `{ system, user }` with persona card, kind and purpose, Allowed_Mentions as a JSON array or "Mention no song titles or artists.", word limit, the double-quote instruction, Content_Rules text and Banned_Terms summary
    - _Requirements: 3.1_
  - [x] 4.4 Write property test `src/lib/dj/segment-plan.p07-catalog-mentions.property.test.ts`
    - **Property 7: Allowed_Mentions come only from Catalog_Tracks**
    - **Validates: Requirements 3.2**
  - [x] 4.5 Write property test `src/lib/dj/copy-prompt.p06-prompt-parts.property.test.ts`
    - **Property 6: Copy prompts carry every required part**
    - **Validates: Requirements 3.1**

- [x] 5. Committed persona content
  - [x] 5.1 Add persona content files under `content/personas/`
    - `evening-host.json` (warm evening host) and `late-night-host.json` (quiet, uncanny, kind), fictional display names, copy written under `.kiro/steering/dj-voice.md`, Fallback_Lines naming no tracks, `requestRead` templates and closing lines, voice ids per provider
    - `banned-terms.json`: sponsor and ad phrases, brand names, real celebrity names, news, weather and real-world time claims
    - `voices.json`: add an entry only after reading the voice's model card; set `publicUseAllowed: true` only when the card allows public use and the voice is not a clone of a real person, otherwise `false` with a note
    - Persona ids and block ids must match `content/schedule/block-config.json`
    - _Requirements: 1.1, 6.6_
  - [x] 5.2 Write property test `src/lib/dj/copy-validator.p10-fallback-lines.property.test.ts`
    - **Property 10: Fallback lines always validate**
    - **Validates: Requirements 4.9**
  - [x] 5.3 Write example tests for committed content in `src/lib/dj/persona.test.ts` and `src/lib/dj/voices-content.test.ts`
    - Committed persona files load with `parsePersona`, pass `checkPersonas` against the committed Block_Config, and every Fallback_Line passes `validateScript`
    - Every committed Voice_Registry entry has `synthetic: true`, a license name and a license URL
    - _Requirements: 1.1, 4.9, 6.6_

- [x] 6. Checkpoint: pure DJ core
  - Run `npm run check`. Ensure all tests pass, ask the user if questions arise.

- [x] 7. Audio duration and Segment_Manifest_Codec
  - [x] 7.1 Implement `src/lib/dj/audio-duration.ts`
    - `sniffAudioFormat(bytes)` from magic bytes (RIFF/WAVE, ID3 or MPEG frame sync)
    - `measureAudioDurationMs(bytes)`: WAV via `fmt ` byte rate and `data` size with arbitrary chunks before `data`; MP3 via ID3v2 skip, Xing/Info or VBRI frame count, else frame walk; rounded to whole ms; `undefined` for unknown or corrupt data; never throws
    - _Requirements: 7.1_
  - [x] 7.2 Implement WAV and MP3 test encoders in `src/lib/dj/testing/audio-encoders.ts`
    - Build WAV buffers from sample rate, channels, bits per sample, sample count and extra chunks; build MPEG-1 Layer III frame sequences with optional ID3v2 tag and optional Xing header; return the exact expected duration
    - _Requirements: 7.1_
  - [x] 7.3 Write property test `src/lib/dj/audio-duration.p16-duration.property.test.ts`
    - **Property 16: Duration reader matches the encoded length**
    - **Validates: Requirements 7.1**
  - [x] 7.4 Implement `src/lib/dj/manifest-codec.ts`
    - `SegmentManifestParseError` with `rowIndex` and `field`; `parseDjSegmentManifest(json)` with the base-field rules of the scheduler's `parseSegmentManifest`, preserving optional `mentions` and `generator` and rejecting them with the wrong type; messages name `segments[<i>].<field>`
    - `serializeDjSegmentManifest(m)`: rows sorted by `segmentId`, `JSON.stringify(..., null, 2)` plus a trailing newline
    - _Requirements: 9.1, 9.2, 9.7, 9.8_
  - [x] 7.5 Write property test `src/lib/dj/manifest-codec.p21-round-trip.property.test.ts`
    - **Property 21: Segment manifest round trip**
    - **Validates: Requirements 9.7, 9.8, 9.9**
  - [x] 7.6 Write property test `src/lib/dj/manifest-codec.p22-parse-errors.property.test.ts`
    - **Property 22: Manifest parse errors locate the bad field**
    - **Validates: Requirements 9.7**

- [x] 8. LLM providers and factory
  - [x] 8.1 Implement the Mock_LlmProvider in `src/lib/providers/llm/mock.ts`
    - `network: false`; brand-free phrase bank keyed by `(kind, hashSeed(renderPrompt(prompt).user))`; names the station; adds each Allowed_Mention in double quotes; stops between `MIN_WORDS_FOR_SEGMENT` and `prompt.maxWords` words; shortest fitting text when `maxWords < MIN_WORDS_FOR_SEGMENT`
    - _Requirements: 2.5, 2.6_
  - [x] 8.2 Write property test `src/lib/providers/llm/mock.p04-deterministic-valid.property.test.ts`
    - **Property 4: Mock_LlmProvider is deterministic and always valid**
    - **Validates: Requirements 2.5, 2.6**
  - [x]* 8.3 Write unit tests in `src/lib/providers/llm/mock.test.ts`
    - Phrase bank contains no quote characters, URLs, markup or committed Banned_Terms
    - _Requirements: 2.6_
  - [x] 8.4 Implement network LlmProviders
    - `src/lib/providers/llm/cloudflare.ts` (Workers AI `ai/run/<model>`), `groq.ts` (OpenAI-compatible chat completions), `gemini.ts` (`generateContent`); REST via an injected `fetch` (default global), no SDK dependency
    - `network: true`; abort after `LLM_TIMEOUT_MS` gives `llm-timeout`, HTTP 429 gives `llm-rate-limited`, other non-2xx or unparsable gives `llm-error`; details never include headers or keys
    - _Requirements: 2.1, 2.7, 12.1_
  - [x]* 8.5 Write unit tests in `src/lib/providers/llm/network.test.ts`
    - Request shape per provider with a fake `fetch`, 429 mapping, timeout via a never-resolving fake and an aborted signal, error detail contains no key
    - _Requirements: 2.7_
  - [x] 8.6 Implement `createLlmProvider(env, log)` in `src/lib/providers/llm/factory.ts`
    - Required variables per provider as in the design table; unset or unknown value gives the mock plus a warning naming the value; missing variable gives the mock plus a warning naming the variable, never its value
    - The only place that constructs a concrete LlmProvider
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 12.1_
  - [x]* 8.7 Write table tests in `src/lib/providers/llm/factory.test.ts`
    - Every `LLM_PROVIDER` value with and without its variables
    - _Requirements: 2.1, 2.2, 2.3_

- [x] 9. TTS providers and factory
  - [x] 9.1 Implement the Mock_TtsProvider in `src/lib/providers/tts/mock.ts`
    - Returns `{ ok: true, kind: "text-only", estimatedMs: estimateDurationMs(text) }`; writes nothing
    - _Requirements: 6.7_
  - [x] 9.2 Implement network and local TtsProviders
    - `src/lib/providers/tts/cloudflare.ts`: Workers AI TTS model from env via injected `fetch`, returns raw bytes (format is sniffed later, MP3 or WAV)
    - `src/lib/providers/tts/piper.ts`: Node-only, spawns `PIPER_BIN` with the voice model, text on stdin, WAV on stdout, kills the child on abort; never imported by app code
    - Timeout `TTS_TIMEOUT_MS` gives `tts-timeout`; other failures give `tts-error`; providers return bytes only and write no files
    - _Requirements: 6.1, 8.1, 8.2_
  - [x] 9.3 Implement `createTtsProvider(env, log, probe)` in `src/lib/providers/tts/factory.ts`
    - Required variables and `probe.fileExists` for `PIPER_BIN` and `PIPER_VOICE_MODEL`; mock plus a warning naming the cause otherwise; never logs secret values
    - The only place that constructs a concrete TtsProvider
    - _Requirements: 6.1, 6.2, 6.3, 12.1_
  - [x]* 9.4 Write unit tests in `src/lib/providers/tts/providers.test.ts`
    - Cloudflare request shape with a fake `fetch`, timeout mapping, Piper with a fake spawn (abort kills the child), factory table for every `TTS_PROVIDER` value
    - _Requirements: 6.1, 6.2, 8.1_
  - [x] 9.5 Write property test `src/lib/providers/factory.p03-fallback.property.test.ts`
    - **Property 3: Provider factories fall back to the mock and never log secrets**
    - **Validates: Requirements 2.2, 2.3, 6.2**

- [x] 10. Checkpoint: providers and codecs
  - Run `npm run check`. Ensure all tests pass, ask the user if questions arise.

- [x] 11. Segment_Generator core
  - [x] 11.1 Implement `src/lib/dj/merge.ts`
    - `mergeManifest(existing, planIds, produced)`: produced rows replace rows with the same id, rows outside the plan stay unchanged, planned ids with no produced row are dropped
    - `mergeLicenses(existing, add, removeFiles)`: add or replace `dj` rows, keep `dateAdded` from an existing row for the same file, drop rows in `removeFiles`
    - _Requirements: 5.5, 9.3, 9.4, 9.6_
  - [x] 11.2 Implement fake providers in `src/lib/dj/testing/fake-providers.ts`
    - Scripted fake `LlmProvider` (valid copy, invalid copy, timeout, rate limit, error; records prompts and virtual call times), scripted fake `TtsProvider` (audio of a chosen duration via the encoders from task 7.2, text-only, failure; records voice ids), virtual clock with `now` and `sleep`
    - Arbitraries for per-call outcomes with durations biased around 8000 and 45000 ms
    - _Requirements: 12.6, 12.7_
  - [x] 11.3 Implement `runGeneration(input, ports)` in `src/lib/dj/generate.ts`
    - Per plan item in sequence: prompt, rate limit when `llm.network` (at least `LLM_MIN_INTERVAL_MS` between call starts), `generate` with `LLM_TIMEOUT_MS`, `validateCopy`, Fallback_Line on failure or rejection with all codes recorded and `generator.llm = "fallback"`
    - Voice check with `isVoiceAllowed`, else text-only with `voice-not-allowed`; `synthesize` with `TTS_TIMEOUT_MS`; `measureAudioDurationMs`, `tts-unmeasurable` as a TTS failure; failed bytes never staged
    - Over `DJ_SEGMENT_MAX_MS`: up to `LENGTH_RETRY_LIMIT` retries with `maxWords = floor(prev * LENGTH_RETRY_WORD_FACTOR)` and `length-retry` codes; still out of bounds or below min: omit with `out-of-bounds` and the duration
    - Build rows, staged audio at `public/audio/dj/<segmentId>.<wav|mp3>`, license rows (`kind: dj`, `license: "generated"`, `generator: <provider>:<voiceId>`, `sourceUrl` from the Voice_Registry), `filesToDelete` for old audio of text-only or omitted planned segments, scripts, report with counts; no file I/O and no timestamps
    - _Requirements: 2.7, 2.8, 4.7, 6.4, 6.5, 7.1, 7.2, 7.3, 7.4, 7.5, 8.1, 8.2, 8.3, 9.1, 9.2, 9.3, 9.4, 9.6, 9.10_
  - [x]* 11.4 Write unit tests in `src/lib/dj/merge.test.ts`
    - Replace by id, keep foreign rows, keep `dateAdded`, remove license rows for dropped audio
    - _Requirements: 9.4, 9.6_
  - [x] 11.5 Write property test `src/lib/dj/generate.p05-rate-limit.property.test.ts`
    - **Property 5: Network LLM calls are rate limited**
    - **Validates: Requirements 2.8**
  - [x] 11.6 Write property test `src/lib/dj/generate.p11-llm-fallback.property.test.ts`
    - **Property 11: LLM failure or rejected copy falls back to the persona line**
    - **Validates: Requirements 2.7, 4.7**
  - [x] 11.7 Write property test `src/lib/dj/segment-plan.p12-persona-block.property.test.ts`
    - **Property 12: Persona matches the Program_Block for every planned and written segment**
    - Check both `buildSegmentPlan` items and rows written by `runGeneration`
    - **Validates: Requirements 3.3, 3.4, 5.2, 5.3, 9.10**
  - [x] 11.8 Write property test `src/lib/dj/generate.p13-determinism.property.test.ts`
    - **Property 13: Generation is deterministic**
    - **Validates: Requirements 5.4**
  - [x] 11.9 Write property test `src/lib/dj/generate.p14-rerun.property.test.ts`
    - **Property 14: Reruns update in place and keep foreign rows**
    - **Validates: Requirements 5.5, 9.6**
  - [x] 11.10 Write property test `src/lib/dj/generate.p15-voices.property.test.ts`
    - **Property 15: Speech is synthesized only with publicly usable voices**
    - **Validates: Requirements 6.4, 6.5**
  - [x] 11.11 Write property test `src/lib/dj/generate.p17-bounded-duration.property.test.ts`
    - **Property 17: Every written row has a bounded duration from the right source**
    - **Validates: Requirements 6.7, 7.2, 7.3, 7.4, 7.5**
  - [x] 11.12 Write property test `src/lib/dj/generate.p18-outputs-agree.property.test.ts`
    - **Property 18: Outputs, staged audio, license rows and report agree**
    - **Validates: Requirements 8.1, 8.2, 8.3, 9.3, 9.4**
  - [x] 11.13 Write property test `src/lib/dj/generate.p19-dead-air.property.test.ts`
    - **Property 19: TTS failures never cause dead air**
    - Schedule the output with the real `buildSchedule`
    - **Validates: Requirements 8.4**
  - [x] 11.14 Write property test `src/lib/dj/generate.p20-scheduler-compat.property.test.ts`
    - **Property 20: The scheduler ignores the optional segment fields**
    - Use the real `parseSegmentManifest` and `buildSchedule`
    - **Validates: Requirements 9.1, 9.2**

- [x] 12. `dj:generate` script
  - [x] 12.1 Implement `scripts/dj-generate.ts` and register it
    - Export `main(options)` with injectable root directory, env and log; run `main` only when executed directly, so tests can import it
    - Load `.env` / `.env.local` with `process.loadEnvFile` when present; read and parse personas, banned terms, voices, `.kiro/steering/dj-voice.md`, Block_Config, playlist, License_Manifest and Segment_Manifest; exit 1 with every error on persona, rules, voices or manifest errors and write nothing
    - Build providers with the factories, build the plan (`--seed`, default `"godwoken"`), call `runGeneration` with real `sleep` and `Date.now`
    - Commit in the design order: move staged audio to `public/audio/dj/`, write `content/licenses.json`, write `content/dj-segments/manifest.json` with the codec, write `content/dj-segments/scripts/<segmentId>.json` and `generation-report.json`, delete `filesToDelete`; stage audio in memory or gitignored `.cache/dj-staging/` (add to `.gitignore` if used)
    - Print counts with audio, text-only, omitted and failures
    - `package.json`: add `"dj:generate": "tsx scripts/dj-generate.ts"` and the `tsx` dev dependency (update `package-lock.json` with npm)
    - _Requirements: 5.1, 5.6, 8.3, 9.5, 12.1, 12.3_
  - [x] 12.2 Write the integration test `scripts/dj-generate.test.ts`
    - Run `main` against a temp copy of `content/`, `.kiro/steering/dj-voice.md` and `public/audio/` with an empty env (mock providers)
    - Assert scripts, report and manifest are written under `content/dj-segments/`, placeholder rows are kept, counts are printed, and a provider that throws mid-run leaves the temp `manifest.json`, `licenses.json` and `public/audio/dj/` unchanged
    - _Requirements: 5.1, 5.6, 8.3, 9.5, 12.3_
  - [x] 12.3 Generate the committed mock outputs
    - Run `npm run dj:generate` with no keys; keep the resulting text-only rows, scripts and `generation-report.json`; confirm `npm run guards` still passes (no new media files without license rows)
    - _Requirements: 5.4, 12.3_

- [x] 13. Checkpoint: generation
  - Run `npm run check`. Ensure all tests pass, ask the user if questions arise.

- [x] 14. Request_Read_Composer
  - [x] 14.1 Implement `composeRequestRead` in `src/lib/dj/request-read.ts`
    - Block at the slot start via `resolveBlockIntervals`, `blockAt`, `utcDateOf`; persona from Block_Config (`no-persona` when missing)
    - `track-not-in-catalog` unless the track is a Catalog_Track of that block; title and artist from the license row only
    - Template choice by `hashSeed(requestId) mod length`; placeholders `{name}`, `{dedication}`, `{title}` (always in double quotes), `{artist}`; listener strings have double quotes and angle brackets removed and whitespace collapsed
    - Over `DJ_SEGMENT_MAX_MS`: recompose without dedication, else `too-long`; below `DJ_SEGMENT_MIN_MS`: append the closing line; final `validateScript` with Allowed_Mentions `[title, artist]` and `MAX_WORDS_FOR_SEGMENT`, else `copy-rejected`
    - Returns `RequestRead` with `segmentId: "request-<requestId>"` and `durationMs = estimateDurationMs(text)`; imports no provider
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8_
  - [x] 14.2 Write property test `src/lib/dj/request-read.p25-fidelity.property.test.ts`
    - **Property 25: Request reads are faithful, bounded and deterministic**
    - **Validates: Requirements 11.1, 11.4, 11.5, 11.6, 11.7**
  - [x] 14.3 Write property test `src/lib/dj/request-read.p26-persona-on-air.property.test.ts`
    - **Property 26: Request reads use the persona on air at the slot start**
    - Use the independent `insideLate` helper from `src/lib/scheduler/testing/helpers.ts`
    - **Validates: Requirements 11.2**
  - [x] 14.4 Write property test `src/lib/dj/request-read.p27-not-in-catalog.property.test.ts`
    - **Property 27: Requests for tracks outside the catalog are refused**
    - **Validates: Requirements 11.3**
  - [x]* 14.5 Write example tests in `src/lib/dj/request-read.test.ts`
    - Committed personas: with and without dedication, long dedication dropped, short read gets the closing line, banned term in a dedication gives `copy-rejected`
    - _Requirements: 11.4, 11.5_

- [x] 15. Runtime speech fallback
  - [x] 15.1 Implement `speechStartAt(text, offsetMs, slotDurationMs)` in `src/lib/dj/speech-offset.ts`
    - Sentences split on `.`, `!`, `?` followed by whitespace; start time by word index times `slotDurationMs / countWords(text)`; ties to the earlier sentence; offset `<= 0` returns 0
    - _Requirements: 10.1_
  - [x] 15.2 Write property test `src/lib/dj/speech-offset.p23-nearest-sentence.property.test.ts`
    - **Property 23: Speech fallback starts at the nearest sentence**
    - **Validates: Requirements 10.1**
  - [x] 15.3 Add the `speech:` unavailable key to the Playback_Resolver
    - `src/lib/scheduler/unavailable.ts`: export `speechUnavailableKey(itemId)` returning `speech:<itemId>`
    - `src/lib/scheduler/resolve-playback.ts`: return `speech-fallback` only when that key is not in the unavailable set, otherwise fall through to the existing fallback tiling (additive change)
    - Add one example to `src/lib/scheduler/resolve-playback.test.ts` for the `speech:` key
    - _Requirements: 10.3_
  - [x] 15.4 Write property test `src/lib/scheduler/resolve-playback.p24-speech-unavailable.property.test.ts`
    - **Property 24: A failed speech fallback is replaced by a legal fallback**
    - **Validates: Requirements 10.3**
  - [x] 15.5 Implement the Speech_Fallback_Player in `src/components/radio/speech-fallback-player.ts`
    - `createSpeechFallbackPlayer({ synth, onUnavailable, scheduleAt })` with `update(np, stationNowMs)` and `dispose()`
    - On `speech-fallback`: cancel current speech, slice text from `speechStartAt`, pick the first voice whose `lang` starts with `en` or keep the default, speak, schedule `cancel()` at the item's `endMs`
    - Missing `synth` or an utterance `error` event calls `onUnavailable(speechUnavailableKey(item.id))`
    - Imports nothing from `src/lib/providers`; `NowPlaying.speechText` stays available for the now-playing text
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 11.8_
  - [x] 15.6 Write unit tests in `src/components/radio/speech-fallback-player.test.ts`
    - Fake `SpeechSynthesis` and fake timers: starts from the sentence index, cancels at `endMs`, picks an `en` voice or the default, reports `speech:<id>` on missing API and on an error event, `NowPlaying` in `speech-fallback` carries `speechText`
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5_

- [x] 16. Guards
  - [x] 16.1 Add DJ and provider guards to `scripts/hooks/guards.mjs`
    - `src/lib/dj/**` and provider interface files import no React, Next.js, `node:fs`, `node:child_process` or browser globals
    - `app/**` and `src/components/**` import nothing from `src/lib/providers`
    - Concrete providers are constructed only in the two factory files
    - Every `env.X` / `process.env.X` read in `src/lib/providers/**` and `scripts/**` is listed in `.env.example`; no `NEXT_PUBLIC_` name appears in provider code
    - Register the new guards in `npm run guards`
    - _Requirements: 2.4, 6.3, 10.6, 11.8, 12.1, 12.2, 12.4, 12.5_
  - [x] 16.2 Write guard tests in `scripts/hooks/guards.test.ts`
    - One passing and one failing fixture per new guard
    - _Requirements: 2.4, 6.3, 12.1, 12.2, 12.4, 12.5_

- [x] 17. Final checkpoint
  - Run `npm run check`. Ensure all tests pass, ask the user if questions arise.

- [x] 18. Short LLM copy falls back to the persona line (follow-up, 2026-12-01)
  - The first local Ollama run dropped 7 of 13 segments: the copy passed validation but had 10 to 16 words, below `DJ_SEGMENT_MIN_MS`
  - [x] 18.1 Ask for the minimum word count in `renderPrompt` (`src/lib/dj/copy-prompt.ts`)
    - "Write at least `min(MIN_WORDS_FOR_SEGMENT, maxWords)` and at most `maxWords` words"; extend the Property 6 test to check it
    - _Requirements: 3.1_
  - [x] 18.2 Replace LLM copy below the minimum with the Fallback_Line in `runGeneration` (`src/lib/dj/generate.ts`)
    - Record `too-short` with the duration, speak the Fallback_Line again, omit only if it is still out of bounds; add `too-short` to `ReportCode`
    - _Requirements: 7.4, 7.6_
  - [x] 18.3 Write property test `src/lib/dj/generate.p28-too-short.property.test.ts`
    - Add a `too-short` outcome (valid 5-word copy) to the fake LLM in `src/lib/dj/testing/fake-providers.ts`
    - **Property 28: Copy too short for a segment falls back to the persona line**
    - **Validates: Requirements 7.4, 7.6**
  - [x] 18.4 Write example tests in `src/lib/dj/generate.test.ts`
    - Committed content with an LLM that always writes short copy keeps every planned segment; short audio makes the generator speak the Fallback_Line again
    - _Requirements: 7.6_
  - [x] 18.5 Run `npm run check`

## Notes

- Tasks marked with `*` are optional. All 28 property tests are required by project steering and are not marked optional. Example tests that are the only check for a requirement (1.1, 5.1, 5.6, 6.6, 9.5, 10.1 to 10.5, 12.2, 12.4, 12.5, 12.7, and the `speech:` resolver example from design decision 7) are also required.
- Every property test uses fast-check with `{ numRuns: NUM_RUNS }` (100) and starts with the tag comment `// Feature: ai-dj-tts, Property {n}: {property title}`.
- Property test files are split one per property so they can be written in parallel without touching the same file. Shared helpers live in `src/lib/dj/testing/` (arbitraries, oracles, audio encoders, fake providers) and are written before the tests that use them.
- No real network provider or Piper binary runs in tests. A manual `npm run dj:generate` with real keys before the demo is outside this plan.
- Task 5.1 must not mark a voice as `publicUseAllowed: true` without reading its model card. With mock TTS the voice registry has no effect on output.
- Task 12.3 adds no media files: mock TTS produces text-only rows, so the license guard has nothing new to check. Existing `placeholder-*` rows stay in the manifest.
- Task 15.3 changes broadcast-engine code. Existing properties 13 and 14 of that spec must still pass.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.4", "1.5"] },
    { "id": 1, "tasks": ["1.3", "1.6"] },
    { "id": 2, "tasks": ["1.7", "2.1", "2.4", "4.1"] },
    { "id": 3, "tasks": ["2.2", "2.3", "2.5", "3.1", "4.2", "4.3"] },
    { "id": 4, "tasks": ["3.2", "3.3", "4.4", "4.5", "5.1"] },
    { "id": 5, "tasks": ["5.2", "5.3"] },
    { "id": 6, "tasks": ["6"] },
    { "id": 7, "tasks": ["7.1", "7.2", "7.4", "8.1", "8.4", "9.1", "9.2"] },
    { "id": 8, "tasks": ["7.3", "7.5", "7.6", "8.2", "8.3", "8.5", "8.6", "9.3"] },
    { "id": 9, "tasks": ["8.7", "9.4", "9.5"] },
    { "id": 10, "tasks": ["10"] },
    { "id": 11, "tasks": ["11.1", "11.2"] },
    { "id": 12, "tasks": ["11.3", "11.4"] },
    { "id": 13, "tasks": ["11.5", "11.6", "11.7", "11.8", "11.9", "11.10", "11.11", "11.12", "11.13", "11.14"] },
    { "id": 14, "tasks": ["12.1"] },
    { "id": 15, "tasks": ["12.2"] },
    { "id": 16, "tasks": ["12.3"] },
    { "id": 17, "tasks": ["13"] },
    { "id": 18, "tasks": ["14.1", "15.1", "15.3", "16.1"] },
    { "id": 19, "tasks": ["14.2", "14.3", "14.4", "14.5", "15.2", "15.4", "15.5", "16.2"] },
    { "id": 20, "tasks": ["15.6"] },
    { "id": 21, "tasks": ["17"] },
    { "id": 22, "tasks": ["18.1", "18.2"] },
    { "id": 23, "tasks": ["18.3", "18.4"] },
    { "id": 24, "tasks": ["18.5"] }
  ]
}
```
