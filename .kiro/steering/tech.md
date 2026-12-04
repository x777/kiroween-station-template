---
inclusion: always
---

# Tech stack and hard constraints

## Stack

- **Next.js (App Router) + TypeScript (strict)**, React 19. Package manager: **npm** only, with **npm workspaces** (`packages/*`, `apps/*`) and one root `package-lock.json` (commit it). React, React DOM and Next are installed once: apps depend on them, the core lists them as `peerDependencies`.
- **Layout:** the shared core `packages/station-core` (`@station/core`, TypeScript source, compiled by each app through `transpilePackages`) and one app per station under `apps/` (see `structure.md`; spec `.kiro/specs/station-template/`).
- **Tests:** Vitest (`test.projects`: repo scripts, core, each app) + fast-check. `npm test` runs once and exits (never watch mode). Property-based tests for scheduler, DJ segment bounds and requests are required, not optional; so are the station-template properties (config validation, block grid, music tiers, setup dry-run).
- **Lint/typecheck:** ESLint (`eslint-config-next`, one root flat config) and `tsc --noEmit` for every workspace member. `npm run check` = typecheck + lint + guards + tests + `npm run test:baseline` (the 458 pre-template tests must stay present, enabled and passing) + the production build of every app.
- **Hosting:** a free tier that needs no credit card (Vercel Hobby, or Cloudflare Pages/Workers free). Each app deploys as its own project with its app folder as the root. Decide at deploy time; do not add host-specific code before then.

## Budget rule: free tiers only

- Nothing that needs a credit card or can surprise-bill. If a "free" API asks for a card, do not use it.
- No paid MCP servers, no AWS/Sponsor credits on this project (Official Rules, Financial or Preferential Support), no Comfy Cloud or other paid generation service.
- Kiro credits are for building, never for production inference.

## Station config

- Each station is `apps/<app>/station.config.ts` (`defineStation({...})`) plus its `content/` folder: identity (name, call sign, tagline, era, theme), dial, seed, a 24-hour block grid, personas, segment types, music (tier, briefs, house band, credit text, ComfyUI settings), skin (palettes per theme, fonts, effects, notice and guide copy, labels), site copy and request rules.
- `validateStationConfig` is pure and hand-written (no new runtime dependency). An invalid config stops the dev server, the build and the generation scripts with errors that name the field path and the problem, for example `blocks[2].start: "24:00" is not a valid HH:MM UTC time.`
- Identity and look values have no core default; station-neutral settings (request limits, cadence, overrun, DJ slot gaps) default to the pre-template values. The dead-air bound and the 8 to 45 s DJ segment bounds are core constants, not config.
- `apps/<app>/src/station.ts` calls `createStation({ config, content })`; the core never imports station files. Scripts load the same files from `--station <dir>`.
- `apps/<app>/station.literals.json` lists the station's names and frequency for the core-neutrality guard. Run `npm run station:literals` after changing them; a test fails while the file is stale.

## Text generation (DJ copy)

- LLM access goes through a **provider interface** (`LlmProvider`), never a direct SDK call from feature code.
- Implementations: Cloudflare Workers AI, Groq, Gemini (all free tier), local **Ollama** (no key, no account), plus a **deterministic mock**.
- Provider selected by `LLM_PROVIDER` env var (`mock` | `cloudflare` | `groq` | `gemini` | `ollama`). If the selected provider's key is missing, fall back to the mock and log a warning. The app and tests must never require a real key.
- **Ollama** (spec `.kiro/specs/local-ollama/`): DJ text never leaves this machine. Ollama is the only tool text generation needs; `npm run ollama:setup` stays as it is.
  - `OLLAMA_HOST` must be loopback (`localhost`, `127.x.x.x`, `::1`; empty = `http://127.0.0.1:11434`). Any other host falls back to the mock.
  - `OLLAMA_MODEL=auto`: DJ generation picks the largest installed text model that fits this PC's RAM and GPU memory; `npm run ollama:setup` shows the choice and can pull a model. Cloud, embedding and abliterated or uncensored models are never picked.
  - Ollama not running, or the model not installed: continue on the mock with one warning. Hardware probing (`nvidia-smi`, `node:os`) stays in scripts; tests never need a running Ollama.
- LLM calls happen at **build/pre-generation time** (scripts, per station: `npm run generate -w apps/<app>`), not per listener request at runtime.
- The prompt's voice rules come from the station's `content/dj/voice-rules.md`. `.kiro/steering/dj-voice.md` is agent guidance only; no script reads it.

## Music tiers

The station config picks the tier in `music.tier`; an omitted tier means `bundled`. Spec `.kiro/specs/station-template/` (tiers, setup) builds on `.kiro/specs/generated-music/` (briefs, rendering, catalog).

- **Tier 1, `bundled` (default, zero install).** Bundled CC0 or verified public-domain tracks in the station's content and `public/audio/`, plus beds and stingers made in the browser: a pure, seeded recipe builder in the core and a Web Audio renderer in the browser ports. Procedural assets use the key `procedural:<presetId>`, have an exact duration and a licence row, and add no media file.
- **Tier 2, `generated`.** `npm run generate:music -w apps/<app>` asks the LLM for a brief per track (title, mood, tempo, instruments) and renders an instrumental through a **`MusicProvider`**: `comfyui` renders MiniMax-Music3 on a ComfyUI on this machine. The URL comes from `music.comfyui.url` (default `http://127.0.0.1:8188`; env `COMFYUI_HOST` overrides) and must be loopback. An optional install path comes from `music.comfyui.installPath` (env `COMFYUI_INSTALL_PATH` overrides; committed configs leave it empty). Only with an install path does the script start an unreachable ComfyUI, and then it stops only the process it started; it never stops a ComfyUI it did not start. Unreachable without an install path: one warning, then the deterministic mock. `MUSIC_PROVIDER=mock` forces the mock. Then DJ generation writes an intro per track; the scheduler airs an intro only right before its own track.
- **Tier 3, `npm run music:setup` (one-command setup for Tier 2).** Installs ComfyUI for new users through the official comfy-cli into `.tools/comfyui/` (gitignored): a Python 3.10+ venv, comfy-cli, ComfyUI with the GPU flag from the hardware probe, the custom nodes in the plan (none today: ComfyUI ships the MiniMax-Music3 nodes) and the three MiniMax-Music3 model files. comfy-cli runs with local routing only (never Comfy Cloud) and telemetry off. `--dry-run` prints the plan and does nothing: no process, no download, no file write. The script also reads `npm_config_dry_run`, because PowerShell drops the `--` of `npm run x -- --flag` and npm then takes `--dry-run` for itself. The model is downloaded only with `--accept-model-licence` (see the MiniMax-Music3 licence section in `licensing.md`).
- Pre-generation only, never per listener. Renders take minutes per track, so progress is cached in `.cache/music/` (gitignored) and nothing under `public/` or `content/` changes until every track was tried.
- Tests never need ComfyUI, a GPU, Python or the network. Setup tests cover the dry-run only, with fake probes and a fake runner; no test downloads a model or starts ComfyUI.

## Speech (TTS)

- DJ segments are **pre-generated** to audio files (Workers AI TTS or local Piper) by a script, with measured durations stored in a manifest.
- Runtime fallback when a segment audio file is missing: browser `speechSynthesis` reading the stored segment text in an English voice (the `rate` and `pitch` hints in the station config are validated but not applied yet); if that is unavailable, a legal ident or a short silence within the dead-air bound.
- Use only TTS voices whose model license allows public use (check each Piper voice model card). No cloned voices of real people.

## Broadcast model

- **No streaming server** (no Icecast, no always-on VPS). The "broadcast" is a deterministic schedule plus a shared **UTC station clock**; each client computes what is on air and seeks to the offset.
- Station time comes from the server (e.g. a `Date` header or tiny time endpoint) with an offset correction; the device clock is never the source of truth.
- The block grid is written in UTC `HH:MM` and tiles the day: each block runs from its start to the next block's start, with no gap or overlap. No other time zones.
- Schedules are deterministic given the same date, seed, playlist and manifest.
- Dead-air bound `N` is one documented constant (default 2 s). Missing/unlicensed audio is skipped with a legal fallback, never silence beyond `N`.
- Broadcast logic (clock, scheduler, requests, DJ selection) is **pure TypeScript** with no React or browser imports, so it is testable in Node.

## Deployment

- Each app ships its music and DJ segments pre-generated: its build needs no Ollama, ComfyUI, GPU, key or network, and reads only its own config and content plus the core.
- The runtime is the home page (rendered by the server per request, so the first frame names the show on air), the static media and the small route handlers `/api/time` and `/api/requests/*`. None of them calls a provider or the network.
- A static export is not set up (open item 2 of the station-template design), so the host must run Next.js. Without a usable answer from `/api/time` the clock takes the response's `Date` header, and the request slip shows its network notice.

## Content and licensing

- **Music: CC0, or verified public domain.** Every media file under an app's `public/audio/` and every procedural asset needs an allowed row in that app's `content/licenses.json` (see `licensing.md`). Generated music is labelled with its model's licence id and is not claimed as CC0, because the MiniMax-Music3 licence does not dedicate its output to CC0 and its training data is unpublished. The license-guard hook enforces this.
- No copyrighted music, trademarked logos, brand slogans, or unlicensed imagery anywhere, including the demo video. Fonts are system font stacks, or font files under OFL or Apache-2.0.

## Secrets

- Secrets live only in `.env` / `.env.local` (gitignored). Generation keys (LLM, TTS, music, ComfyUI) go in the root `.env.local`; an app's runtime variables (`REQUESTS_HASH_SALT`, `REQUEST_STORE`, `NEXT_PUBLIC_DEBUG_CLOCK`) go in that app's `.env.local`. Each `.env.example` is committed and lists its variables with an empty or mock value.
- Never hardcode, log, or commit keys. Server-only secrets must not use the `NEXT_PUBLIC_` prefix.
- When adding a new env var, add it to the owning `.env.example` in the same change.

## Repo rules

- `.kiro/` stays at the repo root and is never gitignored (submission requirement). The gitignore guard hook enforces this.
- Do not git push or create remotes from the agent unless explicitly asked.
