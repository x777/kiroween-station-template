# Implementation Plan: Station template

## Overview

Top-level task N is migration step N of `design.md`, done in that order. Task 0 captures the Baseline_Test_Set before anything moves. Tasks 1 to 6 add npm workspaces and an empty `@station/core`, then move the engine, DJ and TTS, requests, the music pipeline with its scripts, and the radio model and UI into the core with relative imports. Tasks 7 to 9 add the Station_Config schema and validator, generalise the block grid behind a legacy-equivalence property, and route every station constant through the config, keeping today's values in a frozen legacy fixture. Tasks 10 to 12 move Godwoken Air into `apps/godwoken-air`, re-theme it and create `apps/kiro-community-radio`. Tasks 13 to 18 add the music tiers and `npm run music:setup`, the licence policy and cross-app guards, the content of both stations, the docs, the final verification and one usage-log row.

Every task ends with the gate of its step green: root `npm run check` = typecheck + lint + guards + test + test:baseline + build of every app that exists at that point (Gate R for tasks 0 to 9 with the root app, Gate G for tasks 10 and 11 with `apps/godwoken-air`, Gate GK for tasks 12 to 18 with both apps). The 458 baseline tests must stay present, enabled and passing, which `npm run test:baseline` checks through `scripts/test-baseline/moves.json`; files move with `git mv`, and every leaf that moves a test appends its prefix to `moves.json`. Property tests are required by steering, so none is optional. Each property file is tagged `// Feature: station-template, Property N: <title>` and runs at least 100 cases. No test needs Ollama, ComfyUI, a GPU or the network.

## Tasks

- [x] 0. Capture the Baseline_Test_Set
  - [x] 0.1 Write the Vitest JSON report on every `npm test`
    - Root `vitest.config.mts`: reporters `default` and `json`, with the JSON report at `test-results/vitest.json`, so one test run per check feeds `test:baseline`
    - `.gitignore` adds `test-results/`
    - _Requirements: 17.3_
  - [x] 0.2 Write `scripts/test-baseline/verify.mjs`
    - Verify mode: map each `baseline.json` entry's `file` through `moves.json` in order (a path ending in `/` maps a folder prefix) and require a passed result with the same `fullName` in the mapped file; count duplicate titles per file so `it.each` rows are not lost
    - A missing, skipped, todo or failing entry exits 1 and prints the test with its old and mapped path; success prints found and passed against the baseline plus the count of tests outside it
    - Capture mode writes `{ capturedOn, tests: [{ file, fullName }] }` from the report, with repo-relative POSIX paths
    - _Requirements: 17.3, 17.4_
  - [x] 0.3 Capture `baseline.json` and an empty `moves.json`
    - Capture from two consecutive `npm test` runs and diff them before freezing `scripts/test-baseline/baseline.json`: 458 entries, none skipped or todo
    - `scripts/test-baseline/moves.json` starts as `[]`
    - _Requirements: 17.3_
  - [x] 0.4 Write tests for `verify.mjs` with fake reports
    - `scripts/test-baseline/verify.test.ts`: all-pass, one missing, one skipped, one renamed through a `moves.json` row, and duplicate `it.each` titles; assert the exit code and the printed paths
    - Written after 0.3, so it counts as a new test on top of the 458
    - _Requirements: 17.4_
  - [x] 0.5 Add `test:baseline` and the full `check`
    - Root `package.json`: `test:baseline` = `node scripts/test-baseline/verify.mjs`; `check` = `typecheck && lint && guards && test && test:baseline && build`
    - _Requirements: 1.7, 17.2_
  - [x] 0.6 Raise the PostTaskExec timeout to 600 s
    - `.kiro/hooks/check-after-task.json`, "Full check after spec task": timeout from 300 to 600 s; the PreTaskExec typecheck hook stays as it is
    - _Requirements: 17.2_
  - [x] 0.7 Gate R green: npm run check (including test:baseline and the build of every existing app)
    - `baseline.json` holds 458 entries and `test:baseline` reports 458 of 458 passed
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 17.1, 17.2, 17.3, 17.4_

- [x] 1. npm workspaces and an empty `@station/core` package
  - [x] 1.1 Declare the workspaces and the core package
    - Root `package.json`: `"workspaces": ["packages/*", "apps/*"]`, plus `"@station/core": "*"` as a dependency while the app lives at the root
    - `packages/station-core/package.json`: `@station/core`, private, `type: module`; exports `./lib/*`, `./components/*`, `./config` and `./test/*` as TypeScript source; next, react and react-dom as `peerDependencies`
    - `packages/station-core/src/index.ts` (`export {}`) so `tsc` has an input; `npm install` updates `package-lock.json`
    - _Requirements: 1.1, 1.2_
  - [x] 1.2 Share the TypeScript settings
    - `tsconfig.base.json` holds the shared strict options; the root `tsconfig.json` extends it and excludes `packages/**` and `apps/**`; `packages/station-core/tsconfig.json` extends `../../tsconfig.base.json` and has no `@/*` path
    - `typecheck` runs `tsc --noEmit` for the root and for every member
    - _Requirements: 1.5, 1.7_
  - [x] 1.3 Run root and core Vitest projects with the shared no-network setup
    - `git mv src/test/no-network.setup.ts packages/station-core/src/test/` (a setup file, not a baseline test)
    - Root `vitest.config.mts`: `test.projects` with the root project (today's `include` and `@` alias) and the core project (`packages/station-core/src/**` and `packages/station-core/scripts/**` tests), both loading the moved setup file; the JSON report from 0.1 stays
    - `packages/station-core/vitest.config.mts` sets `passWithNoTests` until task 2
    - _Requirements: 1.7, 18.5_
  - [x] 1.4 Lint both prefixes and ban `@/*` inside the core
    - Every block of `eslint.config.mjs` lists the `src/…` and the `packages/station-core/src/…` globs, so the purity rules follow a module when it moves
    - `@/*` imports fail under `packages/station-core/**`
    - _Requirements: 1.5, 2.4_
  - [x] 1.5 Let every guard scan both prefixes
    - `run-guards.mjs` also reads `packages/station-core/src` and `packages/station-core/scripts`; the path predicates in `guards.mjs` accept `src/…`, `app/…` and `packages/station-core/src/…`, so tasks 2 to 6 need no lint or guard edit
    - `guards.mjs` exports each guard's scan folders; `scripts/hooks/guards.test.ts` stays green
    - _Requirements: 1.4, 2.4_
  - [x] 1.6 Write `scripts/hooks/guard-reach.test.ts`
    - Every guard reads at least one file from each folder it covers, wherever that folder lives, so a later move cannot leave a guard passing on nothing
    - _Requirements: 1.4, 2.4_
  - [x] 1.7 Transpile the core in the root app and build every member
    - Root `next.config.ts`: `transpilePackages: ["@station/core"]`
    - `build` runs `next build` for the root app, then `npm run build --workspaces --if-present`
    - _Requirements: 1.7, 17.2_
  - [x] 1.8 Gate R green: npm run check (including test:baseline and the build of every existing app)
    - `moves.json` is still empty
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 17.1, 17.2, 17.4_

- [x] 2. Move the engine (clock, licenses, scheduler)
  - [x] 2.1 Move the engine folders into the core
    - `git mv src/lib/{clock,licenses,scheduler}` to `packages/station-core/src/lib/`, with their tests and `testing/` folders
    - `@/…` imports inside the moved folders become relative
    - Append one folder row per module to `moves.json`
    - _Requirements: 1.2, 1.5, 17.4_
  - [x] 2.2 Point the root at the moved engine
    - Remaining root code and tests import `@station/core/lib/<module>/<file>`, including `NUM_RUNS` from `scheduler/testing/helpers`
    - `scheduler/content.test.ts` and `schedule-for-time.test.ts` read root `content/` through a deeper relative path until task 10
    - The core project drops `passWithNoTests`
    - _Requirements: 1.4, 1.8, 17.4_
  - [x] 2.3 Gate R green: npm run check (including test:baseline and the build of every existing app)
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 17.1, 17.2, 17.4_

- [x] 3. Move DJ and TTS (dj, providers/llm, providers/tts)
  - [x] 3.1 Move `src/lib/dj/**` into the core
    - `git mv` with all tests and `testing/`; `@/…` imports inside become relative; append the folder row to `moves.json`
    - _Requirements: 1.2, 1.5, 17.4_
  - [x] 3.2 Move the LLM and TTS providers into the core
    - `git mv src/lib/providers/{llm,tts}` (with the Ollama provider, `ollama-select.ts` and `testing/ollama-arbitraries.ts`), `providers/http.ts` and `providers/factory.p03-fallback.property.test.ts`; relative imports inside; `moves.json` rows
    - _Requirements: 1.2, 1.5, 10.12, 17.4_
  - [x] 3.3 Move the DJ content helper and find the repo root from its own file
    - `git mv src/test/dj-content.ts packages/station-core/src/test/`; it walks up from its own file to the `package.json` that declares `workspaces` instead of using `process.cwd()`, and still reads root `content/**` and `.kiro/steering/dj-voice.md` until task 9
    - _Requirements: 17.4, 17.5_
  - [x] 3.4 Point the root at the moved DJ and providers
    - Root music, requests and radio code, the components, `app/**` and `scripts/**` import `@station/core/lib/{dj,providers}/…`; root tests take `committedContent` and `readJson` from `@station/core/test/dj-content`
    - _Requirements: 1.4, 1.8, 17.4_
  - [x] 3.5 Gate R green: npm run check (including test:baseline and the build of every existing app)
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 17.1, 17.2, 17.4_

- [x] 4. Move requests and the route context into the core
  - [x] 4.1 Move `src/lib/requests/**` into the core
    - `git mv` with all tests and `testing/`; relative imports inside; `moves.json` row; root radio code, components and `app/api/requests/**` import `@station/core/lib/requests/…`
    - _Requirements: 1.2, 1.5, 17.4_
  - [x] 4.2 Move the route-context logic into `lib/requests/server`
    - `packages/station-core/src/lib/requests/server/handlers.ts`: `createRequestHandlers` takes `content` as a required input; the process-wide key becomes `__stationRequestHandlers`
    - `server/crypto-port.ts` holds the HMAC `CryptoPort`
    - Root `app/api/requests/_lib/context.ts` binds `loadCommittedContent()`, keeping the committed-catalog default the route tests use, and re-exports `LISTENER_TOKEN_HEADER` and `defaultRequestHandlers`; `_lib/crypto-port.ts` re-exports the core port, so `context.test.ts`, `crypto-port.p22-id.property.test.ts` and the route tests keep their paths
    - _Requirements: 1.2, 8.4, 17.4_
  - [x] 4.3 Allow `node:crypto` and `process.env` only under `lib/requests/server/**`
    - The request ESLint block and `checkRequestPurity` scope the exception to `lib/requests/server/**` under both prefixes; the provider ban still covers that folder
    - A new case in `scripts/hooks/guards.test.ts`: `node:crypto` anywhere else under `lib/requests/` still fails
    - _Requirements: 2.4, 8.4_
  - [x] 4.4 Gate R green: npm run check (including test:baseline and the build of every existing app)
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 17.1, 17.2, 17.4_

- [x] 5. Move the music pipeline and the scripts
  - [x] 5.1 Move the music library and the music providers into the core
    - `git mv src/lib/providers/music` and `src/lib/music` (with `testing/`) into `packages/station-core/src/lib/`; relative imports inside; `moves.json` rows; root importers such as `RadioApp.tsx` (credit line) import `@station/core/lib/…`
    - _Requirements: 1.2, 1.5, 17.4_
  - [x] 5.2 Move the generation and Ollama scripts into the core
    - `git mv scripts/{dj-generate,music-generate,ollama-setup,ollama-probe}.ts` with their tests to `packages/station-core/scripts/`; the core `tsconfig.json` includes `scripts/**`; `moves.json` rows
    - Root `dj:generate` and `music:generate` run `tsx packages/station-core/scripts/<name>.ts --station .`; `ollama:setup` keeps its name and runs the moved script
    - _Requirements: 1.2, 10.12, 17.4_
  - [x] 5.3 Add `--station <dir>` and load env from the workspace root
    - `packages/station-core/scripts/station-arg.ts` reads `--station <dir>`, `--station=<dir>` and `npm_config_station` (PowerShell drops the `--`), defaults to the working directory, and maps the result onto the existing `main({ root })` of `dj-generate` and `music-generate`
    - The scripts load `.env.local` and `.env` from the workspace root (the `package.json` with `workspaces`) instead of `scripts/..`; the baseline script tests pass `root` explicitly and run from the repo root until task 10
    - _Requirements: 1.6, 13.5_
  - [x] 5.4 Move the placeholder audio script and its tone list
    - `git mv scripts/generate-placeholder-audio.mjs packages/station-core/scripts/`; it takes `--station <dir>` (argv or `npm_config_station`) and reads its tones from `<station>/content/music/placeholders.json`, where today's list moves
    - _Requirements: 1.6, 13.2_
  - [x] 5.5 Write unit tests for the `--station` flag
    - `packages/station-core/scripts/station-arg.test.ts`: `--station x`, `--station=x`, `npm_config_station`, the working-directory default, and env files read from the workspace root
    - _Requirements: 1.6_
  - [x] 5.6 Gate R green: npm run check (including test:baseline and the build of every existing app)
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 17.1, 17.2, 17.4_

- [x] 6. Move the radio model and components
  - [x] 6.1 Move `src/lib/radio/**` into the core with a pure content builder
    - `git mv` with all tests and `testing/`; relative imports inside; `moves.json` row
    - `lib/radio/content.ts` keeps only the pure `radioContentFrom(inputs)`; its JSON imports move to a root `src/station-content.ts`
    - _Requirements: 1.2, 1.8, 2.4_
  - [x] 6.2 Move `src/components/radio/**` into the core UI
    - `git mv` to `packages/station-core/src/components/radio/` with all tests; `moves.json` row; `RadioApp` and `useStationSession` take the content as a prop
    - _Requirements: 1.2, 1.8_
  - [x] 6.3 Add the client entry `app/station-radio.tsx`
    - `"use client"`; it imports `src/station-content.ts` itself and renders `RadioApp`, because the content holds functions (the licence index) that a server page cannot pass; `app/page.tsx` keeps passing only the serialisable `initial`
    - _Requirements: 1.8, 13.1, 13.3_
  - [x] 6.4 Add the `radio-content` test helper
    - `packages/station-core/src/test/radio-content.ts` exports `loadRadioContent`, reading root `content/` until task 10; `program.test.ts`, `now-playing-text.test.ts` and `station-session.test.ts` change only their import line
    - _Requirements: 17.4, 17.5_
  - [x] 6.5 Gate R green: npm run check (including test:baseline and the build of every existing app)
    - The root build still prerenders the page
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 17.1, 17.2, 17.4_

- [x] 7. Config schema, validator, `defineStation` and `createStation`
  - [x] 7.1 Write the Config_Schema types and `defineStation`
    - `packages/station-core/src/lib/config/schema.ts`: `StationConfig` and its parts (`BlockGridEntry`, `PersonaConfig`, `SegmentTypeConfig`, `MusicConfig`, `SkinConfig`, `PaletteTokens`, `SiteCopy`, `RequestRulesConfig`, `ProceduralPreset`), `StationContent`, `StationLinesFile`, `TuneFile`, `ValidStationConfig` and `ConfigError`, as in the design
    - `define-station.ts`: `defineStation` returns its argument (types only); `index.ts` re-exports the types and `defineStation` for `@station/core/config`
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 3.7, 3.8, 3.9, 3.10, 3.11_
  - [x] 7.2 Write the pure `validateStationConfig`
    - `lib/config/validate.ts`: hand-written and total, with no network, file-system or provider access; returns `{ ok: true, config }` or `{ ok: false, errors }`
    - The twelve checks in the design order: shape and unknown top-level keys, identity, dial, grid, persona and theme references, segment kinds, contrast (existing `contrastRatio`), request limits, music, loopback-only `music.comfyui.url`, copy lengths
    - Plain-English messages that start with the Field_Path, as in the design examples
    - _Requirements: 4.1, 4.2, 4.4, 4.5, 5.1, 5.2, 9.2, 10.5, 11.2_
  - [x] 7.3 Write the Block_Grid adapter
    - `lib/config/block-grid.ts`: maps `blocks[]` to the scheduler's block input with each block's id, name, `start`, `personaId`, `themeName`, `showLabel`, `handOffIn`, `overrunMs`, `beds`, `playlistRules`, `segmentKinds` and `requestCadence`; `normalizeBlocks` (8.2) turns the starts into windows
    - _Requirements: 3.4, 5.1_
  - [x] 7.4 Write `createStation` and the loader's cross-file checks
    - `lib/config/create-station.ts`: validates first and throws with the whole Field_Path list; parses content with the existing parsers; merges each `PersonaConfig` with its lines file into today's `Persona`, so `parsePersona` and `buildCopyPrompt` stay unchanged; returns `Station { config, program, personas, personaNames, rules, skin, requests }`
    - Cross-file checks in the `ConfigError` shape: persona and segment `linesFile` present in `content` and parsable, playlist block ids in the grid, moderation file present and parsable
    - `index.ts` re-exports the validator, the adapter, `createStation` and the `station:validate` helper for tests; nothing calls `createStation` at runtime yet
    - _Requirements: 3.11, 4.3, 7.1_
  - [x] 7.5 Write the config generators
    - `lib/config/testing/arbitraries.ts`: valid configs (1 to 8 blocks with unique starts, personas, contrast-safe palettes, declared segment kinds, positive limits, briefs) and a catalogue of single-field breaks, each recording its expected Field_Path: dial out of band or off-step, bad `HH:MM`, duplicate start, unknown persona id, unknown theme, undeclared segment kind, low-contrast pair, non-positive request limit, non-loopback ComfyUI url, over-long notice or guide copy
    - _Requirements: 4.4, 18.2_
  - [x] 7.6 Write property test for validator totality
    - File: `packages/station-core/src/lib/config/validate.st-p01-totality.property.test.ts`
    - **Property 1: Validator totality**
    - **Validates: Requirements 4.1, 4.2, 4.4, 4.5**
    - _Requirements: 4.1, 4.2, 4.4, 4.5_
  - [x] 7.7 Write property test for invalid configs naming the mutated field
    - File: `packages/station-core/src/lib/config/validate.st-p02-field-path.property.test.ts`
    - **Property 2: Invalid config names the mutated field**
    - **Validates: Requirements 4.2, 5.2, 18.2**
    - _Requirements: 4.2, 5.2, 18.2_
  - [x] 7.8 Write example tests for the messages and the cross-file checks
    - `lib/config/validate.test.ts`: the design's example messages (station outside the band, a step that cannot reach the station, `"24:00"`, duplicate start, unknown `personaId`, low contrast)
    - `lib/config/create-station.test.ts`: missing lines file, playlist with an unknown block id, unparsable moderation file; `createStation` throws with every error
    - _Requirements: 4.2, 4.3_
  - [x] 7.9 Gate R green: npm run check (including test:baseline and the build of every existing app)
    - Both properties run at 100 runs
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 17.1, 17.2, 17.4_

- [x] 8. Generalised block grid: equivalence property first, then the swap
  - [x] 8.1 Freeze today's two-block resolver as a test-only oracle
    - `packages/station-core/src/lib/scheduler/testing/block-grid-legacy.ts`: verbatim copies of today's `resolveBlockIntervals` and the helpers' `lateWindow` and `lateOccurrence`
    - _Requirements: 5.5, 17.4_
  - [x] 8.2 Write `normalizeBlocks` and an N-block resolver beside the current one
    - `lib/scheduler/block-grid.ts`: `normalizeBlocks(config): NormalizedBlockConfig` gives a grid sorted `[start, nextStart)` windows, the latest wrapping past midnight; a legacy config keeps its `window` block, gives the complement `[windowEnd, windowStart)` and maps `lateNightOverrunMs` onto the window block's `overrunMs`
    - The N-block resolver expands every window from the previous midnight to two days later and sorts the intervals; `resolveBlockIntervals` does not switch yet
    - _Requirements: 5.1, 5.5_
  - [x] 8.3 Write property test for legacy equivalence (green before the swap)
    - File: `packages/station-core/src/lib/scheduler/block-grid.st-p05-legacy-equivalence.property.test.ts`
    - Random legacy inputs from `arbScheduleInputs`: equal intervals from the new path and the oracle, and an identical `Schedule` from `buildSchedule` on either interval source
    - **Property 5: Legacy equivalence**
    - **Validates: Requirements 5.5, 17.4**
    - _Requirements: 5.5, 17.4_
  - [x] 8.4 Swap the engine to the N-block grid and widen `BlockId`
    - `resolveBlockIntervals(date, config)` runs `normalizeBlocks` and the N-block resolver with its signature kept; `blockAt` and `intervalAt` are unchanged; `BlockId` widens to `string`
    - `buildSchedule` builds a `Map<BlockId, BlockRuntime>` from `config.blocks` and bounds each block's overrun by `min(dayEnd, iv.endMs + overrunBound(b))` with `overrunBound(b) = b.overrunMs ?? longestApprovedTrack(b)`; `lateNightWindow` stays only for the oracle
    - Each shrunk counterexample becomes a regression example in a new test file
    - _Requirements: 5.1, 5.3, 5.5_
  - [x] 8.5 Turn the `Record<BlockId, …>` tables into string-keyed lookups
    - `BLOCK_NAME` (`radio/now-playing-text.ts`), `DEFAULT_TRACK_COUNTS` and `BLOCK_BPM` (`music/constants.ts`) and `BLOCK_STYLE` (`music/brief.ts`) keep the legacy keys behind string-keyed lookups; output for `evening` and `late-night` is unchanged
    - _Requirements: 2.5, 5.5_
  - [x] 8.6 Generalise the late-night hand-off to `handOffIn` blocks
    - `blockRuntime.startSegment` prefers `findHandOff` in blocks with `handOffIn`; `buildSegmentPlan` plans `hand-off` for those blocks (was `blockId !== "late-night"`); `checkPersonas` keeps its signature and requires a `hand-off` fallback line for each of them; the selector's `isHandOffSlot` protects their opening slot; the legacy late-night block normalises to `handOffIn: true`
    - Example tests for the `checkPersonas` rule and a grid with two hand-off blocks
    - _Requirements: 6.2, 7.5_
  - [x] 8.7 Hand the normalised grid from `createStation` to the scheduler
    - `createStation` passes the adapter output (7.3) through `normalizeBlocks` into the `ProgramContext`
    - _Requirements: 3.4, 5.3_
  - [x] 8.8 Write property test for grid tiling
    - File: `packages/station-core/src/lib/scheduler/block-grid.st-p03-tiling.property.test.ts`
    - **Property 3: Grid tiles the day**
    - **Validates: Requirements 5.1**
    - _Requirements: 5.1_
  - [x] 8.9 Write property test for a valid day schedule
    - File: `packages/station-core/src/lib/scheduler/build-schedule.st-p04-valid-day.property.test.ts`
    - Random grids of 1 to 8 blocks with generated playlists, beds, segments and personas consistent with the config
    - **Property 4: Valid day schedule**
    - **Validates: Requirements 5.3, 5.4, 18.1**
    - _Requirements: 5.3, 5.4, 18.1_
  - [x] 8.10 Write property test for persona and theme following the block
    - File: `packages/station-core/src/lib/scheduler/block-grid.st-p06-persona-theme.property.test.ts`
    - **Property 6: Persona and theme follow the block**
    - **Validates: Requirements 7.5, 9.1**
    - _Requirements: 7.5, 9.1_
  - [x] 8.11 Run the broadcast-engine properties p05 to p18 on multi-block grids
    - New files `<module>.st-grid-pNN-<slug>.property.test.ts` next to the originals reuse each property's check on random multi-block grids, tagged `// Feature: station-template, multi-block run of broadcast-engine Property N: <title>`; the baseline p05 to p18 files stay unchanged on the legacy inputs
    - _Requirements: 5.3, 5.4, 6.5_
  - [x] 8.12 Gate R green: npm run check (including test:baseline and the build of every existing app)
    - The new properties run at 100 runs
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 17.1, 17.2, 17.4_

- [x] 9. Route station constants through the config
  - [x] 9.1 Write the legacy fixture config and freeze `globals.css`
    - `packages/station-core/src/test/fixtures/legacy-station/station.config.ts`: today's values from the design's Defaults table, copied verbatim before the constants go (identity and site metadata, the FM dial, seed `godwoken-air`, the evening and late-night blocks, personas with today's `tone`, `styleRules`, `maxWords` and voices, the base segment types, house band, credit sentence with `{model}`, per-block briefs, palettes, the nine notices, the Wisp guide, control labels, request limits)
    - `fixtures/legacy-station/globals.css`: a frozen copy of `app/globals.css`
    - _Requirements: 2.5, 17.5_
  - [x] 9.2 Add the root `station.config.ts` and `src/station.ts`
    - Root `station.config.ts` holds the same values through `defineStation`; `src/station.ts` calls `createStation({ config, content })` and replaces `src/station-content.ts` and the parsing in `app/api/requests/_lib/content.ts`
    - `app/page.tsx`, `app/station-radio.tsx` and `_lib/content.ts` read `src/station.ts`; `app/layout.tsx` takes its `metadata` title and description from `site`
    - `src/station.test.ts`: the root config validates and deep-equals the legacy fixture config (replaced in task 11)
    - _Requirements: 2.3, 4.3, 9.1_
  - [x] 9.3 Read runtime Voice_Rules from `content/dj/voice-rules.md`
    - `content/dj/voice-rules.md` holds the body of `.kiro/steering/dj-voice.md` verbatim; `dj-generate`, `music-generate` and `dj-content.ts` read it through the unchanged `stripFrontMatter` and `buildContentRules`; the steering file stays agent guidance only
    - _Requirements: 7.2, 7.3, 7.4_
  - [x] 9.4 Split persona prose from persona config
    - `content/personas/*.json` keep only `fallbackLines` and `requestRead`; `tone`, `styleRules`, `maxWords` and each persona's voices now live only in `personas[]` of the configs; `voices.json` stays content
    - `content/schedule/block-config.json` stays as the legacy `StationContent.blockConfig`, mirrored by `blocks[]`; the 600000 ms overrun stays a core default
    - `dj-content.ts` builds `committedContent()` personas through the `createStation` merge, so the persona tests stay byte-identical; example tests for the merge
    - _Requirements: 3.5, 7.1_
  - [x] 9.5 Load the station config in the scripts
    - `dj-generate` and `music-generate` import `<station>/station.config.ts` or take a config injected into `main`, then run `validateStationConfig` and the cross-file checks, including manifest media under `<station>/public/audio/`, before any provider call or write
    - The baseline script tests inject the legacy fixture config (context line only); without a config file the music tier keeps today's env-only behaviour
    - _Requirements: 4.3, 7.1_
  - [x] 9.6 Remove the DJ and scheduler station constants
    - `STATION_NAME` (`dj/constants.ts`) and `STATION_SEED` (`scheduler/constants.ts`) leave non-test core source; the mock LLM and the Copy_Validator take the station name from the prompt and the content rules; the base schedule seed comes from `config.seed`
    - Baseline tests and `testing/` helpers that assert the quoted name, such as `copy-validator.p08`, read it from the fixture context (import or context line only)
    - _Requirements: 2.1, 2.3, 3.3, 7.4_
  - [x] 9.7 Pass a `DialSpec` to the dial functions
    - `DialSpec { band, min, max, step, page, station, lockOnHalfWidth }` in integer band units goes to `clampTenths`, `quantizeMhz`, `stepDial`, `dragDial`, `isLockedOn`, `formatFrequency`, `dialValueText` and `tenthsToMhz`; `DIAL_MIN_TENTHS`, `DIAL_MAX_TENTHS`, `DIAL_STEP_TENTHS`, `STATION_FREQUENCY_TENTHS`, `LOCK_ON_HALF_WIDTH_TENTHS` and the implicit FM band leave the core, and only `DIAL_PAGE_TENTHS` keeps a core default
    - Formatting switches on `band` (AM "1110 kc" with `labels.dialUnit`, FM "96.6 MHz"); `dialValueText` still names the station when locked on; rui-p06 to p08 and `station-session.test.ts` pass the legacy spec explicitly
    - _Requirements: 2.1, 3.2, 9.3_
  - [x] 9.8 Write property test for dial stepping on AM and FM
    - File: `packages/station-core/src/lib/radio/dial.st-p08-stepping.property.test.ts`
    - **Property 8: Dial stepping is exact for AM and FM**
    - **Validates: Requirements 3.2, 9.3**
    - _Requirements: 3.2, 9.3_
  - [x] 9.9 Take music identity and briefs from the config
    - `HOUSE_BAND`, the catalog-row notes, `BLOCK_BPM`, `BLOCK_STYLE` and the `BANK` word bank of `brief.ts` leave the core for `music.houseBand` and `music.briefs.<block>` (`style`, `bpm`, `moods`, `instruments`, `titleWords`, `fallbackSuffix`, `count`); `DEFAULT_TRACK_COUNTS` stays a core default
    - `generatedMusicCredit(manifest, creditText)` renders `music.creditText`; the ComfyUI `client_id` and output prefix become `"station-core"` (not part of the render-cache key)
    - `catalog.gm-p03` and `brief.test.ts` take `HOUSE_BAND` and the credit text from the fixture config (import line only; same output)
    - _Requirements: 2.1, 3.7_
  - [x] 9.10 Neutralise the notices and the guide copy
    - `haunted-messages.ts` becomes `notices.ts`, which re-exports `HAUNTED_CODES`, `hauntedMessage`, `hauntedText`, `activeCondition` and `HAUNTED_MESSAGE_MAX`; the words come from `skin.copy.notices`
    - `guide.ts` keeps `guideReducer` and `GUIDE_ORDER`; `GUIDE_TEXT` becomes `skin.copy.guide`; `guide.test.ts` and the rui-p10 test read the fixture copy
    - _Requirements: 2.1, 9.4_
  - [x] 9.11 Drive themes, show names and now-playing text from the config
    - `PALETTES`, the theme names and the `"late-night"` flag leave the core: `themeFlag` and `themeName` take the `blockId → themeName` mapping (no core default); show names come from `blocks[].name` and the show label from `blocks[].showLabel` (replacing `BLOCK_NAME` and `lateNightLabel`); `STATION_DISPLAY_NAME` gives way to `identity.name`; now-playing stays visible as text
    - The debug preview jump (`nextLateNightStart`, `jumpOffset`, `jumpToLateNight`) goes to the next occurrence of the block whose theme differs from the default (late night for the legacy config); rui-p05, rui-p12, `palette.test.ts` and `now-playing-text.test.ts` take the mapping and strings from the fixture
    - _Requirements: 2.1, 7.5, 9.1, 9.6_
  - [x] 9.12 Take control text, effects and the storage prefix from the config
    - `TuningDial` and `RadioCabinet` text from `skin.copy.labels` and `identity.name`; effect classes (`tubeGlow`, `grain`, `scanlines`, `cursorBlink`) toggle on the cabinet from `skin.effects`; the lamp keeps its text label
    - The `godwoken-air:` storage-key prefix in `request-slip-controller.ts` becomes a slug of `identity.name` (same value, so stored keys keep working); `request-slip-controller.test.ts` reads the fixture context
    - _Requirements: 2.1, 9.1, 9.6_
  - [x] 9.13 Split `globals.css` into `radio.css` and `skin.css`
    - Core `src/components/radio/radio.css` holds the structure and is exported as `"./components/radio/radio.css"`; root `app/skin.css` holds the `--radio-*` values per `[data-theme="<name>"]`, the font stacks and the effect styles; the `CSS_VARS` token map stays in core
    - Skin-variable test: the `skin.css` variables equal `skin.themes`; `palette.test.ts` reads the frozen fixture `globals.css`
    - _Requirements: 9.1, 9.5_
  - [x] 9.14 Read request limits and cadence from `RequestRules`
    - `lib/requests/rules.ts`: `RequestRules` and `DEFAULT_REQUEST_RULES` with today's values, sourced from the existing `DISPLAY_NAME_MAX` to `QUEUE_CAPACITY` constants
    - `moderate`, `withinRateLimit`, `recordSubmission`, `pruneCounters`, `submitRequest`, `assignmentFor`, `statusOf`, `isActive`, `selectRequests` and `airLogView` gain an optional trailing `rules`; `createRequestHandlers` threads the station's rules into the selector, submit and status; the selector caps request reads per block occurrence by `requestCadence` (default unbounded); moderation stays rule-based with no provider call
    - Example tests: the defaults equal today's constants, an omitted field takes its default, per-block cadence caps reads
    - _Requirements: 2.5, 8.1, 8.2, 8.3, 8.4_
  - [x] 9.15 Write property test for request rules from config
    - File: `packages/station-core/src/lib/requests/rules.st-p13-config-bounds.property.test.ts`
    - **Property 13: Request rules from config**
    - **Validates: Requirements 8.1, 8.3**
    - _Requirements: 8.1, 8.3_
  - [x] 9.16 Plan and generate station segment types from lines files
    - `KIND_PURPOSE` (`copy-prompt.ts`) and `KIND_LABEL` (`generate.ts`) become `Record<string, string>` seeded with the base kinds, extended from `segmentTypes`, with a generic fallback; `SegmentKind` stays the base union
    - `buildSegmentPlan` gains optional `segmentTypes` (default the base kinds) and plans per block only kinds whose `placement.blocks` include it; a `source: "lines"` kind takes only lines with both `verifiedBy` and `verifiedOn`, verbatim or inside a persona `{line}` template, and omits a segment that fails the Copy_Validator, `maxWords` or the 8000 to 45000 ms bounds, recording it in the generation report; `runGeneration` skips the LlmProvider for these kinds
    - Example tests: a drafts-only file plans nothing, a `{line}` template wraps the line verbatim, an over-long line is omitted
    - _Requirements: 6.1, 6.3, 6.4, 6.5, 7.4, 14.6, 15.3_
  - [x] 9.17 Place station segment kinds in the schedule
    - `buildSchedule` places DJ items through `startSegment` and `midSegments` by each kind's `placement` (`blocks`, `atBlockStart`, `betweenTracks`, `minTrackGap`); `isValidSegment` keeps its persona, block and bounds checks
    - _Requirements: 6.2, 6.3, 6.5_
  - [x] 9.18 Write property test for station segment kinds staying in bounds
    - File: `packages/station-core/src/lib/dj/segment-plan.st-p07-kinds-bounds.property.test.ts`
    - **Property 7: Station segment kinds stay in bounds**
    - **Validates: Requirements 6.1, 6.2, 6.5**
    - _Requirements: 6.1, 6.2, 6.5_
  - [x] 9.19 Gate R green: npm run check (including test:baseline and the build of every existing app)
    - The skin-variable test and the root-config deep-equal test pass
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 17.1, 17.2, 17.4_

- [ ] 10. Move Godwoken Air into `apps/godwoken-air`
  - [x] 10.1 (10a) Freeze today's content into the legacy fixture
    - Copy `content/**`, `public/audio/**` and `.env.example` into `packages/station-core/src/test/fixtures/legacy-station/`, beside the fixture config and `globals.css`; the root app stays as it is
    - _Requirements: 17.5_
  - [x] 10.2 (10a) Point the content helpers at the fixture
    - `dj-content.ts` and `radio-content.ts` read the fixture content and config
    - _Requirements: 17.5_
  - [x] 10.3 (10a) Point the scheduler, script and clock tests at the fixture
    - `scheduler/content.test.ts` and `schedule-for-time.test.ts` import the fixture JSON; `dj-generate.test.ts` and `music-generate.test.ts` copy from the fixture, and their `dj-voice.md` line points at the fixture's `content/dj/voice-rules.md`; `debug-clock.test.ts` reads the fixture `.env.example`
    - _Requirements: 17.5_
  - [x] 10.4 (10a) Add the `request-content` test helper
    - `packages/station-core/src/test/request-content.ts` exports `legacyRequestContent()`; `test-harness.ts`, the direct `loadCommittedContent()` call in `route.test.ts` and the direct `createRequestHandlers` call in `context.test.ts` use it
    - _Requirements: 17.5_
  - [x] 10.5 (10a) Prove that no test reads live root content
    - Gate R passes; then, with root `content/` renamed for one run, `npm test` and `npm run test:baseline` pass; rename it back
    - _Requirements: 17.4, 17.5_
  - [x] 10.6 (10b) Move the app into `apps/godwoken-air`
    - `git mv` `app/`, `src/`, `station.config.ts`, `content/`, `public/` and `next.config.ts` to `apps/godwoken-air/`, leaving no app at the root; `moves.json` maps `app/` to `apps/godwoken-air/app/`
    - _Requirements: 1.3, 1.8, 17.4_
  - [ ] 10.7 (10b) Give the app its own package files
    - `apps/godwoken-air/package.json`: name `godwoken-air`; next, react, react-dom and `"@station/core": "*"`; scripts `dev`, `build`, `start`, `generate` and `generate:music` (core scripts with `--station .`), `test` and `typecheck`
    - `tsconfig.json` extends the base with `@/*` → `./src/*`; `vitest.config.mts` loads the shared no-network setup; `.env.example` lists `REQUESTS_HASH_SALT`, `REQUEST_STORE` and `NEXT_PUBLIC_DEBUG_CLOCK`; `next.config.ts` keeps `transpilePackages` and sets `turbopack.root` to the repo root
    - _Requirements: 1.3, 1.6, 13.5_
  - [ ] 10.8 (10b) Rename the root package and retarget the root scripts
    - Root package `station-template`: drops `dev`, `start` and the Next and React dependencies, keeps the generation `.env.example` without the runtime variables, and swaps `dj:generate` and `music:generate` for the per-app `generate` and `generate:music`
    - `typecheck`, `test` and `build` reach the repo scripts, the core and every `apps/*` member; the Vitest projects become repo (`scripts/**`), core and `apps/*`; `npm install` updates `package-lock.json` and `npm ls react` shows one copy
    - _Requirements: 1.1, 1.6, 1.7_
  - [x] 10.9 (10b) Retarget ESLint to the app paths
    - Drop the root `src/` and `app/` globs, add `apps/*/app/**` and `apps/*/src/**`, and set `settings.next.rootDir: ["apps/*/"]`
    - _Requirements: 1.4, 2.4_
  - [x] 10.10 (10b) Run the license and env guards per app
    - License guard: each `apps/<app>/public/audio/**` against that app's `content/licenses.json`, the fixture pair, and the root pair while either root path exists; each problem names the app
    - Env guards read the owning `.env.example` (root for generation variables, the app for runtime ones); `guards.test.ts` and `guard-reach.test.ts` cover the app paths
    - _Requirements: 12.1, 13.5_
  - [x] 10.11 Gate G green: npm run check (including test:baseline and the build of every existing app)
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 17.1, 17.2, 17.4_

- [x] 11. Re-theme Godwoken Air to the All Saints' Day brief
  - [x] 11.1 Write the Godwoken Air `station.config.ts`
    - As in the design's "The two stations", only under `apps/godwoken-air/`: identity (Godwoken Air, `W9XGA`, era "1930s American AM", default theme `walnut`); AM dial 550 to 1500 kHz, step 10, page 100, station 1110, lock-on 20; the five-block UTC grid (`morning-hymnal` 11:00, `afternoon-parlor` 17:00, `hearthside-evening` 22:00, `all-hallows-eve` 01:00 and `the-vigil` 04:00, the last two with `handOffIn`) with the personas, themes, segment kinds, DJ gaps and request reads of the grid table, and placeholder WAV beds until task 15
    - Segment types with a `history-note` lines kind; tier `bundled`, house band, credit text and per-block briefs; `walnut` and `candlelight` themes, serif and typewriter stacks, tube glow, grain and crackle, all nine notices, the guide Percy, labels with `dialUnit: "kc"`; site title, description and disclaimer; letters-style request limits with cadence 2
    - _Requirements: 9.3, 14.1, 14.2, 14.3, 14.4, 16.1_
  - [x] 11.2 Write the three Godwoken persona lines files
    - `content/personas/staff-announcer.lines.json` (Clement Hale), `hostess.lines.json` (Ruth Ellery) and `vigil-keeper.lines.json` (Amos Whitlock): fallback lines, letter-style request reads ("A letter has come to the station from {name}, who writes: {dedication}. With thanks, here is {title} by {artist}.") and hand-off lines for both `handOffIn` blocks; the old evening-host and late-night-host files go; `banned-terms.json` keeps today's patterns
    - _Requirements: 7.1, 14.1, 14.3_
  - [x] 11.3 Write the Godwoken voice rules and draft history notes
    - `content/dj/voice-rules.md`: period courtesy, hymns named by their tune names, no horror, gore, haunting or fright, customs only from verified history notes, no date claims
    - `content/dj/lines/history-notes.json`: owner drafts without `verifiedBy` and `verifiedOn`, with no years, clock times, weekday names or month-and-number dates
    - _Requirements: 7.2, 14.2, 14.6_
  - [x] 11.4 Write the Godwoken skin and map the playlist
    - `app/skin.css`: `walnut` and `candlelight` tokens, the font stacks, tube glow and grain (static under `prefers-reduced-motion`), no fog drift
    - `content/schedule/playlist.json` maps today's five placeholder tones onto the new block ids
    - _Requirements: 9.1, 9.5, 14.4_
  - [x] 11.5 Regenerate the Godwoken DJ segments on the mock providers
    - Clear the old `content/dj-segments/` scripts and manifest, then run `npm run generate -w apps/godwoken-air` with the mock LLM and TTS
    - _Requirements: 6.1, 13.2_
  - [x] 11.6 Replace the deep-equal test with shipped-config tests
    - `apps/godwoken-air/src/station.test.ts` loads the shipped files through `createStation` first and names the Field_Path on failure; the config validates; every theme reaches 4.5:1 for `text` and `mutedText` and 3:1 for `accent` and `outline`
    - _Requirements: 4.3, 9.2_
  - [x] 11.7 Write the Godwoken copy tests
    - `apps/godwoken-air/src/station-copy.test.ts`: no config copy, lines file or voice rule contains haunt, spooky, eerie, ghostly, horror, gore or "after dark" ("Holy Ghost" in a hymn text stays allowed); no history note without `verifiedBy` and `verifiedOn` reaches a Segment_Plan of the shipped config
    - _Requirements: 14.3, 14.6_
  - [x] 11.8 Gate G green: npm run check (including test:baseline and the build of every existing app)
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 17.1, 17.2, 17.4_

- [ ] 12. Create `apps/kiro-community-radio`
  - [ ] 12.1 Copy the app shell
    - `apps/kiro-community-radio/`: `package.json` (name `kiro-community-radio`, the same scripts and dependencies), `tsconfig.json`, `vitest.config.mts`, `next.config.ts`, the runtime `.env.example`, `app/` (`page.tsx`, `layout.tsx`, `station-radio.tsx`, `api/time`, `api/requests`) and `src/station.ts`, with no Godwoken literal and no relative import into `apps/godwoken-air`; the clock keeps its `Date`-header fallback
    - `npm install` updates `package-lock.json`; `npm ls react` shows one copy; nothing outside the new folder changes
    - _Requirements: 1.3, 1.6, 13.4, 13.5, 16.2_
  - [x] 12.2 Write the Kiro Community Radio `station.config.ts`
    - Identity (Kiro Community Radio, `~/kcr`, default theme `daylight`); FM 87.5 to 108.0 MHz in tenths, station 1042, lock-on 2; seed `kiro-community-radio`; the six-block UTC grid (`morning-standup` 06:00, `deep-focus` 08:00, `lunch-and-learn` 12:00, `afternoon-flow` 13:00, `community-hour` 17:00, `night-build` 18:00) from the grid table; personas `day-host` (Remy Lark) and `night-host` (Theo Quill)
    - Segment types with no hand-off and with `tip` and `shout-out` lines kinds; tier `bundled` with per-block briefs; `daylight` and `nightshift` themes, the monospace stack, `cursorBlink` only, all nine notices, the guide Tilde, labels with `dialUnit: "MHz"`; site copy with the unofficial-station disclaimer; request limits with cadence 6
    - _Requirements: 15.1, 15.2, 15.5, 15.6, 16.1_
  - [x] 12.3 Write the Kiro Community Radio content and skin
    - `content/personas/day-host.lines.json` and `night-host.lines.json`, `banned-terms.json` (today's list) and `voices.json`; `content/dj/voice-rules.md`; `content/requests/moderation.json`
    - `content/dj/lines/kiro-tips.json` drafts, each with its kiro.dev docs `sourceUrl` (`/docs/specs/`, `/docs/hooks/`, `/docs/steering/`, `/docs/mcp/`, `/docs/powers/`); `content/dj/lines/shout-outs.json` drafts that name no real person
    - `app/skin.css`: both themes, a cursor that stops blinking after 5 s and stays still under `prefers-reduced-motion`, no crackle, glow or grain
    - _Requirements: 7.2, 15.2, 15.3, 15.4, 15.5_
  - [x] 12.4 Add placeholder audio, licence rows, playlist and mock segments
    - `content/music/placeholders.json`; tones and idents from `generate-placeholder-audio.mjs --station apps/kiro-community-radio`, with `CC0-1.0` placeholder rows in `content/licenses.json` in the same change; `content/schedule/playlist.json` for the six blocks; DJ segments from `npm run generate -w apps/kiro-community-radio` on the mock providers
    - _Requirements: 12.1, 13.2_
  - [x] 12.5 Write the Kiro shipped-config and copy tests
    - `apps/kiro-community-radio/src/station.test.ts`: the config validates and loads; every theme passes contrast; "Kiro" appears only as plain text and the app holds no logo, mascot or brand asset; the unofficial-station disclaimer is present; no copy writes KIRO as call letters; neither `dial.station` nor any copy uses 97.3
    - _Requirements: 4.3, 9.2, 15.6_
  - [x] 12.6 Write the two-station distinctness test
    - `scripts/stations/distinct.test.ts` (repo project) fails when a theme palette of one station equals one of the other's, the persona ids or display names overlap, the two grids are equal, or the brief-style sets overlap
    - _Requirements: 16.1, 16.4_
  - [x] 12.7 Gate GK green: npm run check (including test:baseline and the build of every existing app)
    - `git grep -i godwoken apps/kiro-community-radio` comes back empty
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 16.2, 17.1, 17.2, 17.4_

- [x] 13. Music tiers and `npm run music:setup` with `--dry-run`
  - [x] 13.1 Select the music tier and pass the config to the music factory (ComfyUI provider part deferred: documented as next step)
    - `packages/station-core/src/lib/music/tier.ts`: pure `selectMusicTier(config, env): MusicTierPlan` per the design's selection table, one plain `reasons` line per decision, warnings starting with `Warning:`
    - `createMusicProvider(env, log, deps = {}, config?)`: with `config`, ComfyUI at `COMFYUI_HOST`, else `music.comfyui.url`, else `http://127.0.0.1:8188`, and a non-loopback host falls back to the mock with one warning; without `config`, today's env-only behaviour; `music-generate` runs `selectMusicTier` right after config validation and logs the reasons
    - _Requirements: 10.1, 10.2, 10.3, 10.5, 10.8_
  - [x] 13.2 Write unit tests for Tier 1 music-provider selection (ComfyUI provider part deferred: documented as next step)
    - `lib/music/tier.test.ts`: an omitted tier gives `bundled` with generation `none`; explicit `bundled` and `generated`; `MUSIC_PROVIDER=mock` under `generated` gives `mock`; an invalid `MUSIC_PROVIDER` gives `comfyui` with one warning; an input that skipped the validator gives `bundled` with one warning; each case asserts its `reasons` line; the factory with `config` follows the URL order and the loopback rule
    - _Requirements: 10.5, 10.8, 18.3_
  - [x] 13.3 Write the procedural recipe builder
    - `packages/station-core/src/lib/procedural/`: `buildRecipe({ preset, tune?, seed, durationMs? })` returns a `ProceduralRecipe` with an exact `totalMs`; voices `organ`, `parlor-piano`, `chime`, `lofi-keys` and `soft-synth` from the design table; loop presets fill exactly `durationMs`, bar-aligned; tunes and stingers end after the last release; the seed is `hashSeed(key)`, and `createRng` adds ±8 ms timing and ±10 % gain per note
    - `lib/procedural` joins the Radio_Model purity ESLint block and the `checkRadioPurity` list
    - _Requirements: 2.4, 10.2, 10.6_
  - [x] 13.4 Write property test for procedural recipes
    - File: `packages/station-core/src/lib/procedural/build-recipe.st-p09-deterministic-bounded.property.test.ts`
    - **Property 9: Procedural recipes are deterministic and bounded**
    - **Validates: Requirements 10.2, 10.6**
    - _Requirements: 10.2, 10.6_
  - [x] 13.5 Accept kind `bed` and `procedural:` keys in one change
    - `bed` joins `LicenseKind`, `ALLOWED_LICENSES` in TS and in `scripts/hooks/guards.mjs`, the bed filter in `build-schedule.ts` and `kindsFor("bed")` in `resolve-playback.ts`; existing `sfx` beds are unchanged
    - `resolvePlayback` needs no file for a `procedural:` key, and the scripts' media-exists check skips such keys
    - _Requirements: 10.2, 10.6, 12.1_
  - [x] 13.6 Check procedural beds in `createStation`
    - Rebuild each `procedural:<presetId>` bed's recipe and report a mismatch with the exact value, for example `blocks[3].beds[1].durationMs: 41000 does not match procedural:st-anne-organ (41250 ms)`; an unknown preset id or a missing tune file is a Field_Path error; example tests
    - _Requirements: 4.3, 10.2_
  - [x] 13.7 Add the procedural, routing and crackle audio ports
    - `browser-ports.ts`: `createProceduralPort(ctx, recipeFor)` plays a recipe through OscillatorNode, BiquadFilterNode and GainNode on the AudioContext clock; seeking skips ended events, starts a sounding event with a 30 ms fade-in and schedules later ones at `t0 + (startMs − offsetMs) / 1000`; a 2 s look-ahead refills every 500 ms; `positionMs()` and `isAudible()` read the AudioContext clock; missing Web Audio or a failed render reports the key through `onError`
    - `createRoutingAudioPort(files, procedural)` implements `AudioPort`; `station-session.ts` passes `procedural:` keys through its asset-URL mapping unchanged and calls `markUnavailable(key)` on a procedural error; one AudioContext, resumed in the tune-in gesture, serves the static, crackle and procedural ports; `skin.effects.crackle` turns on a seeded low-level crackle bed; no media file is added
    - _Requirements: 9.1, 10.2, 10.6, 10.7_
  - [x] 13.8 Write session tests for procedural playback with fake ports
    - `packages/station-core/src/components/radio/procedural-playback.test.ts`: the routing port sends `procedural:` keys to the procedural port and other keys to the file port; a procedural `onError` marks the key unavailable and the resolver falls through to in-block music, idents, beds, then silence within the Dead_Air_Bound
    - _Requirements: 10.6, 10.7_
  - [x] 13.9 Write `planComfyLifecycle` and the `ComfyProcessPort` (deferred: documented as next step)
    - `packages/station-core/scripts/comfy-process.ts`: pure `planComfyLifecycle({ generation, reachable, installPath })` per the design table (`use-running`, `start-and-stop`, `mock-with-hint`, `none`) and the port: `probe` via `GET <url>/system_stats`, `detect` for a comfy-cli workspace or a `main.py` install, `start` with `--listen 127.0.0.1 --port <port>` and output to `.cache/music/comfyui.log`, `stop` only with the handle `start` returned
    - `music-generate` probes only for `comfyui` generation, polls readiness every 2 s for up to 180 s and then runs `ready()`; it stops once from `finally` and on SIGINT or SIGTERM; a start failure or timeout stops what it started, prints the log path and exits 1 with nothing written
    - `COMFYUI_INSTALL_PATH` overrides `music.comfyui.installPath`, and the root `.env.example` lists `COMFYUI_INSTALL_PATH=` in the same change
    - _Requirements: 10.4, 10.9, 10.10, 10.11_
  - [x] 13.10 Write lifecycle tests with a fake `ComfyProcessPort` (deferred: documented as next step)
    - `packages/station-core/scripts/comfy-process.test.ts`, one case per row: `use-running` starts and stops nothing; `start-and-stop` stops only its own handle, also on error; `mock-with-hint` prints the hint and warns once; `none` never probes; no real process and no network
    - _Requirements: 10.4, 10.9, 10.10, 10.11, 18.5_
  - [x] 13.11 Write `buildSetupPlan` in `music-setup.ts` (deferred: documented as next step)
    - `packages/station-core/scripts/music-setup.ts`: pure `buildSetupPlan(probe, options): SetupPlan` with the steps `python`, `venv`, `comfy-cli` (pinned `COMFY_CLI_VERSION`), `comfyui` (`install --<gpu> --skip-manager`), one skipped `node:` step (empty `CUSTOM_NODES`), a `model:<file>` step for each `MINIMAX_FILES` entry with its Hugging Face URL and size, and `env` (lines printed, never written); existing installs get a `skipReason`
    - Every comfy command starts `comfy --skip-prompt --workspace <dir>` and runs with `COMFY_WHERE=local`, `DO_NOT_TRACK=1`, `COMFY_NO_TELEMETRY=1`, `COMFY_LOCAL_URL=http://127.0.0.1:<port>` and the venv `VIRTUAL_ENV` and `PATH`, plus `--where local` where accepted; the plan holds no cloud verb and no Ollama step
    - _Requirements: 10.13, 11.1, 11.2_
  - [x] 13.12 Add the setup flags, probes, runner and `npm run music:setup` (deferred: documented as next step)
    - Flags from argv and `npm_config_*`: `--dry-run`; `--accept-model-licence`, without which a real run stops before step 6, prints the licence URL and OPEN ITEM 1 and exits 1; `--gpu=<nvidia|amd|m-series|cpu>`; `--dir=<path>` (default `.tools/comfyui/ComfyUI`; a path inside the repository but outside `.tools/` sets `plan.stop`)
    - A dry run uses the passive probe (file existence and `node:os`: `nvidia-smi` on PATH, Apple silicon, else CPU); a real run adds the Python version and `probeHardware()` and runs steps through a `StepRunner`; exit 0 when every step is done or skipped, 1 on a stop or a failed step
    - Root script `music:setup` runs `tsx packages/station-core/scripts/music-setup.ts`; `.gitignore` adds `.tools/`
    - _Requirements: 11.3, 11.4, 11.5_
  - [x] 13.13 Write property test for an inert dry run (deferred: documented as next step)
    - File: `packages/station-core/scripts/music-setup.st-p10-dry-run-inert.property.test.ts`
    - A fake probe and a fake `StepRunner`; nothing downloads and no process starts
    - **Property 10: Setup dry-run is inert**
    - **Validates: Requirements 11.3, 18.4**
    - _Requirements: 11.3, 18.4_
  - [x] 13.14 Write property test for the model licence gate (deferred: documented as next step)
    - File: `packages/station-core/scripts/music-setup.st-p11-licence-gate.property.test.ts`
    - **Property 11: Model licence gate**
    - **Validates: Requirements 11.4**
    - _Requirements: 11.4_
  - [x] 13.15 Write unit tests for the `--dry-run` plan text (deferred: documented as next step)
    - `packages/station-core/scripts/music-setup.test.ts`: the exact plan text for an NVIDIA probe and for a CPU probe; dry run from argv and from `npm_config_dry_run`; zero `StepRunner` calls and no writes; the acknowledgement message without the licence flag; no cloud verb (`cloud login`, `run --where cloud`, `generate`, `model upload`) in any plan; a `--dir` inside the repository but outside `.tools/` stops the plan
    - _Requirements: 11.2, 18.3, 18.4_
  - [x] 13.16 Gate GK green: npm run check (including test:baseline and the build of every existing app)
    - No test downloads a file or starts ComfyUI
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 17.1, 17.2, 17.4, 18.5_

- [ ] 14. Licensing and guards across apps
  - [x] 14.1 Write the licence policy
    - `packages/station-core/src/lib/licenses/policy.ts`: `LicencePolicy`; `LICENCE_POLICY` with the design's rows (music as `CC0-1.0`, as `PDM-1.0` with `sourceUrl` and `verification`, or as the licence id of the model its `generator` names; `dj`, `ident`, `sfx` and `bed`; `procedural:` keys) and `models["comfyui:minimax-music3"]` (`LicenseRef-MiniMax-Music3-Community`, display `MiniMax-Music3`, the licence URL, `cc0Verified: false`); `LEGACY_LICENCE_POLICY` with today's rules
    - `LicenseRow` gains `verification?`; `indexManifest(manifest, policy = LEGACY_LICENCE_POLICY)`; `createStation` and the scripts pass `LICENCE_POLICY`; `MODEL_DISPLAY` reads the policy's `display`
    - _Requirements: 12.1, 12.3_
  - [x] 14.2 Mirror the policy in the license guard
    - `scripts/hooks/guards.mjs` holds the same policy, and `checkLicenses(mediaFiles, manifest, policy)` takes an optional third argument that defaults to the legacy rules; `run-guards.mjs` checks every pair with `LICENCE_POLICY`, and its fix hint names the allowed licences
    - `scripts/hooks/licence-policy.test.ts`: the TS policy deep-equals the `guards.mjs` copy
    - _Requirements: 12.1_
  - [x] 14.3 Label generated rows with the model licence
    - `licenseRowFor` writes the model's `licence`, its `licenceUrl` as `sourceUrl`, the `generator` and notes saying the track is machine-generated with MiniMax-Music3 and not dedicated CC0; project code such as `mock:chords` keeps `CC0-1.0` with the deed URL
    - `renderTracks` and `mergeGeneratedMusic` take an optional `licencePolicy` defaulting to `LEGACY_LICENCE_POLICY`, so `catalog.gm-p03` and `music-generate.test.ts` run unchanged; `music-generate` passes `LICENCE_POLICY`
    - _Requirements: 12.1, 12.3_
  - [x] 14.4 Disclose generated music with the config credit text
    - `generatedMusicCredit(manifest, creditText)`: `{model}` expands to " with " plus the policy display names joined by " and " when generated rows name a known model, and to nothing otherwise
    - `scripts/stations/credit.test.ts`: on both shipped configs the credit line makes no CC0 or public-domain claim while `cc0Verified` is false
    - _Requirements: 12.3, 12.4_
  - [x] 14.5 Write property test for the licence guard rules
    - File: `packages/station-core/src/lib/licenses/policy.st-p12-guard-rules.property.test.ts`
    - **Property 12: Licence guard rules**
    - **Validates: Requirements 12.1, 12.3**
    - _Requirements: 12.1, 12.3_
  - [x] 14.6 Generate `station.literals.json` per app with a drift test
    - `packages/station-core/src/lib/config/literals.ts`: pure `stationLiterals(config)` gives `{ strings: [name, call sign, persona ids, display names], numbers: [dial.station] }`, including every short persona id and display name
    - Root script `station:literals` (`tsx scripts/station-literals.ts`) writes `apps/<app>/station.literals.json`; `apps/<app>/src/station-literals.test.ts` recomputes it and fails with "run npm run station:literals" on drift
    - _Requirements: 2.2_
  - [x] 14.7 Add the `neutrality` guard mode
    - The Core_Neutrality_Guard in `guards.mjs` and `run-guards.mjs` reads every app's `station.literals.json` (an app with a config but no literals file fails) and scans non-test `.ts`, `.tsx`, `.mts`, `.js`, `.mjs` and `.css` files under `packages/station-core/src` and `packages/station-core/scripts`, skipping test files, `testing/` folders and `src/test/**`, comments included
    - Matching as in the design: case-insensitive on word boundaries with spaces, hyphens and underscores interchangeable or absent; exact case under 6 characters; numbers as whole tokens; each hit prints `file:line`, the literal and the app
    - Run `node scripts/hooks/run-guards.mjs neutrality`, clear every hit, then add the mode to `all`; guard tests for a hit, a skipped test file and the case rules
    - _Requirements: 2.1, 2.2_
  - [x] 14.8 Add the `apps` guard mode
    - `checkAppIsolation` fails when a file under `apps/<a>/` imports a relative path that leaves `apps/<a>/`; `@station/core/*` and npm packages pass; the mode joins `all`; guard tests
    - _Requirements: 1.4, 13.5_
  - [x] 14.9 Extend the import and gitignore guards to the apps
    - `checkUiProviderImports` covers `apps/*/app/**`, `apps/*/src/**` and the core's `src/components/**`, and forbids the provider factories, `ollama-select`, `music/comfyui`, the core's `scripts/` (`ollama-probe`, `music-generate`, `music-setup`, `comfy-process`), `@station/core/test/*` in non-test app files and `node:child_process`; `checkRequestApiImports` covers `apps/*/app/api/requests/**`
    - The `gitignore` guard also fails when `.tools/` is not ignored; guard tests
    - _Requirements: 11.5, 13.1, 13.3_
  - [ ] 14.10 Update the license-guard hook text and check the licensing steering
    - `.kiro/hooks/license-guard.json`: the descriptions name the allowed licences instead of "music must be CC0-1.0"; matchers and command unchanged
    - `.kiro/steering/licensing.md` must state that bundled public-domain music is allowed only after its status is verified and recorded as a public-domain mark with a `sourceUrl` and a verification note, and that generated rows carry the model licence id rather than `CC0-1.0` while the MiniMax-Music3 check is unrecorded; add or correct the text where it does not
    - _Requirements: 12.2, 12.3, 19.3_
  - [x] 14.11 Gate GK green: npm run check (including test:baseline and the build of every existing app)
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 17.1, 17.2, 17.4_

- [x] 15. Content for both stations
  - [x] 15.1 Add the Godwoken Air Tier 1 track slots
    - Per block in `apps/godwoken-air/content/schedule/playlist.json`, placeholder tones from `content/music/placeholders.json` (through `generate-placeholder-audio.mjs --station apps/godwoken-air`), each with a `CC0-1.0` row marked `placeholder: true` whose notes name what to source: a CC0 or station-made recording of a named public-domain tune, or a swing-era, parlor-piano, church-organ or string-trio instrumental; rows land with their files
    - _Requirements: 12.1, 13.2, 14.5_
  - [x] 15.2 Add the Kiro Community Radio Tier 1 track slots
    - The same for the six blocks of `apps/kiro-community-radio`, with notes that name a CC0 lofi track to source
    - _Requirements: 12.1, 13.2, 15.1_
  - [x] 15.3 Add Godwoken's procedural presets, tune files and rows
    - `music.procedural`: beds `old-hundredth-organ`, `lasst-uns-erfreuen-piano` and `st-anne-organ`, and the `chime-stinger` (G5, D5, G4); `content/music/procedural/{old-hundredth,lasst-uns-erfreuen,st-anne}.json` `TuneFile`s with first-publication year and reference URL, the melody transcribed from a public-domain printing and the station's own harmony; `src/station.ts` passes the tunes
    - One licence row per `procedural:` key (`bed` or `ident`, `CC0-1.0`, the deed URL, `generator: "procedural:web-audio"`, notes naming the public-domain source); the beds switch to `procedural:` keys from the grid table, each `durationMs` equal to its recipe's `totalMs`
    - _Requirements: 10.2, 10.6, 12.1, 14.5_
  - [x] 15.4 Add Kiro Community Radio's procedural presets and rows
    - `lofi-loop-a` (24000 ms), `lofi-loop-b` (25600 ms) and the `build-passed` stinger in `music.procedural`, with one licence row per key; beds switch to `lofi-loop-a` by day, `lofi-loop-b` in Deep Focus and Night Build, and `build-passed` in every block but those two
    - _Requirements: 10.2, 10.6, 12.1, 15.1_
  - [x] 15.5 Complete the history notes, tips and shout-outs as drafts
    - Godwoken `dj/lines/history-notes.json`; Kiro `dj/lines/kiro-tips.json` (each tip with its kiro.dev `sourceUrl`) and `dj/lines/shout-outs.json`; no line carries `verifiedBy` or `verifiedOn` until the owner checks it; history notes hold no years, clock times, weekday names or month-and-number dates; shout-outs name no real person
    - _Requirements: 14.6, 15.3, 15.4_
  - [x] 15.6 Regenerate both stations' DJ segments on the mock providers
    - `npm run generate -w apps/godwoken-air` and `npm run generate -w apps/kiro-community-radio` with the mock LLM and TTS
    - _Requirements: 6.1, 13.2_
  - [x] 15.7 Write the content tests for both stations
    - `apps/<app>/src/content.test.ts`: every Tier 1 slot has an allowed licence row and a playlist entry; every bed `durationMs` equals its recipe's `totalMs`; no line without `verifiedBy` and `verifiedOn` reaches a Segment_Plan; no history note matches a pattern of the station's `banned-terms.json`
    - _Requirements: 10.2, 12.1, 14.6, 15.3_
  - [x] 15.8 Gate GK green: npm run check (including test:baseline and the build of every existing app)
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 17.1, 17.2, 17.4_

- [ ] 16. README and `docs/05-MAKE-YOUR-OWN-STATION.md`
  - [x] 16.1 Rewrite the README for the workspace
    - Workspace layout; the two stations with a short comparison of look, voice, schedule and music; the three Music_Tiers; per-app scripts (`dev`, `build`, `generate`, `generate:music`, `test`) and root scripts (`check`, `test:baseline`, `guards`, `ollama:setup`, `music:setup`, `station:literals`); the PowerShell flag forms (`npm run music:setup -- --dry-run` and `npm run music:setup --dry-run`)
    - _Requirements: 16.3, 19.2_
  - [x] 16.2 Write `docs/05-MAKE-YOUR-OWN-STATION.md`
    - A third station in a few steps: copy an app folder, edit `station.config.ts`, run `npm run station:literals`, `npm run generate -w apps/<station>` and `npm run check`; the PowerShell flag forms; no other file in `docs/` changes
    - _Requirements: 19.1_
  - [ ] 16.3 Re-check the steering files against the implementation
    - Compare `.kiro/steering/product.md`, `tech.md`, `structure.md`, `licensing.md` and `dj-voice.md` with the implemented workspace, `@station/core`, the Station_Config, the Music_Tiers and `music:setup`, `.tools/`, the env split, per-station Voice_Rules and the licence policy; correct any statement the code contradicts and add what a file still lacks; `dj-voice.md` stays agent guidance only
    - _Requirements: 7.3, 19.3_
  - [ ] 16.4 Point the DJ duration hook at the app paths
    - `.kiro/hooks/dj-duration-check.json`: the prompt names `apps/<app>/content/dj-segments/` and the station's `content/dj/voice-rules.md`
    - _Requirements: 7.3, 19.3_
  - [x] 16.5 Gate GK green: npm run check (including test:baseline and the build of every existing app)
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 17.1, 17.2, 17.4_

- [ ] 17. Final verification
  - [x] 17.1 Run the full check and record the counts
    - `npm run check` (Gate GK); record that `test:baseline` reports 458 of 458 found and passed, and the count of new tests
    - _Requirements: 1.7, 17.2, 17.4_
  - [x] 17.2 Build each app on its own
    - `npm run build -w apps/godwoken-air` and `npm run build -w apps/kiro-community-radio` pass with no Ollama, ComfyUI, GPU, key or network
    - _Requirements: 13.1, 13.5, 16.2_
  - [x] 17.3 Run every guard mode
    - `npm run guards`, then `node scripts/hooks/run-guards.mjs <mode>` for `license`, `gitignore`, `dj`, `requests`, `radio`, `neutrality` and `apps`
    - _Requirements: 2.2, 12.1, 13.5_
  - [x] 17.4 Check that the setup dry run is inert
    - `npm run music:setup --dry-run` prints the ordered plan, and `git status --porcelain` is the same before and after
    - _Requirements: 11.3, 18.4_
  - [ ] 17.5 Check the hooks by hand
    - Saving a `.ts` file runs tests-on-save; a media file without a row fails license-guard in each app (remove it afterwards); the PostTaskExec "Full check after spec task" finishes within 600 s (time it once, and raise the timeout rather than drop a stage)
    - _Requirements: 12.1, 17.2_
  - [x] 17.6 Review the open items
    - Go through "## Open items" 1 to 11 in `design.md`, note which remain open and which fallback holds, and carry the result into the usage-log row
    - _Requirements: 12.3, 13.4_
  - [x] 17.7 Gate GK green: npm run check (including test:baseline and the build of every existing app)
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 17.1, 17.2, 17.4_

- [x] 18. Usage-log row
  - [x] 18.1 Append one row to the usage log
    - Insert one row into the Log table of `docs/04-KIRO-USAGE-LOG.md`, directly after the last filled row and above the empty template rows, with the real counts from task 17 (458 of 458 baseline tests, the new tests, the 13 properties, both builds, the guard modes) and the open items that remain; change nothing else
    - `git diff docs/04-KIRO-USAGE-LOG.md` shows exactly one added line and no removed line
    - _Requirements: 19.4_
  - [x] 18.2 Gate GK green: npm run check (including test:baseline and the build of every existing app)
    - Ensure all tests pass, ask the user if questions arise.
    - _Requirements: 17.1, 17.2, 17.4_

## Notes

- Top-level task N is migration step N of `design.md`. Each task ends with its gate leaf: Gate R for tasks 0 to 9 (root app), Gate G for tasks 10 and 11 (`apps/godwoken-air`), Gate GK for tasks 12 to 18 (both apps). The owner may commit after a green gate; the agent never commits or pushes.
- No task is optional. Property tests are required by steering, and the example, unit and content tests here are the only automated check for their requirements (for example 9.2, 16.4 and 18.3).
- A baseline test changes at most its import or context line (a moved path, or a value taken from the legacy fixture) and is never deleted, skipped or weakened. Every new test, including the property files and the multi-block reruns of 8.11, counts on top of the 458.
- PowerShell drops the `--` of `npm run x -- --flag`, so every script flag is also read from `npm_config_<name>`.
- No test needs Ollama, ComfyUI, a GPU, a key or the network. Setup and lifecycle tests use a fake probe, a fake `StepRunner` and a fake `ComfyProcessPort`, and never download a file or start a process.
- Open items from `design.md` stay open until the owner closes them. OPEN ITEM 1 keeps Tier 1 the default and generated rows off `CC0-1.0`; OPEN ITEM 5 limits `music:setup` to `--dry-run`. The four lofi renders in `.cache/music/` are a content note only; no task reads or moves them.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["0.1", "0.2"] },
    { "id": 1, "tasks": ["0.3"] },
    { "id": 2, "tasks": ["0.4", "0.5", "0.6"] },
    { "id": 3, "tasks": ["0.7"] },
    { "id": 4, "tasks": ["1.1"] },
    { "id": 5, "tasks": ["1.2", "1.3", "1.4", "1.5"] },
    { "id": 6, "tasks": ["1.6", "1.7"] },
    { "id": 7, "tasks": ["1.8"] },
    { "id": 8, "tasks": ["2.1"] },
    { "id": 9, "tasks": ["2.2"] },
    { "id": 10, "tasks": ["2.3"] },
    { "id": 11, "tasks": ["3.1", "3.3"] },
    { "id": 12, "tasks": ["3.2"] },
    { "id": 13, "tasks": ["3.4"] },
    { "id": 14, "tasks": ["3.5"] },
    { "id": 15, "tasks": ["4.1"] },
    { "id": 16, "tasks": ["4.2", "4.3"] },
    { "id": 17, "tasks": ["4.4"] },
    { "id": 18, "tasks": ["5.1"] },
    { "id": 19, "tasks": ["5.2"] },
    { "id": 20, "tasks": ["5.3", "5.4"] },
    { "id": 21, "tasks": ["5.5"] },
    { "id": 22, "tasks": ["5.6"] },
    { "id": 23, "tasks": ["6.1"] },
    { "id": 24, "tasks": ["6.2"] },
    { "id": 25, "tasks": ["6.3", "6.4"] },
    { "id": 26, "tasks": ["6.5"] },
    { "id": 27, "tasks": ["7.1"] },
    { "id": 28, "tasks": ["7.2", "7.3"] },
    { "id": 29, "tasks": ["7.4", "7.5"] },
    { "id": 30, "tasks": ["7.6", "7.7", "7.8"] },
    { "id": 31, "tasks": ["7.9"] },
    { "id": 32, "tasks": ["8.1"] },
    { "id": 33, "tasks": ["8.2"] },
    { "id": 34, "tasks": ["8.3"] },
    { "id": 35, "tasks": ["8.4"] },
    { "id": 36, "tasks": ["8.5", "8.6", "8.7"] },
    { "id": 37, "tasks": ["8.8", "8.9", "8.10", "8.11"] },
    { "id": 38, "tasks": ["8.12"] },
    { "id": 39, "tasks": ["9.1"] },
    { "id": 40, "tasks": ["9.2", "9.3"] },
    { "id": 41, "tasks": ["9.4"] },
    { "id": 42, "tasks": ["9.5", "9.14"] },
    { "id": 43, "tasks": ["9.6", "9.15"] },
    { "id": 44, "tasks": ["9.7", "9.16"] },
    { "id": 45, "tasks": ["9.8", "9.9", "9.17"] },
    { "id": 46, "tasks": ["9.10", "9.18"] },
    { "id": 47, "tasks": ["9.11"] },
    { "id": 48, "tasks": ["9.12"] },
    { "id": 49, "tasks": ["9.13"] },
    { "id": 50, "tasks": ["9.19"] },
    { "id": 51, "tasks": ["10.1"] },
    { "id": 52, "tasks": ["10.2", "10.3", "10.4"] },
    { "id": 53, "tasks": ["10.5"] },
    { "id": 54, "tasks": ["10.6"] },
    { "id": 55, "tasks": ["10.7", "10.9", "10.10"] },
    { "id": 56, "tasks": ["10.8"] },
    { "id": 57, "tasks": ["10.11"] },
    { "id": 58, "tasks": ["11.1"] },
    { "id": 59, "tasks": ["11.2", "11.3", "11.4"] },
    { "id": 60, "tasks": ["11.5"] },
    { "id": 61, "tasks": ["11.6", "11.7"] },
    { "id": 62, "tasks": ["11.8"] },
    { "id": 63, "tasks": ["12.1"] },
    { "id": 64, "tasks": ["12.2", "12.3"] },
    { "id": 65, "tasks": ["12.4"] },
    { "id": 66, "tasks": ["12.5", "12.6"] },
    { "id": 67, "tasks": ["12.7"] },
    { "id": 68, "tasks": ["13.1", "13.3", "13.11"] },
    { "id": 69, "tasks": ["13.2", "13.4", "13.5", "13.9", "13.12"] },
    { "id": 70, "tasks": ["13.6", "13.7", "13.10", "13.13", "13.14", "13.15"] },
    { "id": 71, "tasks": ["13.8"] },
    { "id": 72, "tasks": ["13.16"] },
    { "id": 73, "tasks": ["14.1", "14.6", "14.10"] },
    { "id": 74, "tasks": ["14.2", "14.3", "14.4"] },
    { "id": 75, "tasks": ["14.5", "14.7"] },
    { "id": 76, "tasks": ["14.8"] },
    { "id": 77, "tasks": ["14.9"] },
    { "id": 78, "tasks": ["14.11"] },
    { "id": 79, "tasks": ["15.1", "15.2", "15.5"] },
    { "id": 80, "tasks": ["15.3", "15.4"] },
    { "id": 81, "tasks": ["15.6"] },
    { "id": 82, "tasks": ["15.7"] },
    { "id": 83, "tasks": ["15.8"] },
    { "id": 84, "tasks": ["16.1", "16.2", "16.3", "16.4"] },
    { "id": 85, "tasks": ["16.5"] },
    { "id": 86, "tasks": ["17.1"] },
    { "id": 87, "tasks": ["17.2", "17.3"] },
    { "id": 88, "tasks": ["17.4"] },
    { "id": 89, "tasks": ["17.5"] },
    { "id": 90, "tasks": ["17.6"] },
    { "id": 91, "tasks": ["17.7"] },
    { "id": 92, "tasks": ["18.1"] },
    { "id": 93, "tasks": ["18.2"] }
  ]
}
```
