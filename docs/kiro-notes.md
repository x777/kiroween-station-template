# Kiro notes

### 2026-11-26 (Kyiv) - broadcast-engine / tasks 1-10 (full implementation)
- Changed: `src/lib/clock/*`, `src/lib/licenses/*`, `src/lib/scheduler/*` (engine and tests), `app/api/time/route.ts`, `eslint.config.mjs` (purity rule), `content/schedule/*`, `content/dj-segments/manifest.json`, `content/licenses.json`, placeholder audio from `scripts/generate-placeholder-audio.mjs`.
- Covers Requirements 1-10 and Properties 1-18, one `*.property.test.ts` file per property.
- PBT: Property 14 found that times past the JS Date range made the error silence longer than the dead-air bound. Fixed in `resolve-playback.ts` with a regression test. The Property 16 test was narrowed to transitions the scheduler builds.
- Spec: `.kiro/specs/broadcast-engine/`
