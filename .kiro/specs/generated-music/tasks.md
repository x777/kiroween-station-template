# Implementation Plan: Generated music

## Overview

Build the station's own instrumental catalog bottom-up. First the optional `complete` method on `LlmProvider` and the `MusicProvider` interface with the ComfyUI (MiniMax-Music3) and mock providers. Then the pure music library in `src/lib/music` (briefs, captions, catalog merge, generation, credit), each with its fast-check property next to the code, and the `npm run music:generate` script that does all file I/O. Last, extend the existing specs where they meet the new tracks: track intros in the Segment_Plan (ai-dj-tts), intro and track pairing in the scheduler (broadcast-engine), the Request_Selector (listener-requests) and the credit line in the radio UI (retro-radio-ui).

Existing rules are reused and not redefined: the Copy_Validator and Fallback_Lines, the closed-world licence index and licence guard, the dead-air bound and the Air_Log overlay. Property tests are required by steering, so none is optional. Each property file is tagged `// Feature: generated-music, Property N: <title>` and runs at least 100 cases.

## Tasks

- [x] 1. LLM `complete` for free-form prompts
  - Add `TextRequest { system, user, maxTokens }` and the optional `complete?(request)` to `src/lib/providers/llm/types.ts`
  - Ollama and the three network providers build one chat request for both `generate` and `complete`; the mock has no `complete`
  - Example tests in `src/lib/providers/llm/ollama.test.ts` and `src/lib/providers/llm/network.test.ts`
  - _Requirements: 1.2, 1.3_

- [x] 2. MusicProvider interface and providers in `src/lib/providers/music`
  - [x] 2.1 `types.ts`: `MusicProvider { name, model, generate(request, signal) }`, `MusicRequest { caption, lyrics, durationSec, seed }`
    - _Requirements: 2.1_
  - [x] 2.2 `comfyui.ts`: `parseLocalUrl`, `minimaxGraph` (the official MiniMax-Music3 text-to-music graph, MP3 128k out), `MINIMAX_FILES`, `ComfyUiMusicProvider` (POST `/prompt`, poll `/history`, GET `/view`, `ready()` checks the Music3 nodes and model files, timeout of max(20 min, 30 s per requested second) followed by `/interrupt`)
    - _Requirements: 2.5_
  - [x] 2.3 `mock.ts`: seeded soft chords as 8 kHz 8-bit mono WAV, computed only from the request
    - _Requirements: 2.6_
  - [x] 2.4 `factory.ts`: `createMusicProvider` reads `MUSIC_PROVIDER` (`comfyui` | `mock`) and `COMFYUI_HOST` (empty = `http://127.0.0.1:8188`); anything invalid or not loopback falls back to the mock with one warning
    - _Requirements: 2.5, 2.6, 8.2_
  - [x] 2.5 Example tests in `src/lib/providers/music/comfyui.test.ts` (graph, polling and download, errors, timeout and `/interrupt`, `ready()`, factory, mock determinism)
  - [x] 2.6 Write property test for the loopback-only host
    - File: `src/lib/providers/music/comfyui.gm-p05-loopback.property.test.ts`
    - **Property 5: The music server is only ever this machine**
    - **Validates: Requirements 2.5**

- [x] 3. Pure music library in `src/lib/music`
  - [x] 3.1 `constants.ts` (`HOUSE_BAND`, `CC0_DEED_URL`, `MUSIC_MIN_MS`, `MUSIC_MAX_MS`, `DEFAULT_TRACK_SECONDS`, `DEFAULT_TRACK_COUNTS`, `BLOCK_BPM`, `BRIEF_ATTEMPTS`, field limits) and `types.ts`
    - _Requirements: 1.1, 1.4, 2.4_
  - [x] 3.2 `brief.ts`: `planTracks`, `trackIdFor`, `briefRequest` (JSON-only reply, block style, host tone, tempo range, `slotHints`, used titles and title words), `parseBrief`, `titleCase`, `briefViolations`, `templateBrief`, `resolveBrief`
    - _Requirements: 1.1 to 1.4_
  - [x] 3.3 `caption.ts`: `musicCaption` (instrumental, tempo, mood, instruments, no title) and `instrumentalLyrics` (3 to 12 bare section tags)
    - _Requirements: 2.1, 2.2_
  - [x] 3.4 Write property test for instrumental-only requests
    - File: `src/lib/music/caption.gm-p02-instrumental.property.test.ts`
    - **Property 2: The music model is only ever asked for instrumentals**
    - **Validates: Requirements 2.1, 2.2**
  - [x] 3.5 `catalog.ts`: `mergeGeneratedMusic`, `licenseRowFor`, `parseMusicCatalog`, `serializeMusicCatalog`, `isGeneratedFile`, `generatedFileFor`, `EMPTY_CATALOG`, `MODEL_DISPLAY`
    - _Requirements: 3.1, 3.2, 3.4_
  - [x] 3.6 Write property test for catalog consistency
    - File: `src/lib/music/catalog.gm-p03-consistency.property.test.ts`
    - **Property 3: Every written track is licensed, listed once and placed in its block**
    - **Validates: Requirements 3.1, 3.2, 3.4**
  - [x] 3.7 `generate.ts`: `prepareBriefs` (reserves titles of music that is not replaced, reuses still-valid cached briefs, template brief after two failed attempts) and `renderTracks` (render, measure, bounds, merge, report)
    - _Requirements: 1.2 to 1.5, 2.3, 2.4, 3.3_
  - [x] 3.8 Write property test for brief validity
    - File: `src/lib/music/brief.gm-p01-valid.property.test.ts`
    - **Property 1: Every planned track gets a valid, unique brief**
    - **Validates: Requirements 1.2 to 1.5**
  - [x] 3.9 Write property test for bounded audio
    - File: `src/lib/music/generate.gm-p04-bounded.property.test.ts`
    - **Property 4: Only measured audio inside the bounds is ever written**
    - **Validates: Requirements 2.3, 2.4**
  - [x] 3.10 `credits.ts`: `generatedMusicCredit(manifest)` names the model only while allowed generated music is in the manifest
    - _Requirements: 7.1_
  - [x] 3.11 Test fakes in `src/lib/music/testing/fakes.ts`; example tests in `src/lib/music/brief.test.ts` (plan ids and seeds, parsing replies in chatter or code fences, rejections, template determinism, prompt content, credit line)

- [x] 4. Script `scripts/music-generate.ts` and `npm run music:generate`
  - `parseMusicArgs` reads `--name value`, `--name=value` and `npm_config_<name>` (PowerShell drops the `--` of `npm run x -- ...`)
  - Briefs saved to `.cache/music/briefs.json` before rendering; `--briefs-only` and `--new-briefs`; `ready()` checked before the first render; renders cached by request hash under `.cache/music/audio/`
  - Commit order after every track was tried: audio, `content/licenses.json`, `content/schedule/playlist.json`, `content/music/tracks.json`, `content/music/generation-report.json`, then replaced files; exit 1 when nothing was written
  - Integration tests in `scripts/music-generate.test.ts` on a temp copy (write and licence guard, resume from cache, `--briefs-only`, `--replace-placeholders`, every render failing)
  - _Requirements: 3.3, 3.5_

- [x] 5. Track intros (ai-dj-tts extension)
  - [x] 5.1 Fields: `SegmentPlanItem.trackFile` and `trackNote`, `CopyPrompt.trackNote`, `SegmentScript.trackFile` (the manifest row's `SegmentRow.trackFile` is in task 6.1)
    - _Requirements: 4.1, 4.4_
  - [x] 5.2 `segment-plan.ts`: `IntroTrack`, `trackIntroIdFor`, `buildSegmentPlan({ ..., tracks })` appends one intro `<personaId>-intro-<trackId>` per eligible catalog track after the generic items
    - _Requirements: 4.1, 4.2_
  - [x] 5.3 `copy-prompt.ts` adds the track note and asks the host to introduce the song by name
    - _Requirements: 4.3_
  - [x] 5.4 `manifest-codec.ts` and the scheduler's segment parser keep `trackFile`; `generate.ts` writes it on rows and scripts; `scripts/dj-generate.ts` reads `content/music/tracks.json`
    - _Requirements: 4.4_
  - [x] 5.5 Write property test for one intro per track
    - File: `src/lib/dj/segment-plan.gm-p08-track-intros.property.test.ts`
    - **Property 8: Every catalog track gets exactly one intro from its block's host**
    - **Validates: Requirements 4.1 to 4.3**
  - [x] 5.6 Example tests in `src/lib/dj/track-intro.test.ts` (both parsers keep `trackFile`, `introFor` round-trips, the generator writes `trackFile`)

- [x] 6. Intro and track pairing in the scheduler (broadcast-engine extension)
  - [x] 6.1 `ScheduleItem.introFor`, `SegmentRow.trackFile`; `load-inputs.ts` and `schedule-json.ts` keep the fields; `build-schedule.ts` splits valid segments into generic ones and `trackIntros` of approved block music, offers an intro only at a mid-block DJ slot whose track fits right after it, and pushes the intro with `introFor` followed by its track; with no usable intro the candidate pool and the random draws are unchanged
    - _Requirements: 5.1 to 5.3_
  - [x] 6.2 Write property test for intro and track pairing
    - File: `src/lib/scheduler/build-schedule.gm-p06-track-intros.property.test.ts`
    - **Property 6: A track intro always leads straight into its own track**
    - **Validates: Requirements 5.1 to 5.3**

- [x] 7. Requests keep announced tracks (listener-requests extension)
  - [x] 7.1 `src/lib/requests/selector.ts` skips the music slot right after a DJ item with `introFor`
    - _Requirements: 6.1_
  - [x] 7.2 Write property test for announced slots
    - File: `src/lib/requests/selector.gm-p07-intro-slots.property.test.ts`
    - **Property 7: A request never takes the slot of an announced track**
    - **Validates: Requirements 6.1**

- [x] 8. Disclosure in the radio (retro-radio-ui extension)
  - `RadioApp.tsx` shows `generatedMusicCredit(manifest)` as visible text in `<p class="radio__credit" data-music-credit="generated">`; style in `app/globals.css`
  - _Requirements: 7.1_

- [x] 9. Configuration and guards
  - `.env.example` lists `MUSIC_PROVIDER=mock` and `COMFYUI_HOST=`; `.gitignore` adds `.cache/`
  - ESLint and the purity guard cover `src/lib/music/**` and `src/lib/providers/music/types.ts`; the music factory joins `PROVIDER_FACTORY_FILES`; the construction check covers `ComfyUiMusicProvider` and `MockMusicProvider`; the env-name check covers `MUSIC_*` and `COMFYUI_*`
  - _Requirements: 8.1, 8.2_

- [x] 10. Documentation
  - Licensing steering: when generated music is allowed and how its row looks; tech and structure steering: MusicProvider, env vars, folders
  - README section for `npm run music:generate`; usage log row
  - _Requirements: 7.2_

- [x] 11. Checkpoint
  - `npm run check` and `npm run build` pass
  - One real run on the dev PC: briefs from the local Ollama, renders on the local ComfyUI, then `npm run dj:generate` for the intros; the licence guard stays green
