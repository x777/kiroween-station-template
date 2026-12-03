---
inclusion: always
---

# Project structure

The repo is an npm-workspaces station template (spec `.kiro/specs/station-template/`): one shared core and one app folder per station. There is no app at the root. Older specs name the paths from before the template; the mapping table in the station-template design gives the new home of each.

```
package.json              workspaces root ("packages/*", "apps/*"): check, test, test:baseline, guards, build, ollama:setup, music:setup, station:literals
tsconfig.base.json        shared strict compiler options (each member extends it)
vitest.config.mts         test.projects: repo scripts, core, each app; one shared no-network setup
eslint.config.mjs         one flat config; purity rules for packages/station-core/src/lib/**
.env.example              generation-time variables (LLM, TTS, music, ComfyUI)
packages/station-core/    @station/core: the station-neutral core
  src/lib/
    clock/                station clock (UTC, server offset correction)
    scheduler/            deterministic schedule, 24-hour block grid, dead-air bound
    dj/                   personas, segment plan and kinds, copy validator, length bounds
    requests/             request lifecycle, moderation, reject reasons, TTL; server/ for the route handlers
    licenses/             manifest loading, lookups, licence policy
    music/                track briefs, captions, catalog merge, credit line
    radio/                radio model: dial (AM or FM), themes, now-playing text, notices, guide
    config/               StationConfig schema, validateStationConfig, defineStation, createStation
    procedural/           Tier 1 procedural audio recipes (pure, seeded; rendered by the browser ports)
    providers/
      llm/                LlmProvider + cloudflare/groq/gemini/ollama/mock
      tts/                TtsProvider + workers-ai/piper/mock
      music/              MusicProvider + comfyui/mock
  src/components/radio/   retro radio React UI, radio.css and browser ports, skinned by the config
  src/test/               no-network setup, test helpers, fixtures/legacy-station/ (frozen pre-template content and config)
  scripts/                dj-generate, music-generate and generate-placeholder-audio (take --station <dir>); ollama-setup, music-setup and their helpers
apps/<station>/           one deployable station: godwoken-air, kiro-community-radio
  station.config.ts       defineStation({...}): every station-specific value
  station.literals.json   the station's names and frequency for the core-neutrality guard (npm run station:literals)
  src/station.ts          createStation({ config, content }): the one place that hands config and content to the core
  app/                    thin Next.js App Router shell (page, layout, skin.css, api/time, api/requests)
  content/
    licenses.json         licence manifest: one row per media file or procedural asset (required)
    personas/             <id>.lines.json (fallback lines, request-read templates), banned-terms.json, voices.json
    dj/                   voice-rules.md (this station's DJ voice rules), lines/*.json (owner-verified tips, shout-outs, history notes)
    schedule/             playlist.json
    dj-segments/          pre-generated segment scripts + durations manifest
    music/                generated-music catalog and report, placeholders, procedural tune data
    requests/             moderation.json
  public/audio/
    music/                CC0 or verified public-domain music, and labelled generated tracks
    dj/                   pre-generated DJ segment audio
    idents/               station idents / fallback beds
  .env.example            runtime variables of this app
scripts/hooks/            guard scripts used by Kiro hooks and `npm run guards` (they cover every app)
scripts/stations/         tests across the stations: distinct looks, hosts, grids and music; the credit line
scripts/test-baseline/    baseline.json (the 458 pre-template tests), moves.json, verify.mjs
.tools/                   gitignored; `npm run music:setup` installs ComfyUI here
docs/                     plan, idea, usage log, guide to a third station (user-owned; only append to 04-KIRO-USAGE-LOG.md)
.kiro/                    specs, steering, hooks (never gitignored)
```

## Rules

- The core is station-neutral: no station name, call sign, persona id, frequency, palette or UI copy in non-test core source (the core-neutrality guard enforces this). Every station-specific value comes from the station's `station.config.ts` and `content/`.
- The core never imports a file from `apps/`, and an app never imports another app. Each app builds from its own folder with only its own config, its own content and the core.
- Pure broadcast logic lives in `packages/station-core/src/lib/**` and must not import React, Next.js, or browser globals. UI calls into it; it never calls into UI. Crypto, files, processes and providers enter only through injected ports.
- Inside the core, imports are relative. Apps import the core as `@station/core/...` and keep `@/*` for their own `src/*`.
- Tests sit next to the code: `*.test.ts` for examples, `*.property.test.ts` for fast-check properties (station-template properties are named `<module>.st-pNN-<slug>.property.test.ts`).
- Tests that need the pre-template Godwoken Air content use `packages/station-core/src/test/fixtures/legacy-station/`, never a live app's content. A moved test keeps its name, and its old path is mapped in `scripts/test-baseline/moves.json`.
- Feature code depends on provider interfaces, not concrete providers. Concrete providers are chosen in one factory per kind that reads the station config and env vars.
- Specs live under `.kiro/specs/<feature>/` (requirements, design, tasks). One spec per area: broadcast engine, DJ + TTS, requests, retro UI, local Ollama, generated music, station template.
- Kiro write-up breadcrumbs go to `docs/kiro-notes.md`; the main log is `docs/04-KIRO-USAGE-LOG.md` (append rows only).
- Do not rewrite or delete files in `docs/` that the user wrote.
