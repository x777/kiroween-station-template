---
inclusion: always
---

# Tech stack and hard constraints

## Stack

- **Next.js (App Router) + TypeScript (strict)**, React 19. Package manager: **npm** only (commit `package-lock.json`).
- **Tests:** Vitest + fast-check. `npm test` runs once and exits (never watch mode). Property-based tests for scheduler, DJ segment bounds and requests are required, not optional.
- **Lint/typecheck:** ESLint (`eslint-config-next`) and `tsc --noEmit`. `npm run check` = typecheck + lint + guards + tests.
- **Hosting:** a free tier that needs no credit card (Vercel Hobby, or Cloudflare Pages/Workers free). Decide at deploy time; do not add host-specific code before then.

## Budget rule: free tiers only

- Nothing that needs a credit card or can surprise-bill. If a "free" API asks for a card, do not use it.
- No paid MCP servers, no AWS/Sponsor credits on this project (Official Rules, Financial or Preferential Support).
- Kiro credits are for building, never for production inference.

## Text generation (DJ copy)

- LLM access goes through a **provider interface** (`LlmProvider`), never a direct SDK call from feature code.
- Implementations: Cloudflare Workers AI, Groq, Gemini (all free tier), local **Ollama** (no key, no account), plus a **deterministic mock**.
- Provider selected by `LLM_PROVIDER` env var (`mock` | `cloudflare` | `groq` | `gemini` | `ollama`). If the selected provider's key is missing, fall back to the mock and log a warning. The app and tests must never require a real key.
- **Ollama** (spec `.kiro/specs/local-ollama/`): DJ text never leaves this machine.
  - `OLLAMA_HOST` must be loopback (`localhost`, `127.x.x.x`, `::1`; empty = `http://127.0.0.1:11434`). Any other host falls back to the mock.
  - `OLLAMA_MODEL=auto`: `npm run dj:generate` picks the largest installed text model that fits this PC's RAM and GPU memory; `npm run ollama:setup` shows the choice and can pull a model. Cloud, embedding and abliterated or uncensored models are never picked.
  - Ollama not running, or the model not installed: continue on the mock with one warning. Hardware probing (`nvidia-smi`, `node:os`) stays in `scripts/`; tests never need a running Ollama.
- LLM calls happen at **build/pre-generation time** (scripts), not per listener request at runtime.

## Generated music

- Spec `.kiro/specs/generated-music/`. `npm run music:generate` asks the LLM for a brief per track (title, mood, tempo, instruments), renders an instrumental through a **`MusicProvider`** and adds it to the catalog with its licence row (see `licensing.md`). `npm run dj:generate` then writes an intro per track; the scheduler airs an intro only right before its own track.
- `MUSIC_PROVIDER` = `mock` | `comfyui`. `comfyui` renders MiniMax-Music3 on a ComfyUI on this machine; `COMFYUI_HOST` must be loopback (empty = `http://127.0.0.1:8188`). Anything else falls back to the deterministic mock with one warning. Tests never need ComfyUI, a GPU or the network.
- Pre-generation only, never per listener. Renders take minutes per track, so progress is cached in `.cache/music/` (gitignored) and nothing under `public/` or `content/` changes until every track was tried.

## Speech (TTS)

- DJ segments are **pre-generated** to audio files (Workers AI TTS or local Piper) by a script, with measured durations stored in a manifest.
- Runtime fallback when a segment audio file is missing: browser `speechSynthesis` reading the stored segment text; if that is unavailable, a legal ident or a short silence within the dead-air bound.
- Use only TTS voices whose model license allows public use (check each Piper voice model card). No cloned voices of real people.

## Broadcast model

- **No streaming server** (no Icecast, no always-on VPS). The "broadcast" is a deterministic schedule plus a shared **UTC station clock**; each client computes what is on air and seeks to the offset.
- Station time comes from the server (e.g. a `Date` header or tiny time endpoint) with an offset correction; the device clock is never the source of truth.
- Schedules are deterministic given the same date, seed, playlist and manifest.
- Dead-air bound `N` is one documented constant (default 2 s). Missing/unlicensed audio is skipped with a legal fallback, never silence beyond `N`.
- Broadcast logic (clock, scheduler, requests, DJ selection) is **pure TypeScript** with no React or browser imports, so it is testable in Node.

## Content and licensing

- **Music: CC0 only.** Every media file under `public/audio/` must have a row in `content/licenses.json` (see `licensing.md`). The license-guard hook enforces this.
- No copyrighted music, trademarked logos, brand slogans, or unlicensed imagery anywhere, including the demo video.

## Secrets

- Secrets live only in `.env` / `.env.local` (gitignored). `.env.example` is committed and lists every variable with an empty or mock value.
- Never hardcode, log, or commit keys. Server-only secrets must not use the `NEXT_PUBLIC_` prefix.
- When adding a new env var, add it to `.env.example` in the same change.

## Repo rules

- `.kiro/` stays at the repo root and is never gitignored (submission requirement). The gitignore guard hook enforces this.
- Do not git push or create remotes from the agent unless explicitly asked.
