# Kiro notes

### 2026-11-26 (Kyiv) - broadcast-engine / tasks 1-10 (full implementation)
- Changed: `src/lib/clock/*`, `src/lib/licenses/*`, `src/lib/scheduler/*` (engine and tests), `app/api/time/route.ts`, `eslint.config.mjs` (purity rule), `content/schedule/*`, `content/dj-segments/manifest.json`, `content/licenses.json`, placeholder audio from `scripts/generate-placeholder-audio.mjs`.
- Covers Requirements 1-10 and Properties 1-18, one `*.property.test.ts` file per property.
- PBT: Property 14 found that times past the JS Date range made the error silence longer than the dead-air bound. Fixed in `resolve-playback.ts` with a regression test. The Property 16 test was narrowed to transitions the scheduler builds.
- Spec: `.kiro/specs/broadcast-engine/`

### 2026-11-26 (Kyiv) - ai-dj-tts / tasks 1-17 (full implementation)
- Changed: `src/lib/dj/*`, `src/lib/providers/{llm,tts}/*`, `src/components/radio/speech-fallback-player.ts`, `scripts/dj-generate.ts`, `scripts/hooks/guards.mjs` + `run-guards.mjs`, `src/lib/scheduler/{resolve-playback,unavailable}.ts` (`speech:<id>` key), `content/personas/*`, `content/dj-segments/*` (mock run), `eslint.config.mjs`, `vitest.config.mts` (no-network setup).
- Covers Requirements 1-12 and Properties 1-27, one `*.property.test.ts` file per property.
- PBT: no feature bug found; a Property 25 draft failed on a test-side `structuredClone` of the license index and was fixed in the test.
- Spec: `.kiro/specs/ai-dj-tts/`

### 2026-12-03 (Kyiv) - station-template / task 0 Capture the Baseline_Test_Set
- Changed: `vitest.config.mts` (every run also writes the JSON report `test-results/vitest.json`, gitignored), `scripts/test-baseline/{verify.mjs,verify.test.ts,baseline.json,moves.json}`, `package.json` (`test:baseline`; `check` now ends with `test:baseline && build`), `.kiro/hooks/check-after-task.json` (PostTaskExec timeout 300 to 600 s).
- Covers Requirements 17.2, 17.3, 17.4 and 1.7: two consecutive captures were identical, so `baseline.json` froze 458 tests from 148 files; `test:baseline` reports 458 of 458 found and passed and counts the 16 new verify tests outside the baseline.
- No test or hook failed. The one duplicate title in the baseline (two `it.each` rows in `providers.test.ts`) is counted per file. The full check, now with the build, took 27 s.
- Spec: `.kiro/specs/station-template/`

### 2026-12-03 (Kyiv) - station-template / task 1 npm workspaces and an empty `@station/core` package
- Changed: `package.json` (workspaces `packages/*` and `apps/*`, the `@station/core` dependency, `typecheck` and `build` also run every member), `package-lock.json`, `tsconfig.base.json` and `tsconfig.json`, `packages/station-core/{package.json,tsconfig.json,vitest.config.mts,src/index.ts}`, `src/test/no-network.setup.ts` moved into `packages/station-core/src/test/` with `git mv`, `vitest.config.mts` (`test.projects` root and core), `eslint.config.mjs`, `scripts/hooks/{guards.mjs,run-guards.mjs}`, `next.config.ts` (`transpilePackages`).
- Covers Requirements 1.1, 1.2, 1.4, 1.5, 1.7, 2.4 and 18.5: every lint block and guard path filter accepts `src/` and `packages/station-core/src/`, `@/*` imports fail under `packages/station-core/**`, a relative `../providers/...` import inside the core's lib counts as a provider import, and `guards.mjs` exports `GUARD_SCAN_FOLDERS` and `GUARD_READS` for the new `scripts/hooks/guard-reach.test.ts`. New tests: 7 cases in `guards.test.ts`, 11 in `guard-reach.test.ts`, 11 in `scripts/eslint-config.test.ts`.
- Fixed on the way: the first reach-test draft counted `content/dj-segments/scripts` (segment JSON only) as a home of `scripts`, so only folders holding files of the guarded kind count now. The first `npm install` wrote the workspace lock entry without `"name": "@station/core"` (`npm ls` showed `@station/core@npm:station-core`); a second install added the name and a third left the lockfile unchanged.
- Gate R: `npm run check` green in 32 s with 503 tests, `test:baseline` 458 of 458, `moves.json` still `[]`. Spec: `.kiro/specs/station-template/`

### 2026-12-03 (Kyiv) - station-template / task 2 Move the engine (clock, licenses, scheduler)
- Changed: `src/lib/{clock,licenses,scheduler}/**` moved with `git mv` to `packages/station-core/src/lib/` (53 files with their tests and `testing/` folders); every remaining importer in `src/`, `app/` and `scripts/` now imports `@station/core/lib/<module>/<file>`, `NUM_RUNS` included; `scheduler/content.test.ts` and `schedule-for-time.test.ts` read root `content/` through `../../../../../content/` until task 10; the core Vitest project drops `passWithNoTests`; `scripts/test-baseline/moves.json` gains one folder row per module.
- Covers Requirements 1.2, 1.4, 1.5, 1.8 and 17.4. The engine already used relative imports inside, so no `@/` import reached the core and the step-1 lint ban had nothing to catch. A one-off script outside the repo rewrote the import specifiers from the old and new path of every file.
- No test or hook failed. Gate R: typecheck, lint, guards, 503 tests, `test:baseline` 458 of 458 (through the new `moves.json` rows) and the root build all green; the generation scripts still load under `tsx` through the package exports.
- Spec: `.kiro/specs/station-template/`

### 2026-12-03 (Kyiv) - station-template / task 3 Move DJ and TTS (dj, providers/llm, providers/tts)
- Changed: `src/lib/dj/**`, `src/lib/providers/{llm,tts}/**` (Ollama provider, `ollama-select.ts` and `testing/ollama-arbitraries.ts` included), `providers/http.ts`, `providers/factory.p03-fallback.property.test.ts` and `src/test/dj-content.ts` moved with `git mv` into `packages/station-core/src/` (84 files); `@/` imports inside became relative; root music, requests and radio code, the components, `app/**` and `scripts/**` import `@station/core/lib/{dj,providers}/...`, and root tests take `committedContent` and `readJson` from `@station/core/test/dj-content`.
- `moves.json` maps `dj/`, `providers/llm/`, `providers/tts/` and the p03 file one by one, not `providers/` as a whole, because `providers/music` stays in the root until task 5.
- `dj-content.ts` now finds the repo root by walking up from its own file to the `package.json` that declares `workspaces` (Requirements 17.4, 17.5), instead of `process.cwd()`. New `packages/station-core/src/test/dj-content.test.ts` (3 tests); `npm test -w @station/core` now passes from the package folder (79 files, 228 tests). Also covers Requirements 1.2, 1.4, 1.5, 1.8 and 10.12 (`npm run ollama:setup` unchanged).
- No test or hook failed. Gate R: `npm run check` green in 30 s with 506 tests, `test:baseline` 458 of 458 found and passed; `next start` served `/`, `/api/time` and `/api/requests/*` from the build. Spec: `.kiro/specs/station-template/`