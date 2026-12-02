---
inclusion: always
---

# Project structure

```
app/                      Next.js App Router (pages, layouts, route handlers)
src/
  lib/
    clock/                station clock (UTC, server offset correction)
    scheduler/            deterministic program schedule, dead-air bound, late-night window
    dj/                   personas, segment selection, length bounds
    requests/             request lifecycle, moderation, reject-reason vocabulary, TTL
    licenses/             manifest loading and lookups
    music/                generated music: track briefs, captions, catalog merge, credit line
    providers/
      llm/                LlmProvider interface + cloudflare/groq/gemini/ollama/mock
      tts/                TtsProvider interface + workers-ai/piper/mock
      music/              MusicProvider interface + comfyui/mock
  components/
    radio/                retro radio UI (dial, lamp, now-playing, request slip)
content/
  licenses.json           license manifest: one row per media file (required)
  personas/               DJ persona definitions
  schedule/               schedule inputs (playlist rules, blocks, seeds)
  dj-segments/            pre-generated segment scripts + durations manifest
  music/                  generated music catalog (tracks.json) + generation report
public/audio/
  music/                  CC0 music only (found tracks and the station's generated gen-* tracks)
  dj/                     pre-generated DJ segment audio
  idents/                 station idents / fallback beds
scripts/                  pre-generation scripts (DJ copy, TTS, music), run with node/npm
scripts/hooks/            guard scripts used by Kiro hooks and `npm run guards`
docs/                     plan, idea, usage log (user-owned; only append to 04-KIRO-USAGE-LOG.md)
.kiro/                    specs, steering, hooks (never gitignored)
```

## Rules

- Pure broadcast logic lives in `src/lib/**` and must not import React, Next.js, or browser globals. UI calls into it; it never calls into UI.
- Tests sit next to the code: `*.test.ts` for examples, `*.property.test.ts` for fast-check properties.
- Feature code depends on provider interfaces, not concrete providers. Concrete providers are chosen in one factory that reads env vars.
- Specs live under `.kiro/specs/<feature>/` (requirements, design, tasks). One spec per area: broadcast engine, DJ + TTS, requests, retro UI, local Ollama, generated music.
- Kiro write-up breadcrumbs go to `docs/kiro-notes.md`; the main log is `docs/04-KIRO-USAGE-LOG.md` (append rows only).
- Do not rewrite or delete files in `docs/` that the user wrote.
- Import alias: `@/*` maps to `src/*`.
