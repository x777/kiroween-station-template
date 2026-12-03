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