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
