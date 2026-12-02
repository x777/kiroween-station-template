# Requirements Document

## Introduction

This spec covers the AI DJ hosts of Godwoken Air: persona definitions, DJ copy generation through a free-tier LLM behind a provider interface, copy validation, pre-generated speech through a free-tier or local TTS, the Segment_Manifest that the broadcast engine schedules, and the runtime speech fallback.

It builds on the implemented `broadcast-engine` spec and does not redefine it:

- The Segment_Manifest shape is the existing `SegmentRow` / `SegmentManifest` in `src/lib/scheduler/types.ts` (`segmentId`, `personaId`, `kind`, `assetFile`, `text`, `durationMs`, `blockId`) stored in `content/dj-segments/manifest.json`. This spec adds optional fields only (Requirement 9).
- Segment length bounds reuse `DJ_SEGMENT_MIN_MS = 8000` and `DJ_SEGMENT_MAX_MS = 45000` from `src/lib/scheduler/constants.ts`. The Dead_Air_Bound reuses `DEAD_AIR_BOUND_MS = 2000`.
- Scheduling of DJ_Segment_Slots (broadcast-engine Requirement 9), the late-night `hand-off` slot (broadcast-engine Requirement 7.8) and the `speech-fallback` status from the Playback_Resolver (broadcast-engine Requirement 6.7) are already implemented. This spec produces the inputs those rules consume and adds the client-side behavior after a `speech-fallback` status.
- Program_Block ids (`evening`, `late-night`) and persona ids (`evening-host`, `late-night-host`) come from `content/schedule/block-config.json`.

All LLM and TTS calls happen in build-time scripts, never per listener request. Listener request reads are composed at runtime from a fixed template without an LLM; the request lifecycle and moderation belong to the separate `requests` spec. Free tiers only: nothing in this feature requires a credit card or a real API key.

## Glossary

- **Station**: The single Godwoken Air radio station.
- **Persona**: A fictional DJ host definition stored as a file under `content/personas/`, with persona id, Program_Block id, fictional display name, tone description, style rules, maximum word count, fallback lines, and TTS voice settings.
- **Persona_Loader**: The module in `src/lib/dj` that reads and validates Persona files.
- **Program_Block**: A named time window of the schedule with its own persona, as defined in the broadcast-engine spec. MVP blocks: `evening` and `late-night`.
- **Block_Config**: The file `content/schedule/block-config.json` that maps each Program_Block to a persona id.
- **Segment_Kind**: One of `intro`, `back-announce`, `request-read`, `hand-off`, `station-ident`.
- **Segment_Plan**: The deterministic list of segments to generate, each with segment id, persona id, Program_Block id, Segment_Kind, and Allowed_Mentions, derived from Block_Config, Persona files, the playlist and the License_Manifest.
- **License_Manifest**: The file `content/licenses.json`, one row per media file under `public/audio/`, as defined in the broadcast-engine spec.
- **Catalog_Track**: A License_Manifest row with `kind: music`, `license: "CC0-1.0"` and `allowed: true`, whose file is in the playlist for the segment's Program_Block.
- **Allowed_Mentions**: The exact title and artist strings of the Catalog_Tracks that a given segment may mention, taken from the License_Manifest.
- **Track_Mention**: A track title or artist name that a Segment_Script refers to, recorded in the script's `mentions` list.
- **LlmProvider**: The interface in `src/lib/providers/llm` that turns a Copy_Prompt into candidate copy text.
- **Mock_LlmProvider**: The LlmProvider implementation that returns deterministic copy computed only from the Copy_Prompt, with no network access.
- **LLM_Factory**: The single function that reads the `LLM_PROVIDER` environment variable and returns one LlmProvider (`cloudflare`, `groq`, `gemini` or `mock`).
- **Copy_Prompt**: The input to an LlmProvider: persona card, Segment_Kind, Allowed_Mentions, maximum word count, and the Content_Rules.
- **Content_Rules**: The DJ voice rules from `.kiro/steering/dj-voice.md`, plus a Banned_Terms list stored under `content/personas/`.
- **Banned_Terms**: A list of words and patterns that DJ copy may not contain: sponsor and advertising phrases, brand names, trademarked slogans, real celebrity names, URLs, and claims about news, weather or real-world time.
- **Copy_Validator**: The pure function in `src/lib/dj` that checks candidate copy against the Copy_Prompt and Content_Rules and returns either accepted copy or a list of violation codes.
- **Fallback_Line**: A short templated line from the Persona file that names no track or names only Allowed_Mentions, used when candidate copy is rejected.
- **Segment_Script**: The accepted text of one segment with its segment id, persona id, Program_Block id, Segment_Kind, `mentions` list, and the provider that produced it.
- **TtsProvider**: The interface in `src/lib/providers/tts` that turns a Segment_Script text and voice settings into an audio file.
- **Mock_TtsProvider**: The TtsProvider implementation that writes no audio file and reports an Estimated_Duration.
- **TTS_Factory**: The single function that reads the `TTS_PROVIDER` environment variable and returns one TtsProvider (`cloudflare`, `piper` or `mock`).
- **Voice_Registry**: A committed file under `content/personas/` listing each TTS voice or model allowed for use, with provider, voice id, license name, license URL, and a `publicUseAllowed` flag.
- **Measured_Duration**: The duration in milliseconds of a generated audio file, read from the file itself.
- **Estimated_Duration**: The duration in milliseconds computed from the word count of a Segment_Script at the documented speaking rate `SPEECH_WORDS_PER_MINUTE` (default 150), used only for text-only segments.
- **Segment_Generator**: The build-time npm script under `scripts/` (`npm run dj:generate`) that runs the Segment_Plan through the LlmProvider, Copy_Validator and TtsProvider and writes the outputs.
- **Segment_Manifest**: The file `content/dj-segments/manifest.json` with the existing `SegmentManifest` shape from `src/lib/scheduler/types.ts`.
- **Segment_Manifest_Codec**: The pure parse and serialize functions in `src/lib/dj` for the Segment_Manifest.
- **Generation_Report**: The file `content/dj-segments/generation-report.json` written by the Segment_Generator, listing per segment the provider used, validation outcome, TTS outcome, and any failure codes.
- **Segment_Length_Bounds**: The inclusive range from `DJ_SEGMENT_MIN_MS` (8000 ms) to `DJ_SEGMENT_MAX_MS` (45000 ms).
- **Dead_Air_Bound**: The constant `DEAD_AIR_BOUND_MS` (2000 ms) from the broadcast-engine spec.
- **Playback_Resolver**: The module in `src/lib/scheduler` that returns what is on air, as defined in the broadcast-engine spec.
- **Speech_Fallback_Player**: The client module that reads stored segment text aloud with the browser `speechSynthesis` API when the Playback_Resolver reports `speech-fallback`.
- **Request_Record**: A listener request that the `requests` feature has accepted to air, with request id, allowed display name, moderated dedication text (possibly empty), and requested Catalog_Track file.
- **Request_Read_Composer**: The pure function in `src/lib/dj` that builds the spoken text of a `request-read` segment from a Request_Record, a Persona and the License_Manifest.

## Requirements

### Requirement 1: Persona definitions

**User Story:** As the station operator, I want each host defined in a content file, so that each Program_Block has a distinct, consistent voice.

#### Acceptance Criteria

1. THE Station SHALL provide at least two Persona files under `content/personas/`: `evening-host` for the `evening` Program_Block and `late-night-host` for the `late-night` Program_Block.
2. THE Persona_Loader SHALL accept a Persona file only when the file contains a persona id, a Program_Block id, a fictional display name, a tone description, a list of style rules, a maximum word count, at least one Fallback_Line per Segment_Kind used by that Persona, and a voice id for each TtsProvider in use.
3. IF a Persona file is missing a required field or has a field of the wrong type, THEN THE Persona_Loader SHALL return an error naming the file and the field.
4. THE Persona_Loader SHALL report an error for each Block_Config Program_Block whose persona id has no matching Persona file.
5. THE Persona_Loader SHALL report an error for each Persona whose Program_Block id differs from the Program_Block that Block_Config assigns to that persona id.
6. THE Persona_Loader SHALL report an error for each Persona whose maximum word count would yield an Estimated_Duration above `DJ_SEGMENT_MAX_MS`.

### Requirement 2: LLM provider interface and selection

**User Story:** As a developer, I want DJ copy generation behind one interface with free-tier backends and a mock, so that the project runs without any key and I can switch providers with one variable.

#### Acceptance Criteria

1. THE LLM_Factory SHALL return a Cloudflare Workers AI, Groq, Gemini or Mock_LlmProvider according to the value of the `LLM_PROVIDER` environment variable.
2. IF `LLM_PROVIDER` is unset or has an unrecognized value, THEN THE LLM_Factory SHALL return the Mock_LlmProvider and log a warning that names the received value.
3. IF the selected LlmProvider's required environment variables are missing, THEN THE LLM_Factory SHALL return the Mock_LlmProvider and log a warning that names the missing variable without printing any secret value.
4. THE Segment_Generator and the Request_Read_Composer SHALL depend only on the LlmProvider interface, with the LLM_Factory as the single place that constructs a concrete LlmProvider.
5. THE Mock_LlmProvider SHALL return identical copy for identical Copy_Prompts.
6. THE Mock_LlmProvider SHALL return copy that passes the Copy_Validator for every valid Copy_Prompt.
7. IF a network LlmProvider call fails, times out after 20 seconds, or returns a rate-limit response, THEN THE Segment_Generator SHALL record the failure code in the Generation_Report and use the Fallback_Line for that segment.
8. THE Segment_Generator SHALL send no more than one LlmProvider request per second to a network LlmProvider, so that runs stay within free-tier rate limits.

### Requirement 3: Copy prompt construction

**User Story:** As the station operator, I want every LLM prompt to carry the persona and the exact allowed names, so that generated copy stays in character and on catalog.

#### Acceptance Criteria

1. WHEN the Segment_Generator builds a Copy_Prompt, THE Segment_Generator SHALL include the persona card, the Segment_Kind, the Allowed_Mentions, the maximum word count of the Persona, the minimum word count `MIN_WORDS_FOR_SEGMENT` (or the maximum when that is lower), and the Content_Rules.
2. THE Segment_Generator SHALL set the Allowed_Mentions of each segment only from License_Manifest title and artist strings of Catalog_Tracks.
3. WHEN a Segment_Kind is `station-ident`, THE Segment_Generator SHALL build a Copy_Prompt with empty Allowed_Mentions.
4. WHEN a Segment_Kind is `hand-off`, THE Segment_Generator SHALL build the Copy_Prompt from the `late-night-host` Persona.

### Requirement 4: Copy validation

**User Story:** As the station operator, I want generated copy checked before it is voiced, so that hosts never invent tracks, read ads, or run long.

#### Acceptance Criteria

1. WHEN candidate copy is received, THE Copy_Validator SHALL accept the copy only when the copy has at least one word and no more words than the Persona maximum word count.
2. THE Copy_Validator SHALL accept a Segment_Script only when every Track_Mention in its `mentions` list is an exact string in its Allowed_Mentions.
3. THE Copy_Validator SHALL accept a Segment_Script only when every Track_Mention in its `mentions` list appears verbatim in the script text.
4. IF candidate copy contains a quoted phrase that is not an exact string in its Allowed_Mentions or the Station name, THEN THE Copy_Validator SHALL reject the copy with the violation code `unknown-mention`.
5. IF candidate copy matches any entry of the Banned_Terms list, THEN THE Copy_Validator SHALL reject the copy with the violation code `banned-term` and the matched entry.
6. IF candidate copy contains a URL, an email address, or markup, THEN THE Copy_Validator SHALL reject the copy with the violation code `disallowed-format`.
7. WHEN the Copy_Validator rejects candidate copy, THE Segment_Generator SHALL replace the copy with a Fallback_Line of the same Persona and Segment_Kind and record the violation codes in the Generation_Report.
8. FOR ALL candidate copy strings and Copy_Prompts, THE Copy_Validator SHALL return either accepted copy that satisfies criteria 1 to 6 or a non-empty list of violation codes.
9. FOR ALL Persona files, THE Copy_Validator SHALL accept every Fallback_Line when the Allowed_Mentions contain the track strings that the Fallback_Line names.

### Requirement 5: Segment plan and script generation

**User Story:** As the station operator, I want one command that produces the full set of host segments, so that the demo is stable and reproducible.

#### Acceptance Criteria

1. THE Segment_Generator SHALL run as an npm script named `dj:generate` from Node with no browser and no Next.js server.
2. THE Segment_Generator SHALL build a Segment_Plan containing, for each Persona, at least one `intro`, one `back-announce` and one `station-ident` segment, and for the `late-night-host` Persona at least one `hand-off` segment.
3. THE Segment_Generator SHALL assign each planned segment the persona id that Block_Config assigns to the segment's Program_Block.
4. WHEN the same Persona files, Block_Config, playlist, License_Manifest, seed and Mock_LlmProvider are used, THE Segment_Generator SHALL produce an identical Segment_Plan and identical Segment_Scripts.
5. THE Segment_Generator SHALL derive each segment id deterministically from persona id, Segment_Kind and plan index, so that a rerun updates existing rows instead of adding duplicates.
6. THE Segment_Generator SHALL write each Segment_Script to a file under `content/dj-segments/`.

### Requirement 6: TTS provider interface and voice licensing

**User Story:** As the station operator, I want speech generated by free or local engines with voices that allow public use, so that the broadcast is legal and costs nothing.

#### Acceptance Criteria

1. THE TTS_Factory SHALL return a Cloudflare Workers AI, Piper or Mock_TtsProvider according to the value of the `TTS_PROVIDER` environment variable.
2. IF `TTS_PROVIDER` is unset, has an unrecognized value, or the selected TtsProvider's required environment variables or local binary are missing, THEN THE TTS_Factory SHALL return the Mock_TtsProvider and log a warning that names the cause without printing any secret value.
3. THE Segment_Generator SHALL depend only on the TtsProvider interface, with the TTS_Factory as the single place that constructs a concrete TtsProvider.
4. THE Segment_Generator SHALL synthesize speech only with a voice that has a Voice_Registry entry with `publicUseAllowed: true`, a license name and a license URL.
5. IF a Persona voice id has no Voice_Registry entry with `publicUseAllowed: true`, THEN THE Segment_Generator SHALL skip audio synthesis for that Persona, record the code `voice-not-allowed` in the Generation_Report, and keep the segments as text-only.
6. THE Voice_Registry SHALL list only synthetic voices whose model card states no cloning of a real, identifiable person.
7. THE Mock_TtsProvider SHALL write no audio file and SHALL return the Estimated_Duration of the given text.

### Requirement 7: Measured durations and length bounds

**User Story:** As a listener, I want host breaks to be short and predictable, so that talk never overruns into dead air or endless chatter.

#### Acceptance Criteria

1. WHEN a TtsProvider writes an audio file, THE Segment_Generator SHALL set the segment `durationMs` to the Measured_Duration of that file rounded to a whole millisecond.
2. WHEN a segment is text-only, THE Segment_Generator SHALL set the segment `durationMs` to the Estimated_Duration of the segment text.
3. IF a segment duration exceeds `DJ_SEGMENT_MAX_MS`, THEN THE Segment_Generator SHALL regenerate the segment with a maximum word count reduced by 25 percent, up to 2 retries.
4. IF a segment duration is still outside the Segment_Length_Bounds after the retries and after the Fallback_Line replacement of criterion 6, THEN THE Segment_Generator SHALL omit the segment from the Segment_Manifest, delete its generated audio file, and record the code `out-of-bounds` with the duration in the Generation_Report.
5. FOR ALL Segment_Manifests written by the Segment_Generator, THE Segment_Generator SHALL write only rows whose `durationMs` is an integer within the Segment_Length_Bounds.
6. IF the duration of copy from the LlmProvider is below `DJ_SEGMENT_MIN_MS`, THEN THE Segment_Generator SHALL replace the copy with a Fallback_Line of the same Persona and Segment_Kind, record the code `too-short` with the duration in the Generation_Report, and produce speech and duration for the Fallback_Line again, so that short LLM copy never removes a segment on its own.

### Requirement 8: TTS failure handling

**User Story:** As a listener, I want a failed voice render to leave a legal fallback, so that a broken TTS call never causes silence.

#### Acceptance Criteria

1. IF a TtsProvider call fails or times out after 60 seconds, THEN THE Segment_Generator SHALL record the failure code in the Generation_Report and keep the segment as a text-only row with empty `assetFile` and Estimated_Duration.
2. IF a TtsProvider call fails, THEN THE Segment_Generator SHALL delete any partial audio file for that segment.
3. WHEN the Segment_Generator finishes, THE Segment_Generator SHALL print the counts of segments with audio, text-only segments, omitted segments, and failures.
4. FOR ALL combinations of TtsProvider failures in a generation run, THE Segment_Manifest written by the Segment_Generator, when scheduled by the Scheduler, SHALL produce Schedules that satisfy the Dead_Air_Bound.

### Requirement 9: Segment manifest and license rows

**User Story:** As a developer, I want generated segments written in the existing manifest format with license rows, so that the scheduler and license guard accept them without changes.

#### Acceptance Criteria

1. THE Segment_Generator SHALL write the Segment_Manifest with the existing `SegmentRow` fields `segmentId`, `personaId`, `kind`, `assetFile`, `text`, `durationMs` and `blockId`.
2. THE Segment_Generator SHALL add to each row the optional fields `mentions` (list of Track_Mention strings) and `generator` (LlmProvider and TtsProvider names), and the Scheduler SHALL ignore fields it does not read.
3. WHEN the Segment_Generator writes an audio file under `public/audio/dj/`, THE Segment_Generator SHALL write, in the same run, a License_Manifest row for that file with `kind: dj`, `license: "generated"`, `allowed: true`, a `generator` value of the form `<provider>:<voice id>`, and the Voice_Registry license URL as `sourceUrl`.
4. WHEN the Segment_Generator removes or omits a segment that has an audio file, THE Segment_Generator SHALL remove both the audio file and its License_Manifest row.
5. THE Segment_Generator SHALL write the Segment_Manifest and License_Manifest only after all segments are processed, so that an interrupted run leaves the previous files unchanged.
6. THE Segment_Generator SHALL keep Segment_Manifest rows with `segmentId` values outside the Segment_Plan unchanged.
7. THE Segment_Manifest_Codec SHALL parse a Segment_Manifest JSON document into a `SegmentManifest` value and return a descriptive error naming the row index and field for invalid input.
8. THE Segment_Manifest_Codec SHALL serialize a `SegmentManifest` value into JSON with rows sorted by `segmentId` and two-space indentation.
9. FOR ALL valid `SegmentManifest` values, parsing the serialized JSON SHALL produce an equivalent value (round-trip property).
10. FOR ALL Segment_Manifests written by the Segment_Generator, THE Segment_Generator SHALL write only rows whose `personaId` equals the persona id that Block_Config assigns to the row's `blockId`.

### Requirement 10: Runtime speech fallback

**User Story:** As a listener, I want the host to still speak when a segment audio file is missing, so that the break is not lost.

#### Acceptance Criteria

1. WHEN the Playback_Resolver returns a DJ_Segment_Slot with `speech-fallback` status, THE Speech_Fallback_Player SHALL speak the stored segment text with the browser `speechSynthesis` API, starting at the current offset rounded to the nearest sentence start.
2. WHEN the DJ_Segment_Slot end time is reached, THE Speech_Fallback_Player SHALL cancel any ongoing speech.
3. IF the browser `speechSynthesis` API is unavailable or reports an error, THEN THE Speech_Fallback_Player SHALL report the failure to the Playback_Resolver so that the Playback_Resolver substitutes a Fallback_Item as defined in broadcast-engine Requirement 6.
4. THE Speech_Fallback_Player SHALL select a browser voice by the language code `en` only and SHALL leave the browser default voice in place when no English voice is available.
5. WHILE speech fallback is active, THE Station SHALL show the stored segment text as the now-playing text.
6. THE Speech_Fallback_Player SHALL reside in `src/components/radio` or a client-only module, and the modules in `src/lib/dj` SHALL import no browser globals.

### Requirement 11: Listener request reads

**User Story:** As a listener, I want the host to read my accepted request on air in character, so that the request line feels real.

#### Acceptance Criteria

1. WHEN the Request_Read_Composer receives a Request_Record, THE Request_Read_Composer SHALL build the request-read text only from a Persona request-read template, the Request_Record allowed display name, the moderated dedication text, and the License_Manifest title and artist of the requested Catalog_Track.
2. THE Request_Read_Composer SHALL use the Persona of the Program_Block that contains the start time of the request-read slot.
3. IF the requested file is not a Catalog_Track, THEN THE Request_Read_Composer SHALL return an error with the code `track-not-in-catalog` and no text.
4. IF the composed text would have an Estimated_Duration above `DJ_SEGMENT_MAX_MS`, THEN THE Request_Read_Composer SHALL drop the dedication text and compose again, and IF the text is still too long, THEN THE Request_Read_Composer SHALL return an error with the code `too-long`.
5. IF the composed text has an Estimated_Duration below `DJ_SEGMENT_MIN_MS`, THEN THE Request_Read_Composer SHALL append the Persona's request-read closing line.
6. FOR ALL Request_Records with a Catalog_Track, THE Request_Read_Composer SHALL return text that contains the allowed display name and the requested track title, carries the Request_Record request id, has an Estimated_Duration within the Segment_Length_Bounds, and passes the Copy_Validator.
7. THE Request_Read_Composer SHALL produce identical output for identical Request_Records and Personas.
8. THE Request_Read_Composer SHALL run with no LlmProvider or TtsProvider call, and the spoken request read SHALL use the Speech_Fallback_Player.

### Requirement 12: Secrets, budget and purity

**User Story:** As the project owner, I want this feature to run on free tiers with no keys in the repo, so that it is safe to publish and costs nothing.

#### Acceptance Criteria

1. THE Segment_Generator, LLM_Factory and TTS_Factory SHALL read API keys only from environment variables loaded from `.env` or `.env.local`, and every variable they read SHALL be listed in `.env.example` with an empty or mock value.
2. THE Station SHALL use no environment variable with the `NEXT_PUBLIC_` prefix for any LlmProvider or TtsProvider credential.
3. THE Segment_Generator SHALL complete a full run with the Mock_LlmProvider and Mock_TtsProvider when no API key is set.
4. THE Station SHALL make no LlmProvider or TtsProvider call while serving a listener request.
5. THE modules in `src/lib/dj`, `src/lib/providers/llm` interface files and `src/lib/providers/tts` interface files SHALL import no React, Next.js, or browser-global modules.
6. THE Station SHALL have fast-check property-based tests for Copy_Validator acceptance, no invented Track_Mentions, Segment_Length_Bounds of written rows, persona and Program_Block agreement, Segment_Manifest round-trip, Request_Read_Composer fidelity, Mock_LlmProvider determinism, and the Dead_Air_Bound under TTS failures.
7. THE Station SHALL run all tests for this feature with mock providers and without network access.
