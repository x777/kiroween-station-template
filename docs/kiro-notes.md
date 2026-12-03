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
