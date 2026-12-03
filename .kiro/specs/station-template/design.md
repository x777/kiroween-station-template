# Design Document: Station template

## Overview

This design turns Godwoken Air from one hard-coded station into a **Skeleton Crew** template: a lean shared engine plus a declarative config, proven by two deliberately different stations built from it. Nothing about the broadcast behaviour changes; station identity simply moves out of the code and into data.

What moves where, in one sentence: every pure module and provider interface under `src/lib/**`, the retro-radio React under `src/components/radio/**`, the pre-generation scripts and the test helpers move unchanged into a new package `packages/station-core` (`@station/core`), while each station's name, personas, palette, copy, schedule inputs and media move into an app folder under `apps/<station>/` that feeds the core a `StationConfig` and a content folder.

The template has **four layers**:

| Layer | Lives in | Role |
| --- | --- | --- |
| Core lib | `packages/station-core/src/lib/**` | Pure broadcast logic + provider interfaces (clock, scheduler, dj, requests, music, radio model, providers, config, procedural). No React, no Next, no station literals. |
| Core UI | `packages/station-core/src/components/radio/**` | The retro radio React components and browser ports, driven entirely by props/config. |
| App shell | `apps/<station>/app/**` + `apps/<station>/src/station.ts` | A thin Next.js App Router app that imports the core and its own config/content and renders. |
| Station config + content | `apps/<station>/station.config.ts` + `apps/<station>/content/**` + `apps/<station>/public/audio/**` | One declarative config and committed, pre-generated assets that describe this station. |

**Key decisions** (each with its reason):

- **Core package `packages/station-core`, npm name `@station/core`, private, `type: module`, exports TS source** via `"./*"`-style subpaths, with React/React DOM/Next as `peerDependencies`. *Reason:* one copy of React across apps; apps transpile the core's TypeScript via `transpilePackages`, so no build step for the core.
- **npm workspaces** `["packages/*", "apps/*"]` with a root `check` that typechecks, lints, runs guards, runs every test project, verifies the baseline, and builds both apps. *Reason:* one command proves the whole workspace after each migration step (Req 1.7, 17.2).
- **Config as `station.config.ts` exporting `defineStation({...})`**, but every consumer still runs the pure runtime validator. *Reason:* comments and types help template authors, yet types cannot check grid coverage, contrast or cross-references (Req 4).
- **One content hand-off module per app** (`apps/<app>/src/station.ts`) calls `createStation({ config, content })`; the core never imports an app file. *Reason:* the core stays station-neutral (Req 2.1, 2.3); scripts load the same files from `--station <dir>`.
- **Core-internal imports become relative**; apps keep `@/*` → their own `src/*` and import the core as `@station/core/...`. *Reason:* relative paths resolve identically in Next/Turbopack, Vitest, tsx and tsc without per-consumer alias config (Req 1.5).
- **Today's Godwoken Air identity and look values move into the legacy fixture config** `packages/station-core/src/test/fixtures/legacy-station/station.config.ts` (with the frozen copy of today's content beside it), which the existing tests use; station-neutral settings keep core defaults equal to today's values. *Reason:* the 458 existing tests keep passing (Req 2.1, 2.5, 17.4, 17.5).

**Explicitly unchanged in behaviour.** The UTC `Station_Clock` and its server-offset correction, the deterministic `Scheduler` (same date, seed, playlist and manifest ⇒ same `Schedule`), the license **closed world** (anything not listed and allowed is unplayable), the `Dead_Air_Bound` of 2000 ms, the 8000–45000 ms DJ-segment bounds, the `LlmProvider`/`TtsProvider`/`MusicProvider` interfaces and their mock fallbacks, and the purity rules of each layer (clock/scheduler/dj/requests/radio-model import no React, Next or browser globals; crypto, file-system and provider access enter only through injected ports). These are re-used as-is; the config only supplies their inputs.

## Architecture

### System view

```mermaid
flowchart TB
  subgraph buildtime["Build-time tools (this machine only)"]
    ollama["Ollama (text)"]
    comfy["ComfyUI MiniMax-Music3"]
    cli["comfy-cli"]
  end

  subgraph core["packages/station-core (@station/core)"]
    lib["Core lib\nsrc/lib: clock, scheduler, licenses,\ndj, requests, music, radio,\nproviders, config, procedural"]
    ui["Core UI\nsrc/components/radio"]
    scripts["scripts\ndj-generate, music-generate,\nollama-setup, music-setup"]
  end

  subgraph gwa["apps/godwoken-air"]
    gcfg["station.config.ts + content/ + public/audio/"]
    gshell["app shell (src/station.ts, app/**)"]
  end
  subgraph kcr["apps/kiro-community-radio"]
    kcfg["station.config.ts + content/ + public/audio/"]
    kshell["app shell (src/station.ts, app/**)"]
  end

  ollama --> scripts
  comfy --> scripts
  cli --> comfy
  scripts -->|"--station <dir>"| gcfg
  scripts -->|"--station <dir>"| kcfg

  lib --> gshell
  ui --> gshell
  lib --> kshell
  ui --> kshell
  gcfg -->|createStation| gshell
  kcfg -->|createStation| kshell

  gshell --> gsite["static pre-generated site"]
  kshell --> ksite["static pre-generated site"]
```

Build-time tools touch only the scripts; the deployed sites serve pre-generated, committed assets with no Ollama, ComfyUI, GPU, key or network call (Req 13.1).

### Repository tree after migration

```
├─ package.json                      # workspaces root; root scripts
├─ vitest.config.mts                 # test.projects = core + each app
├─ eslint.config.mjs                 # one flat config; globs updated to new paths
├─ tsconfig.base.json                # shared compiler options
├─ .env.example                      # generation vars (LLM/TTS/music/ComfyUI)
├─ .gitignore                        # adds .tools/
├─ README.md
├─ scripts/
│  ├─ hooks/                         # guards.mjs, run-guards.mjs (iterate workspaces)
│  └─ test-baseline/                 # baseline.json, moves.json, verify.mjs
├─ .tools/                           # gitignored; Tier 3 installs ComfyUI here
│  └─ comfyui/
├─ packages/station-core/
│  ├─ package.json                   # @station/core, private, type:module, exports TS
│  ├─ tsconfig.json                  # extends ../../tsconfig.base.json
│  ├─ scripts/                       # dj-generate.ts, music-generate.ts, ollama-*.ts, music-setup.ts
│  └─ src/
│     ├─ lib/
│     │  ├─ clock/ scheduler/ licenses/ dj/ requests/ music/ radio/ providers/
│     │  ├─ config/                  # schema.ts, validate.ts, define-station.ts, create-station.ts, block-grid.ts
│     │  └─ procedural/              # Procedural_Audio_Generator (Tier 1 Web Audio)
│     ├─ components/radio/           # moved UI + radio.css (structural)
│     └─ test/
│        ├─ no-network.setup.ts
│        └─ fixtures/legacy-station/ # frozen copy of today's Godwoken content
└─ apps/
   ├─ godwoken-air/
   │  ├─ package.json                # depends on "@station/core": "*"
   │  ├─ next.config.ts              # transpilePackages, turbopack.root
   │  ├─ tsconfig.json               # @/* → ./src/*
   │  ├─ .env.example                # runtime vars (salt, store, debug clock)
   │  ├─ station.config.ts           # defineStation({...})
   │  ├─ src/station.ts              # createStation({ config, content })
   │  ├─ app/                        # page.tsx, layout.tsx, skin.css, api/time, api/requests
   │  ├─ content/                    # personas, schedule, dj-segments, music, requests, licenses.json
   │  └─ public/audio/               # music, dj, idents
   └─ kiro-community-radio/          # same shape, different config + content
```

### npm workspaces setup

Root `package.json` declares `"workspaces": ["packages/*", "apps/*"]`. The core is a dependency of each app as `"@station/core": "*"`, resolved to the workspace package by the npm symlink. The core's `package.json` exports TypeScript source:

```jsonc
{
  "name": "@station/core",
  "private": true,
  "type": "module",
  "exports": {
    "./lib/*": "./src/lib/*.ts",
    "./components/*": "./src/components/*.tsx",
    "./config": "./src/lib/config/index.ts"
  },
  "peerDependencies": { "next": "^16", "react": "^19", "react-dom": "^19" }
}
```

Each app's `next.config.ts` adds `transpilePackages: ["@station/core"]` so Next/Turbopack compiles the core's raw TS, and sets `turbopack.root` to the repo root so module resolution spans the workspace (Turbopack detects the root from `package-lock.json`, but a monorepo app imports source outside its own folder, so the root is set explicitly).

### Mapping table (today → new home)

| Today | New home | Notes |
| --- | --- | --- |
| `src/lib/clock,scheduler,licenses,dj,requests,music,providers/**` | `packages/station-core/src/lib/<same>/**` | Moved verbatim; `@/...` → relative imports. |
| `src/lib/radio/**` | `packages/station-core/src/lib/radio/**` | Station literals removed; values read from config (see Defaults table). |
| — (new) | `packages/station-core/src/lib/config/**` | `StationConfig` schema, validator, `defineStation`, `createStation`, Block_Grid → `BlockConfig` adapter. |
| — (new) | `packages/station-core/src/lib/procedural/**` | Tier 1 `Procedural_Audio_Generator` (Web Audio). |
| `src/components/radio/**` | `packages/station-core/src/components/radio/**` | UI moved; `browser-ports.ts` keeps `speechSynthesis`/`Audio` at the edge. |
| `src/test/**` | `packages/station-core/src/test/**` | Plus `fixtures/legacy-station/` frozen content. |
| `app/page.tsx` | `apps/godwoken-air/app/page.tsx` | Thin; reads `createStation()` output from `src/station.ts`. |
| `app/layout.tsx` | `apps/godwoken-air/app/layout.tsx` | `metadata` from `config.site`. |
| `app/globals.css` | split: core `src/components/radio/radio.css` (structure) + `apps/<app>/app/skin.css` (palette vars, effects) | Per-app skin emits the `--radio-*` tokens from `skin.themes`; a test keeps them equal to the config (replacing today's `palette.test.ts` globals check). |
| `app/api/time/**` | `apps/<app>/app/api/time/**` | Behaviour unchanged (server UTC ms). |
| `app/api/requests/**` | `apps/<app>/app/api/requests/**` | Thin route handlers stay per-app; `_lib/context.ts` + `crypto-port.ts` logic moves to `@station/core/lib/requests`; `_lib/content.ts` becomes a per-app loader of station content. |
| `scripts/dj-generate.ts`, `music-generate.ts`, `ollama-setup.ts`, `ollama-probe.ts`, `generate-placeholder-audio.mjs` | `packages/station-core/scripts/<same>` | `main({ root })` gains `--station <dir>` (default cwd). |
| — (new) | `packages/station-core/scripts/music-setup.ts` | Tier 3 one-command setup, `--dry-run`. |
| `scripts/hooks/*` | `scripts/hooks/*` (root) | `License_Guard`/`Core_Neutrality_Guard` iterate every workspace member. |
| — (new) | `scripts/test-baseline/{baseline.json,moves.json,verify.mjs}` | `npm run test:baseline`. |
| `content/**` | `apps/godwoken-air/content/**` (+ frozen copy to core fixtures) | |
| `public/audio/**` | `apps/godwoken-air/public/audio/**` | 4 ident/bed WAVs and 5 music placeholder WAVs move (no DJ audio exists yet; `public/audio/dj/` only has .gitkeep); Kiro Community Radio adds its own. |
| `.env.example` | root `.env.example` (generation) + `apps/<app>/.env.example` (runtime) | See env split. |
| `vitest.config.mts` | root `test.projects` + reuse of `no-network.setup.ts` by every project | |
| `eslint.config.mjs` | root flat config, globs retargeted to `packages/station-core/src/lib/**` and `apps/*/app/**` | Purity rules preserved. |
| `tsconfig.json` | `tsconfig.base.json` + per-member `tsconfig.json` (`extends`) | |
| `next.config.ts` | per-app `next.config.ts` (`transpilePackages`, `turbopack.root`) | |
| `README.md` | root `README.md` | Workspace, two stations, three tiers, per-app scripts. |

### Scripts

Root scripts:

| Script | Command | Purpose |
| --- | --- | --- |
| `typecheck` | `tsc --noEmit` per member | Type safety across the workspace. |
| `lint` | `eslint .` (one flat config) | Purity and import rules. |
| `guards` | `node scripts/hooks/run-guards.mjs all` | License + core-neutrality + .kiro + purity guards over every member. |
| `test` | `vitest run` with `test.projects` | Core + each app project; every project uses the no-network setup. |
| `test:baseline` | `node scripts/test-baseline/verify.mjs` | Fails if any baseline test is missing, skipped or failing. |
| `build` | `npm run build --workspaces --if-present` | Production build of each app. |
| `check` | `typecheck && lint && guards && test && test:baseline && build` | One gate per migration step (Req 1.7, 17.2). |
| `ollama:setup` | `tsx packages/station-core/scripts/ollama-setup.ts` | Unchanged local text-model setup (Req 10.12). |
| `music:setup` | `tsx packages/station-core/scripts/music-setup.ts` | Tier 3 ComfyUI setup (Req 11). |

Per-app scripts (`apps/<app>/package.json`), where core scripts receive `--station .`:

| Script | Command | Purpose |
| --- | --- | --- |
| `dev` | `next dev` | Local dev server (run manually). |
| `build` | `next build` | Static pre-generated build. |
| `start` | `next start` | Serve the build. |
| `generate` | `tsx ../../packages/station-core/scripts/dj-generate.ts --station .` | DJ copy + TTS for this station. |
| `generate:music` | `tsx ../../packages/station-core/scripts/music-generate.ts --station .` | Tier 2 renders for this station. |
| `test` | `vitest run` | This app's tests. |

Flags are read from `argv` and `npm_config_*` (PowerShell drops the `--` separator), exactly as `parseMusicArgs` already does; `--station` defaults to the current working directory and maps onto the existing `main({ root })` option.

### Environment split

| Scope | Variables |
| --- | --- |
| Root `.env.example` (generation, build-time) | `LLM_PROVIDER`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_LLM_MODEL`, `GROQ_API_KEY`, `GROQ_MODEL`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `OLLAMA_HOST`, `OLLAMA_MODEL`, `TTS_PROVIDER`, `CLOUDFLARE_TTS_MODEL`, `PIPER_BIN`, `PIPER_VOICE_MODEL`, `MUSIC_PROVIDER`, `COMFYUI_HOST`, `COMFYUI_INSTALL_PATH` (new; overrides `station.config.ts` `music.comfyui.installPath`). |
| Per-app `apps/<app>/.env.example` (runtime) | `REQUESTS_HASH_SALT`, `REQUEST_STORE`, `NEXT_PUBLIC_DEBUG_CLOCK`. |

Server-only secrets never use the `NEXT_PUBLIC_` prefix; adding a variable means adding it to the owning `.env.example` in the same change.

## Station_Config

The `StationConfig` is the one declarative object a station author writes. The core reads every station-specific value from it (Req 2.3, 3). Long prose (persona lines, request templates, tips, history notes, moderation) stays in JSON/Markdown under the content folder and is referenced by path.

```typescript
export interface StationConfig {
  /** Identity shown to listeners and used in copy (Req 3.1). */
  identity: {
    name: string;        // "Godwoken Air"
    callSign: string;    // fictional, checked against real US call signs before launch
    tagline: string;
    era: string;         // "1930s American AM"
    theme: string;       // default theme; must exist in skin.themes
  };

  /** Dial band and positions: integers in the band unit so stepping is exact (Req 3.2). */
  dial: {
    band: "AM" | "FM";   // AM → kHz, FM → tenths of a MHz
    min: number;
    max: number;
    step: number;        // fine step (arrow key)
    page: number;        // coarse step (page key); a multiple of step
    station: number;     // the station's own frequency
    lockOnHalfWidth: number; // ± lock-on range around station
  };

  /** Scheduler seed; same date + seed + inputs ⇒ same Schedule (Req 3.3). */
  seed: string;

  /**
   * Block_Grid: ordered blocks that tile a 24 h UTC day (Req 3.4, 5).
   * Each block runs from its `start` to the next block's `start`; the block with the
   * latest start wraps past midnight to the first block's start, so the day is fully
   * covered with no gap or overlap by construction (sorted, unique starts).
   */
  blocks: BlockGridEntry[];

  /** Persona set (Req 3.5, 7). */
  personas: PersonaConfig[];

  /** Segment kinds and their placement (Req 3.6, 6). */
  segmentTypes: SegmentTypeConfig[];

  /** Music tier, briefs and provider settings (Req 3.7, 10). */
  music: MusicConfig;

  /** UI theme: palettes, fonts, effects, copy (Req 3.8, 9). */
  skin: SkinConfig;

  /** Visible English strings of the app shell (Req 3.9). */
  site: SiteCopy;

  /** Request-line limits and cadence (Req 3.10, 8). */
  requests: RequestRulesConfig;

  /** Station content folder, relative to the app root (Req 3.11). */
  contentDir: string;
}

interface BlockGridEntry {
  id: string;          // "evening", "late-night", or any station id
  name: string;        // "Evening show"
  personaId: string;   // must be defined in personas
  start: string;       // "HH:MM" UTC; block end = next block's start
  themeName: string;   // must exist in skin.themes
  showLabel?: string;  // visible label; late-night today → "After Dark with {persona}"
  handOffIn?: boolean; // block opens with a hand-off segment (late-night today)
  overrunMs?: number;  // how long this block's last item may run past its end (late-night 600000)
  beds: { file: string; durationMs: number }[]; // idents/beds, measured durations
  playlistRules: { allowDjSlots: boolean; minTrackGapForDj?: number }; // default gap 2
  segmentKinds: string[];   // kinds used in this block (subset of segmentTypes)
  requestCadence?: number;  // request reads per block occurrence (overrides requests.cadence)
}

interface PersonaConfig {
  id: string;            // "evening-host"
  displayName: string;   // fictional, e.g. "Mara Vell"
  character: string;     // tone/description used in prompts (today's `tone`)
  promptStyle: { styleRules: string[]; maxWords: number }; // maxWords 70 today
  voice: {
    piper?: string;        // piper voiceId, e.g. "en_US-ljspeech-high"
    cloudflare?: string;   // cloudflare voice, e.g. "en"
    speechSynthesis?: { rate?: number; pitch?: number }; // browser fallback hints
  };
  linesFile: string;     // personas/<id>.lines.json: fallbackLines + requestRead templates
}

interface SegmentTypeConfig {
  kind: string;          // base: intro | back-announce | station-ident | hand-off | request-read;
                         // extra: tip | shout-out | history-note
  source: "llm" | "lines";   // llm = generated at build; lines = read verbatim from a lines file
  linesFile?: string;    // required when source === "lines" (owner-verified lines)
  placement: {
    blocks?: string[];       // block ids where this kind may appear (default: all)
    atBlockStart?: boolean;  // opens a block occurrence (hand-off)
    betweenTracks?: boolean; // mid-block DJ slot
    minTrackGap?: number;    // tracks required between two of this kind
  };
}

interface MusicConfig {
  tier: "bundled" | "generated";  // default "bundled" (Req 10.8)
  houseBand: string;              // "Godwoken Air House Band"
  creditText: string;             // on-air disclosure, contains "{model}" (Req 12.4)
  briefs: Record<string, {        // keyed by block id
    style: string;                // e.g. "warm instrumental lounge…"
    bpm: [number, number];        // tempo range for this block
    moods: string[];
    instruments: string[][];      // instrument sets, as in BANK; a template brief uses one set
    titleWords: {                 // template-brief title bank
      adjectives: string[];       // fill {A}, e.g. "Amber"
      nouns: string[];            // fill {N}, e.g. "Lantern"
      patterns: string[];         // use {A} and {N}, e.g. "{A} {N}", "{N} at Dusk"
    };
    fallbackSuffix: string;       // suffix of the last-resort title "<adjectives[0]> <nouns[0]> <fallbackSuffix>",
                                  // today picked by block id; legacy fixture: "Evening" / "Night"
    count: number;                // tracks to plan for this block
  }>;
  procedural?: {                  // Tier 1 Web Audio presets (no media file)
    beds: ProceduralPreset[];
    stingers: ProceduralPreset[];
  };
  comfyui?: { url?: string; installPath?: string }; // loopback url; installPath empty in committed config
}

interface SkinConfig {
  themes: Record<string, PaletteTokens>;  // keyed by theme name
  fonts: { display: string; type: string }; // system stacks or OFL/Apache files (Req 9.5)
  effects: {
    tubeGlow?: boolean; crackle?: boolean; grain?: boolean;
    cursorBlink?: boolean; scanlines?: boolean;
  };
  copy: {
    notices: Record<string, { opening: string; plain: string }>; // keyed by failure code
    guide: { name: string; steps: { id: string; text: string }[] };
    labels: Record<string, string>; // control labels (power, tune in, dial, send…)
  };
}

interface PaletteTokens { // same eight tokens as today's Palette type
  background: string; surface: string; text: string; mutedText: string;
  accent: string; outline: string; lampOn: string; lampOff: string;
}

interface SiteCopy {
  title: string;        // layout metadata title
  description: string;  // layout metadata description
  footer?: string;
  disclaimer?: string;
}

interface RequestRulesConfig {
  limits: {
    displayNameMax: number; // 32
    dedicationMax: number;  // 200
    ttlMs: number;          // 1_800_000
    airLeadMs: number;      // 90_000
    perListener: number;    // 3
    perNetwork: number;     // 10
    windowMs: number;       // 3_600_000
    queueCapacity: number;  // 20
  };
  moderationFile: string;   // requests/moderation.json
  cadence?: number;         // default request reads per block occurrence
}

interface ProceduralPreset { id: string; waveform: "sine" | "triangle" | "square"; notes: number[]; pulseHz: number; level: number; seconds: number; }
```

### Block_Grid → BlockConfig adapter

The grid is normalised into a **generalised `BlockConfig`** in which every block carries its own window `[start, nextStart)` (the latest start wraps past midnight to the first), by `normalizeBlocks` — see "Block grid engine" under Components and Interfaces. A legacy `BlockConfig` (one `window` block plus the evening complement) is normalised by the same function: the window block keeps its `window` and the complement block gets `[windowEnd, windowStart)`, so the scheduler consumes one shape for any block count (today's two blocks here, 5–7 for Kiro Community Radio). Godwoken Air's legacy grid, kept in the legacy fixture config (`late-night` `23:00–03:00`, evening the complement), must normalise to intervals identical to today's and yield the same `Schedule` for the same seed, playlist, manifest and date (Req 5.5).

### Defaults table

Identity and look values have no core default, because non-test core source may contain no station literal (Req 2.1, enforced by the Core_Neutrality_Guard): the station name, seed, call sign, Block_Grid, dial band and positions (every `dial` field except `page`), palettes, theme names, show names and labels, notice and guide copy, house band, credit text, brief styles, tempo ranges and word banks, persona fields and site metadata are required Station_Config fields. Today's values for them live only in the legacy fixture config `packages/station-core/src/test/fixtures/legacy-station/station.config.ts`, which the legacy tests use. Station-neutral settings (request limits and cadence, per-block overrun, DJ slot gap, dial page step and track counts) keep core defaults equal to today's values (Req 2.5).

| Constant (today) | File | Config field | Default | Default lives in |
| --- | --- | --- | --- | --- |
| `STATION_SEED` `"godwoken-air"` | `scheduler/constants.ts` | `seed` | `"godwoken-air"` | legacy fixture |
| `STATION_NAME` / `STATION_DISPLAY_NAME` `"Godwoken Air"` | `dj/constants.ts`, `radio/constants.ts` | `identity.name` | `"Godwoken Air"` | legacy fixture |
| layout `metadata.title` | `app/layout.tsx` | `site.title` | `"Godwoken Air"` | legacy fixture |
| layout `metadata.description` | `app/layout.tsx` | `site.description` | today's sentence | legacy fixture |
| `DIAL_MIN_TENTHS` 875 | `radio/constants.ts` | `dial.min` (FM) | 875 | legacy fixture |
| `DIAL_MAX_TENTHS` 1080 | `radio/constants.ts` | `dial.max` | 1080 | legacy fixture |
| `DIAL_STEP_TENTHS` 1 | `radio/constants.ts` | `dial.step` | 1 | legacy fixture |
| `DIAL_PAGE_TENTHS` 10 | `radio/constants.ts` | `dial.page` | 10 | core default |
| `STATION_FREQUENCY_TENTHS` 966 | `radio/constants.ts` | `dial.station` | 966 | legacy fixture |
| `LOCK_ON_HALF_WIDTH_TENTHS` 2 | `radio/constants.ts` | `dial.lockOnHalfWidth` | 2 | legacy fixture |
| band (implicit FM, tenths of MHz) | `radio/constants.ts` | `dial.band` | `"FM"` | legacy fixture |
| `PALETTES.evening` / `.late-night` | `radio/palette.ts` | `skin.themes.<name>` | today's eight tokens per theme | legacy fixture |
| theme flag `"late-night"` + `themeFlag` | `radio/theme.ts` | `blocks[].themeName` | `"evening"` / `"late-night"` | legacy fixture |
| `lateNightLabel` → `"After Dark with {name}"` | `radio/theme.ts` | `blocks[].showLabel` | `"After Dark with {persona}"` for late-night | legacy fixture |
| `BLOCK_NAME` show names | `radio/now-playing-text.ts` | `blocks[].name` | `"the evening show"` / `"the late-night show"` | legacy fixture |
| `HAUNTED_MESSAGES` (9 codes) | `radio/haunted-messages.ts` | `skin.copy.notices.<code>` | today's `opening`/`plain` pairs | legacy fixture |
| `GUIDE_TEXT` (Wisp, 3 steps) | `radio/guide.ts` | `skin.copy.guide` | today's three steps | legacy fixture |
| `HOUSE_BAND` | `music/constants.ts` | `music.houseBand` | `"Godwoken Air House Band"` | legacy fixture |
| `generatedMusicCredit` text | `music/credits.ts` | `music.creditText` | today's sentence with `{model}` | legacy fixture |
| `DEFAULT_TRACK_COUNTS` `{evening:8, late-night:6}` | `music/constants.ts` | `music.briefs.<block>.count` | 8 / 6 | core default |
| `BLOCK_BPM` `{evening:[70,100], late-night:[52,76]}` | `music/constants.ts` | `music.briefs.<block>.bpm` | `[70,100]` / `[52,76]` | legacy fixture |
| `BLOCK_STYLE` + `BANK` word bank (`adjectives`, `nouns`, `patterns`, `moods`, `instruments`) + last-resort title suffix | `music/brief.ts` | `music.briefs.<block>.style`/`moods`/`instruments`/`titleWords`/`fallbackSuffix` | today's strings and instrument sets; `fallbackSuffix` `"Evening"` / `"Night"` | legacy fixture |
| `block-config.json` blocks + `lateNightOverrunMs` 600000 | `content/schedule` | `blocks[]` + `blocks[].overrunMs` | evening/late-night, 600000 | legacy fixture (`blocks[]`); core default (`overrunMs`) |
| `DISPLAY_NAME_MAX` 32 … `QUEUE_CAPACITY` 20 | `requests/constants.ts` | `requests.limits.*` | 32 / 200 / 1800000 / 90000 / 3 / 10 / 3600000 / 20 | core default |
| persona `maxWords` 70, `styleRules`, `tone` | `content/personas/*.json` | `personas[].promptStyle` / `character` | today's values | legacy fixture |
| persona `voices` | `content/personas/*.json` | `personas[].voice` | `piper: en_US-ljspeech-high`, `cloudflare: en` | legacy fixture |

Script generation seed (`DEFAULT_SEED = "godwoken"` in `dj-generate.ts`/`music-generate.ts`) stays a **script `--seed` argument**, not a station field; it seeds content generation, while `config.seed` is the scheduler seed.

`DEAD_AIR_BOUND_MS` (2000) and the DJ-segment bounds `DJ_SEGMENT_MIN_MS`/`DJ_SEGMENT_MAX_MS` (8000/45000) stay **core constants, not config fields**. *Reason:* they are the contest's safety guarantees — bounded dead air and the 8–45 s segment length — that every station must honour (Req 6.5; broadcast-engine Req 5.1), not stylistic choices; making them configurable would let a station break an invariant the property tests depend on.

### defineStation / createStation

```typescript
// Identity helper: types only, returns its argument unchanged. No runtime validation.
export function defineStation(config: StationConfig): StationConfig;

// Loader + validator: validates the config, parses the referenced content, returns the
// station context. Throws with Field_Path errors on invalid config (fail-fast).
export function createStation(input: { config: StationConfig; content: StationContent }): Station;

interface Station {
  config: ValidStationConfig;
  program: ProgramContext;             // base schedule inputs + overlay + resolve (today's RadioContent.program)
  personas: Persona[];
  personaNames: Record<string, string>;
  rules: ContentRules;
  skin: ResolvedSkin;                  // palettes + emitted CSS-var map, effects, copy
  requests: RequestContent;            // content for the route handlers
}
```

How the layers use it:

- **`apps/<app>/src/station.ts`** imports `station.config.ts` and its content JSON/text, calls `createStation`, and exports the `Station`. This module runs once at import, so an invalid config throws before any page renders.
- **`app/layout.tsx`** reads `station.site` for `metadata`; **`app/page.tsx`** reads `station.program`/`station.personaNames`/`station.skin` and passes them to `@station/core/components/radio/RadioApp`.
- **Route handlers** (`app/api/requests/*`) build their context from `station.requests` (replacing today's `loadCommittedContent`).
- **Scripts** load the same `station.config.ts` and content from `--station <dir>` and run the same validator before any provider call or write.

## Config_Validator

The validator is hand-written, pure and total — no new runtime dependency, matching the style of `parsePersona`/`parseBlockConfig` — and performs no network, file-system or provider access (Req 4.5).

```typescript
export function validateStationConfig(raw: unknown):
  | { ok: true; config: ValidStationConfig }
  | { ok: false; errors: ConfigError[] };

export interface ConfigError { path: string; message: string } // path is a Field_Path
```

### Checks, in order

1. **Shape and types.** `raw` is an object; every required section and field is present with the right primitive/array/object type. Unknown top-level keys are reported.
2. **Identity strings.** `identity.name`, `callSign`, `tagline`, `era`, `theme` are non-empty strings.
3. **Dial integers and ordering.** `band ∈ {AM, FM}`; `min`, `max`, `step`, `page`, `station`, `lockOnHalfWidth` are integers; `min < station < max`; `step ≥ 1`; `(station − min) % step === 0` and `(max − min) % step === 0`; `page % step === 0`; `lockOnHalfWidth ≥ 0`.
4. **Grid.** `blocks` is non-empty; block `id`s are unique; each `start` matches `HH:MM` (00:00–23:59); starts are unique. Sorting by start and ending each block at the next start (latest wraps to the first) tiles the 24 h day with no gap or overlap **by construction**, so uniqueness + valid times is the coverage check (Req 5.1, 5.2).
5. **Persona references.** Every `blocks[].personaId` exists in `personas`; every `personas[].id` is unique.
6. **Theme references.** `identity.theme` and every `blocks[].themeName` exist in `skin.themes`.
7. **Segment kinds.** Every `blocks[].segmentKinds` entry is declared in `segmentTypes`; every `segmentTypes[]` with `source: "lines"` names a `linesFile`; base kinds are recognised and extra kinds are allowed (Req 6.3, 6.4).
8. **Contrast.** For each theme, `text` and `mutedText` reach ≥ 4.5:1 against `background` and `surface`; `accent` and `outline` reach ≥ 3:1 (Req 9.2), using the existing WCAG `contrastRatio`.
9. **Request limits.** Every `requests.limits.*` is a positive integer; `displayNameMax`, `dedicationMax`, `queueCapacity`, `perListener`, `perNetwork` ≥ 1; `ttlMs`, `airLeadMs`, `windowMs` ≥ 1.
10. **Music tier.** `music.tier ∈ {bundled, generated}`; `creditText` contains `{model}`; each `briefs.<block>` block id is a grid block and has a valid `bpm` range (`lo ≤ hi`) and `count ≥ 0`; every `titleWords.patterns` entry contains `{A}` or `{N}`, the `titleWords` lists, `moods` and `instruments` are non-empty, and every instrument set has 1–5 entries (`INSTRUMENTS_MAX`).
11. **ComfyUI url.** When `music.comfyui.url` is set, its host is loopback (`localhost`, `127.x.x.x`, `::1`); any other host is an error (Req 10.5, 11.2).
12. **Copy lengths.** Each `skin.copy.notices.<code>` has `opening + " " + plain` ≤ 160 characters; each `skin.copy.guide.steps[].text` ≤ 140 characters (today's `HAUNTED_MESSAGE_MAX` / `GUIDE_STEP_MAX`).

### Example messages

```
dial.station: 2000 is outside the band [875, 1080].
dial.step: station 966 is not reachable from min 875 by step 4 (966 − 875 = 91 is not divisible by 4).
blocks[1].start: "24:00" is not a valid HH:MM UTC time.
blocks[2].start: "23:00" duplicates blocks[1].start; each block needs a unique start.
blocks[0].personaId: "evening-host" is not defined in personas.
skin.themes.evening: text #cdb79a on surface #2c1d12 has contrast 3.9:1, below the 4.5:1 minimum.
```

### Fail-fast points

- **`createStation` at module load.** The dev server and the production build import `apps/<app>/src/station.ts`, so an invalid config throws Field_Path errors before any output is produced (Req 4.3).
- **Script start.** `dj-generate`/`music-generate`/`music-setup` validate the loaded config first and stop with the error list before any provider call or write (Req 4.3).
- **`station:validate` helper.** A small exported function runs the validator over a config and is used by tests that assert both shipped configs are valid and that representative broken configs fail (Req 18.2).

### Cross-file checks (loader, not the pure validator)

Checks that require reading other files stay out of the pure validator and run in the loader (`createStation`) and scripts, reporting the same `ConfigError` shape so the author sees one consistent error style:

- persona `linesFile` and segment `linesFile` exist and parse;
- `playlist.json` entries reference block ids that exist in the grid;
- `moderationFile` exists and parses;
- media referenced by manifest rows exists under the app's `public/audio/`.

This keeps `validateStationConfig` no-I/O (Req 4.5) while still giving fail-fast, Field_Path-shaped errors for file-level problems before the dev server, build or scripts produce output.

## Components and Interfaces

This section generalises the engine the two stations share. Each subsection names the modules it touches, says which existing functions keep their signatures (so the Baseline_Test_Set keeps compiling) and which gain an optional parameter with a today-equal default.

### Block grid engine (`packages/station-core/src/lib/scheduler`)

Today `resolveBlockIntervals` knows one late-night `window` plus the evening complement; the template needs N blocks (5–7 for Kiro Community Radio). Reading `blocks.ts`, `build-schedule.ts`, `dj-slots.ts`, `load-inputs.ts`, `constants.ts`, `types.ts` and the broadcast-engine design, the generalisation is:

- **`BlockId`** widens from `"evening" | "late-night"` to `string` (Req 5). The Config_Validator still guarantees unique block ids and full-day coverage, so nothing downstream has to re-check.
- **`BlockDefinition.window`** is always present *after normalisation* (the optional/complement shape disappears inside the engine).
- **`normalizeBlocks(config): NormalizedBlockConfig`** (new, pure): for a grid, sort the unique starts and set each block window to `[start, nextStart)`, the latest wrapping past midnight to the first; for a legacy config, the `window` block keeps its window and the complement block gets `[windowEnd, windowStart)`, and the legacy `lateNightOverrunMs` maps onto that window block's `overrunMs`. One shape results for any block count.
- **`resolveBlockIntervals(date, config)`** and **`blockAt(ms, intervals)`** keep their signatures. They now expand every normalised window into absolute intervals over the same span as today — previous midnight to two days later — then sort; unique starts + full-day tiling make the intervals non-overlapping and covering by construction, so `intervalAt` still binary-searches one block per instant.

How today's late-night-specific rules generalise to every boundary:

| Rule (today, late-night) | Generalised form |
| --- | --- |
| Per-block overrun bound (`iv.endMs + overrun` for late-night, `+ longestEvening` for evening) | `limit = min(dayEnd, iv.endMs + overrunBound(b))`, where `overrunBound(b) = b.overrunMs ?? longestApprovedTrack(b)`. Late-night keeps `overrunMs = 600000`; evening has no `overrunMs`, so it falls back to its longest approved track — exactly today. |
| First late-night item starts ≤ window start + longest evening track (Req 7.7) | A boundary A→B is crossed when the cursor enters B's interval; A's last item may overrun by up to `overrunBound(A)`, so B's first item starts at the first item boundary at/after B's nominal start. Holds at every boundary, not just evening→late-night. |
| Hand-off opens the late-night block | A block with `handOffIn` opens with a hand-off: `blockRuntime.startSegment` prefers `findHandOff` for that block; `buildSegmentPlan` plans `hand-off` for blocks with `handOffIn` (was `blockId !== "late-night"`); the selector's `isHandOffSlot` protects the slot for `handOffIn` blocks (see Request rules). |
| Carry-over across midnight | `validCarryOver`/`scheduleForStationTime` are already block-agnostic; unchanged. |
| DJ slot rules | `allowDjSlots` and `minTrackGapForDj` are already read per block from `playlistRules`; unchanged. |

Signatures:

| Keep as-is | Gain a default / change internals | New |
| --- | --- | --- |
| `buildSchedule(inputs)`, `occurrencesOf`, `resolveBlockIntervals`, `blockAt`, `intervalAt`, `windowOccurrenceAt`, `windowMs`, `isInWindow`, `findBlock`, `midnightUtc`/`utcDateOf`/`addDays`/`parseHhMm`/`timeOfDay`, `isValidSegment`, `findHandOff`, `chooseSegment`, `parseBlockConfig` (kept for the legacy fixture) | `buildSchedule` internals: build a `Map<BlockId, BlockRuntime>` by looping `config.blocks` instead of the fixed `{ evening, "late-night" }` record, and compute `overrunBound`/`longestApprovedTrack` per block; `lateNightWindow` retained only for the test oracle | `normalizeBlocks(config)` |

**Migration safety.** Keep the current two-block `resolveBlockIntervals` (and the helpers' `lateWindow`/`lateOccurrence`) as a test-only oracle in `scheduler/testing/block-grid-legacy.ts`. Land a fast-check **legacy-equivalence property** first: for random legacy inputs (today's `arbScheduleInputs`), `normalizeBlocks` + the new `resolveBlockIntervals` produce intervals equal to the oracle, and `buildSchedule` returns an identical `Schedule`. Only after that property is green swap the implementation, then run the broadcast-engine properties (p05–p18) on both the legacy fixture and multi-block grids.

### Segment types and station lines (`src/lib/dj`)

Reading `types.ts`, `segment-plan.ts`, `copy-prompt.ts`, `copy-validator.ts`, `generate.ts`, `persona.ts`, `request-read.ts`:

- **Base kinds stay**: `intro`, `back-announce`, `station-ident`, `hand-off`, `request-read`. Station kinds — `tip`, `shout-out`, `history-note` — are declared in `segmentTypes` (`SegmentTypeConfig[]`). `SegmentRow.kind` is already `string`, so the manifest and codec round-trip station kinds with no change.
- **Kind records** `KIND_PURPOSE` (copy-prompt) and `KIND_LABEL` (generate) become `Record<string, string>` seeded with the base entries and extended from `segmentTypes`, with a generic fallback for any unlisted kind. `SegmentKind` stays the base union for the base pipeline; planning is driven by the declared `segmentTypes` list rather than the hard-coded `KIND_ORDER`.
- **`source: "lines"`** kinds read owner-verified lines verbatim from a lines file of shape `{ lines: [{ id, text, verifiedBy?, verifiedOn?, sourceUrl? }] }`, optionally wrapped by a persona template with a `{line}` placeholder — no LLM rewriting of the fact itself. The rendered segment still passes the Copy_Validator, the persona `maxWords` limit and the 8000–45000 ms bounds (`estimateDurationMs`); a line whose segment would exceed the bounds is omitted (Req 6.5). `source: "llm"` kinds generate as today.
- **Flow**: `buildSegmentPlan` gains an optional `segmentTypes` (default = base kinds) and plans, per block, only kinds whose `placement.blocks` include that block; `source: "lines"` items carry the line id/text into the plan. `runGeneration` takes the verbatim (optionally wrapped) line as copy for `source: "lines"` kinds and skips the LlmProvider; the TTS path is unchanged. The scheduler places them through `blockRuntime.startSegment`/`midSegments` using `placement` (`blocks`, `betweenTracks`/`atBlockStart`, `minTrackGap`); `isValidSegment` already keys on persona, block and bounds, not kind.
- **Shout-outs** come only from committed `source: "lines"` content or moderated listener request dedications (Req 15.4); none are invented.

Signatures kept: `buildCopyPrompt`, `renderPrompt`, `validateCopy`/`validateScript`, `composeRequestRead`. `buildSegmentPlan` and `runGeneration` gain optional `segmentTypes`/lines inputs defaulting to the base kinds.

### Personas and Voice_Rules

- A `PersonaConfig` (config) and `personas/<id>.lines.json` (prose) are merged into today's `Persona` type: the lines file holds `fallbackLines` and `requestRead`; the config holds `displayName`, `character` (→ `tone`), `promptStyle` (`styleRules`, `maxWords`) and `voice`. A thin merge builds exactly the object `parsePersona` already validates, so `parsePersona`, `checkPersonas` and `buildCopyPrompt` are unchanged — the DJ core never learns a station moved its prose.
- `checkPersonas(personas, blockConfig)` keeps its signature; its hard-coded late-night hand-off requirement generalises to "every block with `handOffIn` needs a `hand-off` fallback line".
- **Voice_Rules** are read from `content/dj/voice-rules.md` per station; the existing `stripFrontMatter` drops the front matter and `buildContentRules(text, banned)` is unchanged. The scripts (`dj-generate`, `music-generate`) and `src/test/dj-content.ts` read this file instead of `.kiro/steering/dj-voice.md`; the steering file stays agent guidance only (Req 7.2, 7.3).
- **Banned terms** per station come from `content/personas/banned-terms.json` (`parseBannedTerms` unchanged), so a station tunes its own patterns. Godwoken Air keeps the year and clock-time patterns; its history-note lines are authored without years so they never trip them.

### Request rules (`src/lib/requests`, `app/api/requests/_lib/context.ts`)

Reading `constants.ts`, `selector.ts`, `submit.ts`, `rate-limit.ts`, `advance.ts`, `moderation.ts`, `status.ts`, `air-log.ts` and `context.ts`:

- A **`RequestRules`** object collects the limits and cadence; **`DEFAULT_REQUEST_RULES`** holds today's values. The existing `DISPLAY_NAME_MAX … QUEUE_CAPACITY` constants remain as the defaults' source, so `RequestSlip.tsx` and the request tests keep importing them unchanged.
- Pure functions keep their current signatures and gain an optional trailing `rules` argument defaulting to `DEFAULT_REQUEST_RULES`: `moderate`, `withinRateLimit`/`recordSubmission`/`pruneCounters`, `submitRequest`, `assignmentFor`/`statusOf`/`isActive`, `selectRequests`, `airLogView`.
- `createRequestHandlers` reads the station's `RequestRules` from the loaded config and threads it into `selectorCtx`, submit and status; the per-app content loader replaces today's `loadCommittedContent`.
- **Per-block cadence**: the selector reads `requestCadence` per block (via the normalised `blockConfig`/rules) and caps request reads per block occurrence; the default is unbounded — today's behaviour.
- The station's `moderationFile` feeds `loadModerationRules` (unchanged). Moderation stays rule-based and makes no LlmProvider or TtsProvider call while serving a request (Req 8.4).

### UI skin, dial and copy (`src/lib/radio`, `src/components/radio`, `app/globals.css`)

Reading `constants.ts`, `dial.ts`, `theme.ts`, `palette.ts`, `haunted-messages.ts`, `guide.ts`, `now-playing-text.ts`, `program.ts`, the radio components and `browser-ports.ts`, and `app/globals.css`:

- **Palettes** reach CSS as `--radio-*` custom properties emitted per theme (`[data-theme="<name>"]`) from `skin.themes`; the `CSS_VARS` token map stays in core and a per-app `skin.css` carries the values. A test asserts the emitted vars equal `skin.themes`, replacing today's `palette.test.ts` globals check.
- **Theme selection** generalises from the literal late-night flag to the on-air block's `themeName` (today `"late-night"` vs `"evening"`). `themeFlag`/`themeName` take a config-aware mapping `blockId → themeName` with no core default; today's two-value form lives in the legacy fixture config, and the legacy theme tests pass it explicitly. The show label comes from `blocks[].showLabel` (today `lateNightLabel` → "After Dark with {persona}"). The debug preview jump (`nextLateNightStart`/`jumpOffset`, `jumpToLateNight`) generalises to "jump to the next occurrence of a themed block", defaulting to the late-night-equivalent block.
- A **`DialSpec { band, min, max, step, page, station, lockOnHalfWidth }`** in integer band units is passed to the dial functions (`clampTenths`/`quantizeMhz`/`stepDial`/`dragDial`/`isLockedOn`/`formatFrequency`/`dialValueText`/`tenthsToMhz`). Its band and positions (every field except `page`) have no core default: today's FM spec (the former `DIAL_*`, `STATION_FREQUENCY_TENTHS` and `LOCK_ON_HALF_WIDTH_TENTHS` constants: 87.5–108.0 MHz, station 96.6 MHz, lock-on ±0.2 MHz) lives in the legacy fixture config, and the legacy dial properties (rui-p06 to p08) pass it explicitly. Only the station-neutral `page` step may keep a core default. Display formatting switches on `band`: AM renders "1110 kc"/"kHz" style, FM "96.6 MHz"; `dialValueText` still names the station in the ARIA value when locked on.
- **Notices and guide copy** come from `skin.copy`; the failure codes and the guide reducer stay in core — only the words move. `haunted-messages.ts` is neutralised to `notices.ts` with re-exports (`HAUNTED_CODES`, `hauntedMessage`, `hauntedText`, `activeCondition`, `HAUNTED_MESSAGE_MAX`) so legacy tests keep importing the old names; `guide.ts` keeps `guideReducer`/`GUIDE_ORDER` while `GUIDE_TEXT` becomes `skin.copy.guide`.
- **Fonts** are CSS font stacks — system fonts by default, with optional OFL/Apache font files carrying a licence note (Req 9.5).
- **Effects** are CSS classes toggled on the cabinet (`tubeGlow`, `grain`, `scanlines`, `cursorBlink`) plus an audio **crackle** bed rendered by the browser ports through Web Audio — seeded low-level noise like the existing `createStaticPort`, toggled by `effects.crackle` — so no media file is added (Req 9.1).
- The **WCAG ≥ 4.5:1** text contrast rule (existing `contrastRatio`) is tested for every theme of every shipped config (Req 9.2). The existing radio properties rui-p01…p12 stay green by running on the frozen legacy fixture config.

### Music tiers (`src/lib/music`, `src/lib/procedural`, `src/lib/providers/music`, scripts)

The tier decides only what the scripts produce. Listeners always hear committed files plus Web Audio recipes built from committed data, so no tier adds a runtime dependency (Req 10.7).

**Selection.** `selectMusicTier(config, env): MusicTierPlan` (new, pure, `src/lib/music/tier.ts`) runs in `music-generate` right after config validation and logs its `reasons`.

| `music.tier` | `MUSIC_PROVIDER` | `generation` | Note |
| --- | --- | --- | --- |
| omitted or `"bundled"` | any | `none` | "bundled tier: nothing to render" (Req 10.2, 10.8) |
| `"generated"` | unset or `comfyui` | `comfyui` | Req 10.3 |
| `"generated"` | `mock` | `mock` | forces the mock for tests |
| `"generated"` | any other value | `comfyui` | one warning naming the value |
| any other value (input that skipped the validator) | any | `none` | one warning; treated as `bundled` |

`createMusicProvider(env, log, deps = {}, config?)` stays the only place that constructs a MusicProvider. The new optional `config` (the station's `MusicConfig`) runs `selectMusicTier` and builds the ComfyUI provider at `COMFYUI_HOST`, else `music.comfyui.url`, else `http://127.0.0.1:8188`; a non-loopback host falls back to the mock with one warning (Req 10.5). Without `config` it keeps today's env-only behaviour, so the baseline factory tests are untouched. The selection unit tests are listed under Testing Strategy (Req 18.3).

#### Tier 1: bundled tracks and the Procedural_Audio_Generator

Bundled tracks are ordinary playlist entries with licence rows (`CC0-1.0`, or `PDM-1.0` with a verification note). Beds and stingers come from the Procedural_Audio_Generator, which has two halves:

| Half | Lives in | Role |
| --- | --- | --- |
| Recipe builder | `src/lib/procedural/` (pure; added to the Radio_Model purity guard) | `buildRecipe({ preset, tune?, seed, durationMs? })` returns a `ProceduralRecipe`: note events, envelopes, filter settings and an exact `totalMs`. Loop presets fill exactly `durationMs`, bar-aligned; tunes and stingers play their notes once and end after the last release. The seed is `hashSeed(key)`, and `createRng` adds ±8 ms timing and ±10 % gain per note, so every listener hears the same render. |
| Renderer | `src/components/radio/browser-ports.ts` | `createProceduralPort(ctx, recipeFor)` plays a recipe through OscillatorNode → BiquadFilterNode → GainNode, scheduled on the AudioContext clock and offset-seeked like a file ([Web Audio API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API)). |

Voices (starting values, tuned by ear):

| Voice | Partials | Envelope and filter |
| --- | --- | --- |
| `organ` | sine at 1×, 2×, 4× (gain 1, 0.5, 0.25) | 20 ms attack, full sustain, 120 ms release; lowpass 3 kHz |
| `parlor-piano` | triangle 1× plus sine 2× (0.3) | 5 ms attack, 1.2 s decay to 0.2; lowpass 2.5 kHz |
| `chime` | sine at 1×, 2.76×, 5.4× | 2 ms attack, 2.5 s exponential decay |
| `lofi-keys` | two triangles detuned ±6 cents | 15 ms attack, sustain 0.6; lowpass 1.2 kHz |
| `soft-synth` | sine 1× plus triangle 2× (0.2) | 10 ms attack, 300 ms decay; lowpass 2 kHz |

Presets the two stations ship (config `music.procedural`; tune note data in content):

| Station | Key | Kind | Voice | Source |
| --- | --- | --- | --- | --- |
| Godwoken Air | `procedural:old-hundredth-organ` | bed | organ | OLD HUNDREDTH, Genevan Psalter, 1551 ([Hymnary](https://hymnary.org/tune/old_hundredth_bourgeois)) |
| Godwoken Air | `procedural:lasst-uns-erfreuen-piano` | bed | parlor-piano | LASST UNS ERFREUEN, Cologne, 1623 ([Hymnary](https://hymnary.org/tune/lasst_uns_erfreuen)) |
| Godwoken Air | `procedural:st-anne-organ` | bed | organ | ST. ANNE, *A Supplement to the New Version*, 6th ed., 1708 ([Hymnary](https://hymnary.org/tune/st_anne_croft)) |
| Godwoken Air | `procedural:chime-stinger` | ident | chime | station-made, about 3 s |
| Kiro Community Radio | `procedural:lofi-loop-a`, `procedural:lofi-loop-b` | bed | lofi-keys | station-made chord loops, fixed length |
| Kiro Community Radio | `procedural:build-passed` | ident | soft-synth | station-made rising two-note stinger |

Each hymn tune is a `TuneFile` under `apps/godwoken-air/content/music/procedural/` with its first-publication year and reference URL. The melody is transcribed from a public-domain printing; the harmony is the station's own and is never copied from a modern arrangement (Req 14.5).

**In schedules.**

- A procedural bed or stinger is a `blocks[].beds` entry with `file: "procedural:<presetId>"` and `durationMs` equal to the recipe's `totalMs`. `createStation` rebuilds the recipe and reports a mismatch with the exact value, for example `blocks[3].beds[1].durationMs: 41000 does not match procedural:st-anne-organ (41250 ms)`.
- Every key has a licence row (`kind: "bed"` or `"ident"`, `CC0-1.0`, the CC0 deed as `sourceUrl`, `generator: "procedural:web-audio"`, notes naming the tune's public-domain source; example under Data Models). The closed world still holds: an unlisted key is unplayable like an unlisted file.
- The new kind `bed` is accepted by `LicenseKind`, `ALLOWED_LICENSES` (TS and `guards.mjs`), the bed filter in `build-schedule.ts` and `kindsFor("bed")` in `resolve-playback.ts`. Existing `sfx` beds are unchanged.
- No media file is written, and the loader's "manifest media exists" check skips `procedural:` keys (Req 10.6).

**Playback.**

- `createRoutingAudioPort(files, procedural)` implements the existing `AudioPort`: `procedural:` sources go to the procedural port, all others to the HTMLAudioElement port. `station-session.ts` only passes `procedural:` keys through its asset-URL mapping unchanged and never fetches them.
- One AudioContext, resumed in the tune-in gesture, serves the static, crackle and procedural ports.
- Seek: events that ended before the offset are skipped, an event sounding at the offset starts at once with a 30 ms fade-in, and later events start at `t0 + (startMs − offsetMs) / 1000`. A 2 s look-ahead window, refilled every 500 ms, keeps the node count low on long beds. `positionMs()` and `isAudible()` read the AudioContext clock, so the session's drift and dead-air checks treat a recipe like a file.
- Availability: `resolvePlayback` needs no file for a `procedural:` key, and the key stays available unless the session marks it otherwise. When the browser has no Web Audio, or the render throws, the procedural port reports the key through `onError`, the session calls `markUnavailable(key)`, and the resolver's existing chain applies: in-block music, idents, beds, then silence no longer than the Dead_Air_Bound.

#### Tier 2: generated (ComfyUI MiniMax-Music3)

The ComfyUI provider (graph, model files, `ready()`, timeouts) is unchanged, except that its `client_id` and output prefix `"godwoken-air"` become a neutral `"station-core"` for the Core_Neutrality_Guard. Neither is part of the render-cache key.

| Setting | Station_Config | Env override (wins) | Default |
| --- | --- | --- | --- |
| URL, loopback only | `music.comfyui.url` | `COMFYUI_HOST` | `http://127.0.0.1:8188` |
| Install path | `music.comfyui.installPath` (empty in committed configs) | `COMFYUI_INSTALL_PATH` | none |

A pure `planComfyLifecycle({ generation, reachable, installPath }): ComfyLifecycle` chooses the action, and a `ComfyProcessPort` (`packages/station-core/scripts/comfy-process.ts`, scripts only, never in the pure core) carries it out:

| `generation` | Reachable | Install path | Action | Req |
| --- | --- | --- | --- | --- |
| `comfyui` | yes | any | `use-running`: render through it, start nothing, never stop it | 10.11 |
| `comfyui` | no | set | `start-and-stop`: start, wait until ready, render, stop it | 10.4 |
| `comfyui` | no | unset | `mock-with-hint`: print how to start ComfyUI, continue on the mock with one warning | 10.9, 10.10 |
| `none` or `mock` | not probed | any | `none`: no probe, no process | 10.9 |

| Install (from `detect(path)`) | Start | Stop |
| --- | --- | --- |
| comfy-cli workspace (a `comfy` executable in its venv) | `comfy --workspace <path> launch --background -- --listen 127.0.0.1 --port <port>` | `comfy --workspace <path> stop` |
| portable or git install (`main.py`) | spawn the install's Python (`python_embeded/python.exe`, else `.venv` or `venv`, else `python` on PATH) with `main.py --listen 127.0.0.1 --port <port>`, output to `.cache/music/comfyui.log` | kill that child |

- `<port>` comes from the URL. Readiness: `GET <url>/system_stats` every 2 s for up to 180 s, then the existing `ready()` checks the nodes and model files.
- Stop runs once, from `finally`, on error and on SIGINT/SIGTERM (Ctrl+C), and only with the handle that `start` returned.
- Start failure or readiness timeout: stop what was started, print the log path, exit 1 with nothing written. Reachable but `ready()` fails (nodes or model files missing): stop before rendering as today and point at `npm run music:setup`.
- The render cache stays per app under `.cache/music/`; the unanchored `.cache/` ignore rule covers `apps/<app>/.cache/`.
- A `--station` folder without `station.config.ts` (the baseline script tests' temp copies) keeps today's env-only behaviour.

#### Tier 3: `npm run music:setup`

The root script runs `packages/station-core/scripts/music-setup.ts`. A pure `buildSetupPlan(probe, options): SetupPlan` lists the ordered steps, and a `StepRunner` port runs them in a real run. Paths resolve from the repo root; the default install folder is `.tools/comfyui/ComfyUI`.

| # | Step id | Command (every comfy call starts `comfy --skip-prompt --workspace <dir>`) | Marked skipped when |
| --- | --- | --- | --- |
| 1 | `python` | none: reports Python ≥ 3.10; a missing or older Python sets `plan.stop` | never |
| 2 | `venv` | `<python> -m venv .tools/comfyui/.venv` | `.venv/pyvenv.cfg` exists |
| 3 | `comfy-cli` | `<venv python> -m pip install comfy-cli==<COMFY_CLI_VERSION>` | the venv has a `comfy` executable |
| 4 | `comfyui` | `comfy … install --<gpu> --skip-manager` | `main.py` exists in `<dir>` or `<dir>/ComfyUI` |
| 5 | `node:<id>` | `comfy … node registry-install <id>`, one per `CUSTOM_NODES` entry | the list is empty today: one skipped step, "none needed: ComfyUI ships the MiniMax-Music3 nodes" |
| 6–8 | `model:<file>` | `comfy … model download --url <url> --relative-path models/<folder>` | the file exists with the expected size |
| 9 | `env` | none: prints the `.env.local` lines (`COMFYUI_INSTALL_PATH=<dir>`, `MUSIC_PROVIDER=comfyui`) and how to set `music.tier: "generated"` in `apps/<app>/station.config.ts` | never |

`--skip-manager` leaves out ComfyUI-Manager: the node list is empty, and `registry-install` works without it. `<dir>/ComfyUI` is accepted because the comfy-cli README describes `--workspace=<path> install` as installing into `<path>/ComfyUI`.

Model files, from the Hugging Face listing of [Comfy-Org/MiniMax-Music-3](https://huggingface.co/Comfy-Org/MiniMax-Music-3). The names come from `MINIMAX_FILES`, so the plan and the provider cannot disagree; URLs follow `https://huggingface.co/Comfy-Org/MiniMax-Music-3/resolve/main/<folder>/<file>`.

| File | Folder | Size |
| --- | --- | --- |
| `minimax_music3_dit_fp16.safetensors` | `diffusion_models` | 4.9 GB |
| `minimax_music3_text_encoder_pruned_int8_convrot.safetensors` | `text_encoders` | 9.2 GB |
| `minimax_music3_dav.safetensors` | `vae` | 0.2 GB |

**Local only (Req 11.2).** Every comfy command runs with `COMFY_WHERE=local`, `DO_NOT_TRACK=1`, `COMFY_NO_TELEMETRY=1`, `COMFY_LOCAL_URL=http://127.0.0.1:<port>` and `VIRTUAL_ENV`/`PATH` set to the venv, plus `--where local` on the commands that accept it. The [comfy-cli README](https://github.com/Comfy-Org/comfy-cli) documents the two telemetry variables, `COMFY_LOCAL_URL` and the per-command `--where local` override; it does not document `COMFY_WHERE`, so that variable is only a second line of defence. The plan contains no cloud verb (`cloud login`, `run --where cloud`, `generate`, `model upload`), and a unit test asserts that. `COMFY_CLI_VERSION` pins the comfy-cli release whose flags were checked.

**Flags.** Each is read from argv and from `npm_config_<name>`, because PowerShell drops `--` and npm then keeps the flag as its own config.

| Flag | npm variable | Effect |
| --- | --- | --- |
| `--dry-run` | `npm_config_dry_run` | print the plan; start no process, download nothing, write no file (Req 11.3) |
| `--accept-model-licence` | `npm_config_accept_model_licence` | required before steps 6–8 (Req 11.4) |
| `--gpu=<flag>` | `npm_config_gpu` | `nvidia`, `amd`, `m-series` or `cpu`; overrides the probe |
| `--dir=<path>` | `npm_config_dir` | install folder; must be under `.tools/` or outside the repository, else `plan.stop` (it would not be gitignored) |

- **Probes.** A dry run uses the passive probe (file existence and `node:os` only), so neither `python --version` nor `nvidia-smi` runs. It prints "version checked in the real run" and picks the GPU flag from `nvidia-smi` on PATH (`--nvidia`), Apple silicon (`--m-series`), else `--cpu`. A real run adds the Python version and `probeHardware()` from `ollama-probe.ts`.
- **Licence gate.** Without `--accept-model-licence`, a real run stops before step 6, prints the licence URL `https://huggingface.co/MiniMaxAI/MiniMax-Music3/blob/main/LICENSE` and OPEN ITEM 1, and exits 1. The Comfy-Org repackage is tagged `apache-2.0` on Hugging Face, but it redistributes MiniMax's weights; the original repository's `LICENSE` governs, and the open item stays open until the owner records the check.
- **Existing installs** get a `skipReason` and print as skipped. The exit code is 0 when every step is done or skipped, 1 when the plan stops or a step fails.
- **Text generation** is not touched: no Ollama step (Req 10.13), and `npm run ollama:setup` is unchanged (Req 10.12).
- **Tests** inject a fake probe and a fake runner and assert the runner is never called in a dry run (Req 18.3, 18.4).

### Licensing and guards (`src/lib/licenses`, `src/lib/music`, `scripts/hooks`)

An allowed row passes when:

| Row | Rule |
| --- | --- |
| `music`, `CC0-1.0` | `sourceUrl` set; when `generator` names a model in `LICENCE_POLICY.models`, only after that model's CC0 check is recorded |
| `music`, `PDM-1.0` | `sourceUrl` set and a non-empty `verification` note: the composition was first published before the US public-domain cut-off (in 2026: 1930 or earlier), and the recording or arrangement is CC0 or made by the station |
| `music`, a model licence id (today `LicenseRef-MiniMax-Music3-Community`) | `generator` set and mapped to that id in `LICENCE_POLICY.models` |
| `dj`, `ident`, `sfx`, `bed` | `CC0-1.0` with `sourceUrl`, or `generated` with `generator` (today's rule, plus kind `bed`) |
| `procedural:<id>` key | kind `bed` or `ident`, `CC0-1.0`, `generator: "procedural:web-audio"`; needs no media file |

One policy object drives both the runtime index and the guard:

```typescript
// src/lib/licenses/policy.ts; mirrored in scripts/hooks/guards.mjs, and a test asserts the two are equal.
export interface LicencePolicy {
  byKind: Record<LicenseKind, readonly string[]>;
  /** Keyed by `generator`, e.g. "comfyui:minimax-music3". */
  models: Record<string, {
    licence: string;    // "LicenseRef-MiniMax-Music3-Community"
    display: string;    // "MiniMax-Music3"; feeds MODEL_DISPLAY and the credit line
    licenceUrl: string; // "https://huggingface.co/MiniMaxAI/MiniMax-Music3/blob/main/LICENSE"
    cc0Verified: false | { on: string; by: string; note: string }; // OPEN ITEM 1: false today
  }>;
}
export const LICENCE_POLICY: LicencePolicy;        // the rules above
export const LEGACY_LICENCE_POLICY: LicencePolicy; // today's rules (music CC0 only); default for legacy callers
```

- `indexManifest(manifest, policy = LEGACY_LICENCE_POLICY)`: `createStation` and the scripts pass `LICENCE_POLICY`, so PDM, model-licence and `bed` rows play and the closed world is unchanged.
- Recording the check means setting `cc0Verified` in both tables and updating the licensing steering. Until then a CC0 row for a MiniMax-Music3 file fails `npm run guards` (Req 12.1, 12.3).
- **Generated rows.** `licenseRowFor` writes the model's `licence`, its `licenceUrl` as `sourceUrl`, the `generator`, and notes saying the track is machine-generated with MiniMax-Music3 and not dedicated CC0. Project code such as `mock:chords` is not a model in the table and keeps CC0 with the deed URL. `renderTracks` and `mergeGeneratedMusic` thread the policy; the music script always passes `LICENCE_POLICY`.
- **Credit line.** `generatedMusicCredit(manifest, creditText)` renders `music.creditText`. `{model}` expands to " with " plus the display names (joined by " and ") when the generated rows name a known model, and to nothing otherwise, so a template reads "…machine-generated by the station{model}." A test on both shipped configs asserts the text makes no CC0 or public-domain claim while OPEN ITEM 1 is open (Req 12.4).
- The licensing steering states the public-domain rule (Req 12.2).

Baseline tests these changes touch:

| Test | Asserts today | Resolution |
| --- | --- | --- |
| `lib/music/catalog.gm-p03-consistency.property.test.ts` | produced `comfyui:minimax-music3` rows are `CC0-1.0`, and the two-argument `checkLicenses` accepts them | runs unchanged: the optional `licencePolicy` input and the optional third `checkLicenses` argument default to `LEGACY_LICENCE_POLICY`. Only its `HOUSE_BAND` import re-points to the legacy fixture (Req 17.5). New tests cover `LICENCE_POLICY`. |
| `lib/music/brief.test.ts` (credit) | today's sentence, which names the station and says CC0 | re-pointed (Req 17.5): it passes the legacy `creditText` from the frozen fixture, and the output is identical |
| `scripts/music-generate.test.ts` | mock rows are `CC0-1.0` and the guard passes | unchanged |

**Guards after the migration.** `run-guards.mjs <name>` keeps its modes and adds two. Path predicates accept today's prefixes (`src/…`, `app/…`) and the workspace prefixes (`packages/station-core/src/…`, `apps/<app>/…`), so `guards.test.ts` keeps passing and every Migration step is covered.

| Guard | Scope |
| --- | --- |
| `license` | each `apps/<app>/public/audio/**` against that app's `content/licenses.json` with `LICENCE_POLICY`, plus the root pair while either root path exists. Problems name the app, e.g. `apps/godwoken-air/public/audio/music/x.wav: no row in apps/godwoken-air/content/licenses.json`. |
| `gitignore` | `.kiro` is never ignored (unchanged); `.tools/` is ignored (new, Req 11.5) |
| `dj`, `requests`, `radio` | today's purity, provider-construction and env checks on the moved core paths; `src/lib/procedural` joins the Radio_Model purity list; the UI and request-API import checks reach `apps/*` (see Static deployment) |
| `neutrality` (new) | Core_Neutrality_Guard, below |
| `apps` (new) | app isolation (see Static deployment) |

**Core_Neutrality_Guard.**

- **List source: a generated JSON per app (chosen).** `npm run station:literals` (tsx) applies the pure `stationLiterals(config)` (`src/lib/config/literals.ts`) to each `apps/<app>/station.config.ts` and writes `apps/<app>/station.literals.json` as `{ "strings": [name, call sign, persona ids, display names], "numbers": [dial.station] }`. A test in each app project recomputes it and fails with "run npm run station:literals" on drift; the guard fails when an app has a config but no literals file. *Reason:* the hooks run the guard with plain `node`, and the `.ts` configs import the core's extensionless TypeScript modules, which plain Node cannot resolve.
- **Scope:** non-test `.ts`, `.tsx`, `.mts`, `.js`, `.mjs` and `.css` files under `packages/station-core/src` and `packages/station-core/scripts`. Test files, `testing/` folders and `src/test/**` (which holds the legacy fixture) are skipped. Comments count, because Req 2.1 covers all non-test source.
- **Match:** strings case-insensitively, with spaces, hyphens and underscores interchangeable or absent (`Godwoken Air` also catches `godwoken-air` and `GODWOKEN_AIR`), on word boundaries; literals under 6 characters match with exact case. Numbers match as whole numeric tokens. Each hit prints `file:line`, the literal and the app (Req 2.2).
- **Consequence for defaults.** A core default equal to a shipped station's name, call sign, persona id or name, or frequency fails the guard. Such defaults from the Defaults table (`identity.name`, `music.houseBand`, the legacy credit sentence) therefore live only in the frozen legacy fixture config, which the content-bound baseline tests pass in (Req 17.5). Non-test core source keeps only neutral defaults.
- **Today's hits** that the migration removes: the `TuningDial.tsx` labels; the `godwoken-air:` storage-key prefix in `request-slip-controller.ts` (derived from a slug of `identity.name`, so stored keys keep their value); `HOUSE_BAND`, the credit sentence and the licence-row notes in `lib/music`; the ComfyUI `client_id` and prefix; the station name and seed constants in `lib/{dj,radio,scheduler}/constants.ts`.

**Hook and ignore file.** The `license-guard.json` matchers already match `apps/<app>/public/audio/…` and `apps/<app>/content/licenses.json`, and its command stays `node scripts/hooks/run-guards.mjs license`; only the "music must be CC0-1.0" wording in its descriptions changes. `.gitignore` adds `.tools/`.

### Static deployment per app

- **Build.** `npm run build -w apps/<app>` runs `next build` in that folder. It reads the app's `station.config.ts`, `src/`, `app/`, `content/` and `public/`, plus `@station/core`, and nothing from another app (Req 13.5). `createStation` is pure and every asset is committed (Req 13.2), so the build needs no Ollama, ComfyUI, GPU, key or network (Req 13.1).
- **Host.** Each app deploys as its own project on a free tier that needs no card, with `apps/<app>` as the root directory. The host and its settings are picked at deploy time; no host-specific code or config is added before then.
- **Runtime** (Req 13.3): pre-built pages, static media under `public/audio/**`, `/api/time` (server UTC ms) and `/api/requests/*` (rule-based moderation, Req 8.4). None of them calls a provider.
- **Static-only host** (OPEN ITEM 2). `/api/time` is missing, so `createFetchServerTime` falls back to the response's `Date` header (already implemented and tested), and the request slip shows its existing network notice when the request API does not answer (Req 13.4).
- **Proof.** `checkUiProviderImports` grows from `app/` and `src/components/` to `apps/*/app/**`, `apps/*/src/**` and the core's `src/components/**`. Besides `…/lib/providers/…` (factories, `ollama-select`, `music/comfyui`), it forbids imports of the core's `scripts/` (`ollama-probe`, `music-generate`, `music-setup`, `comfy-process`) and of `node:child_process`. `checkRequestApiImports` covers `apps/*/app/api/requests/**`. The new `checkAppIsolation` fails when a file under `apps/<a>/` imports a relative path that leaves `apps/<a>/`; `@station/core/*` and npm packages are allowed.

## Data Models

New or changed shapes only; everything else keeps its definition from the broadcast-engine, ai-dj-tts, listener-requests and generated-music specs.

### StationContent

```typescript
/** What apps/<app>/src/station.ts imports and hands to createStation. Raw JSON; the loader parses it with the existing parsers. */
export interface StationContent {
  personaLines: Record<string, unknown>; // personaId → personas/<id>.lines.json (fallbackLines, requestRead)
  bannedTerms: unknown;                  // personas/banned-terms.json
  voices: unknown;                       // personas/voices.json (licence review per voice)
  moderation: unknown;                   // requests/moderation.json
  voiceRules?: string;                   // dj/voice-rules.md; scripts only (prompts), the app omits it
  playlist: unknown;                     // schedule/playlist.json
  blockConfig?: unknown;                 // legacy schedule/block-config.json (windows + beds), legacy fixture only;
                                         // grid stations list their beds in config.blocks[].beds
  licenses: unknown;                     // licenses.json
  segments: unknown;                     // dj-segments/manifest.json
  musicCatalog?: unknown;                // music/tracks.json; absent = empty catalog
  lines: Record<string, unknown>;        // linesFile path → StationLinesFile (tips, shout-outs, history notes)
  tunes?: Record<string, unknown>;       // tuneFile path → TuneFile (Tier 1 note data)
}
```

Record keys are the content-relative paths the config names (`linesFile`, `tuneFile`); a missing key is a loader Field_Path error.

### Licence rows

```typescript
export type LicenseKind = "music" | "dj" | "ident" | "sfx" | "bed"; // bed: new, for procedural beds

export interface LicenseRow {
  // unchanged: file, kind, title, artist, sourceUrl, dateAdded, allowed, generator?, placeholder?, notes?
  license: "CC0-1.0" | "PDM-1.0" | "generated" | "LicenseRef-MiniMax-Music3-Community" | string;
  /** Required with PDM-1.0: what was checked, by whom and when. */
  verification?: string;
}
```

```jsonc
// Bundled public-domain music
{ "file": "public/audio/music/old-hundredth-piano.mp3", "kind": "music", "title": "Old Hundredth (parlor piano)",
  "artist": "Godwoken Air House Band", "license": "PDM-1.0", "sourceUrl": "https://hymnary.org/tune/old_hundredth_bourgeois",
  "dateAdded": "2026-12-01", "allowed": true,
  "verification": "Checked 2026-12-01 by the owner: melody first published 1551 (Genevan Psalter); recording made by the station, dedicated CC0." }
// Procedural bed (no media file)
{ "file": "procedural:old-hundredth-organ", "kind": "bed", "title": "Old Hundredth (organ)", "artist": "Godwoken Air House Band",
  "license": "CC0-1.0", "sourceUrl": "https://creativecommons.org/publicdomain/zero/1.0/", "dateAdded": "2026-12-01",
  "allowed": true, "generator": "procedural:web-audio",
  "notes": "Rendered in the browser from note data. Melody OLD HUNDREDTH, Genevan Psalter 1551, public domain (https://hymnary.org/tune/old_hundredth_bourgeois); voicing and harmony by the station, dedicated CC0." }
// Generated track while OPEN ITEM 1 is open
{ "file": "public/audio/music/gen-evening-01.mp3", "kind": "music", "title": "Lamplight Waltz", "artist": "Godwoken Air House Band",
  "license": "LicenseRef-MiniMax-Music3-Community", "sourceUrl": "https://huggingface.co/MiniMaxAI/MiniMax-Music3/blob/main/LICENSE",
  "dateAdded": "2026-12-01", "allowed": true, "generator": "comfyui:minimax-music3",
  "notes": "Instrumental generated by this project with MiniMax-Music3. Machine-generated; MiniMax-Music3 Community License, not dedicated CC0." }
```

### Station lines file

```typescript
/** The file a segmentTypes[].linesFile names; used for tips, shout-outs and history notes. */
export interface StationLinesFile {
  lines: {
    id: string;          // unique in the file; carried into the Segment_Plan
    text: string;        // read verbatim, optionally inside a persona "{line}" template
    verifiedBy?: string; // owner who checked the line
    verifiedOn?: string; // YYYY-MM-DD
    sourceUrl?: string;  // where the fact was checked
  }[];
}
```

A line airs only when it has both `verifiedBy` and `verifiedOn`, so drafts can sit in the file without reaching the air (Req 14.6, 15.3).

### Procedural audio

```typescript
/** One entry of config music.procedural.beds or .stingers; replaces the placeholder-style sketch under Station_Config. */
export type ProceduralPreset =
  | { id: string; style: "tune"; tuneFile: string; voice: ProceduralVoice; bpm: number; level: number }
  | { id: string; style: "loop"; chords: number[][]; beatsPerChord: number; bpm: number; durationMs: number; voice: ProceduralVoice; level: number }
  | { id: string; style: "stinger"; notes: number[]; noteMs: number; voice: ProceduralVoice; level: number };
export type ProceduralVoice = "organ" | "parlor-piano" | "chime" | "lofi-keys" | "soft-synth";

/** content/music/procedural/<tune>.json: a public-domain melody as note data. */
export interface TuneFile {
  id: string;                                     // "old-hundredth"
  title: string;                                  // "Old Hundredth"
  firstPublished: number;                         // 1551
  source: string;                                 // "Genevan Psalter, Geneva; melody attributed to Louis Bourgeois"
  referenceUrl: string;                           // "https://hymnary.org/tune/old_hundredth_bourgeois"
  melody: [midi: number | null, beats: number][]; // null = rest; from a public-domain printing
  harmony?: { atBeat: number; midi: number[] }[]; // the station's own chords
}

export interface ProceduralRecipe {
  key: string;               // "procedural:<presetId>"
  totalMs: number;           // exact; equals the bed's durationMs in the Block_Grid
  master: { gain: number; lowpassHz?: number };
  events: ProceduralEvent[]; // sorted by startMs
}

export interface ProceduralEvent {
  startMs: number;
  durationMs: number;        // until the release starts
  midi?: number;             // exactly one of midi and frequencyHz
  frequencyHz?: number;
  waveform: "sine" | "triangle" | "square" | "sawtooth";
  gain: { peak: number; attackMs: number; decayMs: number; sustain: number; releaseMs: number }; // ADSR
  filter?: { type: "lowpass" | "bandpass" | "highpass"; frequencyHz: number; q: number };
  detuneCents?: number;
}
```

Every event satisfies `startMs ≥ 0` and `startMs + durationMs + gain.releaseMs ≤ totalMs`.

### MusicTierPlan

```typescript
export interface MusicTierPlan {
  tier: "bundled" | "generated";
  runtime: "bundled+procedural";           // what listeners hear, in every tier (Req 10.7)
  generation: "none" | "comfyui" | "mock"; // what music:generate renders
  reasons: string[];                       // one plain line per decision; warnings start with "Warning:"
}
```

### SetupPlan and SetupStep

```typescript
export type GpuFlag = "nvidia" | "amd" | "m-series" | "cpu";

/** Passive in a dry run (file system and node:os only); a real run adds the Python version and probeHardware(). */
export interface SetupProbe {
  repoRoot: string;
  platform: string;
  python?: { exe: string; version?: string }; // version is read only in a real run
  nvidia: boolean;                            // dry run: nvidia-smi on PATH; real run: probeHardware() lists a GPU
  appleSilicon: boolean;
  existing: { venv: boolean; comfyCli: boolean; comfyUi: boolean; models: Record<string, boolean> };
}

export interface SetupOptions { dryRun: boolean; acceptModelLicence: boolean; gpu?: GpuFlag; dir?: string }

export interface SetupStep {
  id: string;            // "python", "venv", "comfy-cli", "comfyui", "node:<id>", "model:<file>" or "env"
  title: string;
  command?: { exe: string; args: string[]; env: Record<string, string> };
  download?: { url: string; dest: string; sizeHint: string };
  skipReason?: string;   // set when the probe found the result already there
  needsLicence?: true;   // model steps (Req 11.4)
}

export interface SetupPlan {
  dir: string;                                     // absolute install folder
  gpu: { flag: GpuFlag; reason: string };
  steps: SetupStep[];                              // in run order
  stop?: { beforeStepId: string; reason: string }; // licence not accepted, Python missing or old, dir not ignored
  envLines: string[];                              // printed, never written
}

/** Real runs only; tests pass a fake and assert it is never called in a dry run. */
export type StepRunner = (step: SetupStep) => Promise<{ exitCode: number }>;
```

### ComfyProcessPort

```typescript
export type ComfyLifecycle = "use-running" | "start-and-stop" | "mock-with-hint" | "none";

export type ComfyInstall =
  | { kind: "comfy-cli"; workspace: string; comfy: string } // comfy executable in the venv
  | { kind: "main-py"; root: string; python: string };      // portable or git install

export type StartedComfy = { kind: "comfy-cli"; workspace: string } | { kind: "child"; pid: number };

/** Scripts only (packages/station-core/scripts/comfy-process.ts); never imported by the pure core or an app. */
export interface ComfyProcessPort {
  probe(url: string, timeoutMs: number): Promise<boolean>; // GET <url>/system_stats answers
  detect(installPath: string): Promise<ComfyInstall | undefined>;
  start(install: ComfyInstall, port: number, logFile: string): Promise<StartedComfy>;
  stop(started: StartedComfy): Promise<void>;              // only ever called with a handle start returned
}
```

### Baseline files

```typescript
/** scripts/test-baseline/baseline.json, captured once before the first Migration step (Req 17.3). */
export interface BaselineFile {
  capturedOn: string;                          // YYYY-MM-DD
  tests: { file: string; fullName: string }[]; // 458 entries; file = repo-relative path at capture time,
                                               // fullName = the Vitest JSON reporter's describe + test title
}

/** scripts/test-baseline/moves.json, appended by every step that moves tests (Req 17.4). */
export type MovesFile = { from: string; to: string }[]; // a path ending in "/" maps a folder prefix
```

`verify.mjs` maps each baseline `file` through the moves in order, then requires a passed result with the same `fullName` in that file; a missing, skipped or failing entry fails `npm run test:baseline`.

## The two stations

Both stations are data on the same `@station/core`: a `station.config.ts`, a `content/` folder and `public/audio/`. They differ on purpose in palette, personas and voice, grid and music style (Req 16.1), and a test fails if they ever match (Migration step 12). The excerpts show the end state after Migration step 15. Every bed `durationMs` equals its recipe's `totalMs`; `createStation` reports a mismatch with the exact value.

### Godwoken Air

`apps/godwoken-air` is a 1930s American AM station about the era when Halloween meant All Hallows' Eve, the evening before All Saints' Day on the first of November, as believing Christians in the United States kept them (Req 14).

- **Tone.** Warm, reverent and historically flavoured, with a period announcer voice. Nothing spooky: the late block is a quiet candlelit vigil before All Saints' Day, the ghost guide Wisp gives way to Percy, the station page, and today's late-night fog drift is dropped.
- **Voice rules** (`content/dj/voice-rules.md`). Period courtesy; hymns named by their tune names; no horror, gore, haunting or fright; customs only from verified history notes; no claim that today is All Hallows' Eve or All Saints' Day, because DJ copy makes no date claims.
- **History notes** are owner-written lines in `dj/lines/history-notes.json` that air only with `verifiedBy` and `verifiedOn` (Req 14.6). The station keeps today's banned-term patterns, so the lines carry no year numbers, clock times, weekday names or month-and-number dates; they say "the first of November" and "in those years". Draft, not yet verified: "Hallow is an old English word for a saint, so All Hallows' Eve simply means the evening before All Saints' Day."
- **Requests** are letters to the station, read at a slower cadence. Hostess template: "A letter has come to the station from {name}, who writes: {dedication}. With thanks, here is {title} by {artist}."
- **Call sign `W9XGA`**, fictional, in the style of 1930s experimental calls (W, radio district 9, X). OPEN ITEM 3: check it against FCC records (broadcast, experimental and amateur calls) and lists of 1930s experimental stations before launch. A quick web search found no use of it.
- **Dial.** The 1930s US AM band, 550–1500 kc on 10 kc channels, with the station at 1110 kc; `labels.dialUnit` shows "kc", the period name for kHz.
- **Effects.** Tube glow and grain on the cabinet (both static under `prefers-reduced-motion`) and the low Web Audio crackle bed.
- **Music** (Tier 1, `bundled`). Procedural organ and parlor-piano renderings of OLD HUNDREDTH, LASST UNS ERFREUEN and ST. ANNE, plus a chime stinger on G5, D5, G4, deliberately not the G-E-C chime that NBC registered as a sound mark. Track slots hold placeholder tones until CC0 or station-made recordings of public-domain hymn tunes (`PDM-1.0` rows with a verification note) and period-style instrumentals (swing-era, parlor piano, church organ, string trio) are sourced. Records from the period itself are not used: US sound recordings of the 1930s stay protected until 100 years after publication.
- **Preview jump.** The debug clock lands just before The Vigil's hand-off, the one block whose theme differs from the default.

```typescript
// apps/godwoken-air/station.config.ts (excerpt)
import { defineStation } from "@station/core/config";

const hymn = (id: string, tune: string, voice: "organ" | "parlor-piano", bpm: number) =>
  ({ id, style: "tune" as const, tuneFile: `music/procedural/${tune}.json`, voice, bpm, level: 0.45 });
const base = ["intro", "back-announce", "station-ident"];

export default defineStation({
  identity: { name: "Godwoken Air", callSign: "W9XGA", tagline: "Hymns and parlor music for All Hallows' Eve",
              era: "1930s American AM", theme: "walnut" },
  dial: { band: "AM", min: 550, max: 1500, step: 10, page: 100, station: 1110, lockOnHalfWidth: 20 }, // kHz
  seed: "godwoken-air",
  blocks: [
    { id: "all-hallows-eve", name: "All Hallows' Eve", personaId: "hostess", start: "01:00", themeName: "walnut",
      showLabel: "All Hallows' Eve with {persona}", handOffIn: true,
      beds: [{ file: "procedural:chime-stinger", durationMs: 3400 }, { file: "procedural:st-anne-organ", durationMs: 41250 }],
      playlistRules: { allowDjSlots: true, minTrackGapForDj: 2 },
      segmentKinds: ["hand-off", ...base, "request-read", "history-note"], requestCadence: 3 },
    // morning-hymnal, afternoon-parlor, hearthside-evening and the-vigil: see the grid table below
  ],
  personas: [
    { id: "staff-announcer", displayName: "Clement Hale",
      character: "A courteous 1930s staff announcer: measured, warm and plain-spoken; reverent about the hymns, never preachy.",
      promptStyle: { maxWords: 70, styleRules: ["Speak to one listener at home, as a 1930s announcer would.",
        "Name the program and the tune plainly.", "No slang or technology from after the 1930s.", "Lead gently into the music."] },
      voice: { speechSynthesis: { rate: 0.9, pitch: 0.85 } }, // Piper voice: added after the voice licence review
      linesFile: "personas/staff-announcer.lines.json" },
    // hostess "Ruth Ellery" (maxWords 70, rate 0.92, pitch 0.95); vigil-keeper "Amos Whitlock" (maxWords 50, rate 0.85, pitch 0.8)
  ],
  segmentTypes: [
    { kind: "intro", source: "llm", placement: { betweenTracks: true, minTrackGap: 2 } },
    { kind: "back-announce", source: "llm", placement: { betweenTracks: true, minTrackGap: 2 } },
    { kind: "station-ident", source: "llm", placement: { betweenTracks: true, minTrackGap: 3 } },
    { kind: "hand-off", source: "llm", placement: { blocks: ["all-hallows-eve", "the-vigil"], atBlockStart: true } },
    { kind: "request-read", source: "llm", placement: { betweenTracks: true, minTrackGap: 3 } },
    { kind: "history-note", source: "lines", linesFile: "dj/lines/history-notes.json",
      placement: { blocks: ["hearthside-evening", "all-hallows-eve"], betweenTracks: true, minTrackGap: 4 } },
  ],
  music: {
    tier: "bundled",
    houseBand: "Godwoken Air House Band",
    creditText: "Some music on Godwoken Air is machine-generated by the station{model}.",
    briefs: { // style per block; renders only if the owner switches to tier "generated"
      "morning-hymnal": { style: "public-domain hymn tunes on church organ and harmonium, slow and reverent", bpm: [56, 76],
                          instruments: ["pipe organ", "harmonium", "chimes"], moods: ["reverent", "hopeful"], count: 4 },
      // afternoon-parlor "1930s parlor piano and string-trio pieces" [72, 104] · hearthside-evening "soft swing-era
      // dance-band instrumentals" [88, 120] · all-hallows-eve "hymn tunes for All Saints on organ and strings" [60, 84]
      // · the-vigil "quiet organ and string-trio hymn meditations" [48, 66]
    },
    procedural: {
      beds: [hymn("old-hundredth-organ", "old-hundredth", "organ", 66),
             hymn("lasst-uns-erfreuen-piano", "lasst-uns-erfreuen", "parlor-piano", 84),
             hymn("st-anne-organ", "st-anne", "organ", 60)],
      stingers: [{ id: "chime-stinger", style: "stinger", notes: [79, 74, 67], noteMs: 600, voice: "chime", level: 0.35 }],
    },
  },
  skin: {
    themes: {
      walnut:      { background: "#1f140c", surface: "#38251a", text: "#f6e8cc", mutedText: "#d9c19a",
                     accent: "#f2a93b", outline: "#f2a93b", lampOn: "#e4572e", lampOff: "#5c4331" },
      candlelight: { background: "#120c07", surface: "#21160d", text: "#f4e3c1", mutedText: "#cdb48c",
                     accent: "#e8c060", outline: "#e8c060", lampOn: "#f4b942", lampOff: "#4a3826" },
    },
    fonts: { display: `"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif`,
             type: `"American Typewriter", "Courier New", Courier, monospace` },
    effects: { tubeGlow: true, grain: true, crackle: true },
    copy: {
      notices: { // all nine failure codes; two shown
        "empty-frequency": { opening: "Only a soft hiss on this channel.",
                             plain: "No station broadcasts here. Turn the dial back, or press Back to Godwoken Air." },
        "request-network": { opening: "Your letter did not reach the station.", plain: "Please check your connection and post it again." },
      },
      guide: { name: "Percy", steps: [
        { id: "tune-in", text: "Welcome, friend! I'm Percy, the station page. Press Tune in and I'll show you to a good seat by the set." },
        { id: "dial", text: "Turn the dial or use the arrow keys. A hiss means an empty channel. The lamp glows when you reach Godwoken Air at 1110." },
        { id: "request", text: "Would you like a hymn or a tune? Write a letter to the station below. The host may read your name on the air." },
      ] },
      labels: { backHome: "Back to Godwoken Air", send: "Post the letter", dialUnit: "kc" },
    },
  },
  site: {
    title: "Godwoken Air · W9XGA 1110 kc",
    description: "A 1930s American radio station for All Hallows' Eve and All Saints' Day: hymns, parlor music and letters read on the air.",
    disclaimer: "Godwoken Air, its call letters and its hosts are fictional. The hymn tunes are in the public domain.",
  },
  requests: {
    limits: { displayNameMax: 32, dedicationMax: 200, ttlMs: 3_600_000, airLeadMs: 180_000,
              perListener: 2, perNetwork: 6, windowMs: 3_600_000, queueCapacity: 12 },
    moderationFile: "requests/moderation.json",
    cadence: 2,
  },
  contentDir: "content",
});
```

`request-read` keeps the core path whatever its `source`: it is composed from the persona's `requestRead` templates when a request airs, so no LLM runs for it. `source` decides how station kinds are built.

Grid, in UTC; each start falls on the hour shown in US Eastern Standard Time (UTC−5):

| Block id | Name | Start (EST) | Persona | Theme | Segment kinds | DJ gap | Request reads |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `morning-hymnal` | Morning Hymnal | 11:00 (6 am) | `staff-announcer` | `walnut` | intro, back-announce, station-ident, request-read | 2 | 1 |
| `afternoon-parlor` | Afternoon Parlor | 17:00 (noon) | `hostess` | `walnut` | intro, back-announce, station-ident, request-read | 3 | 2 |
| `hearthside-evening` | Hearthside Evening | 22:00 (5 pm) | `staff-announcer` | `walnut` | intro, back-announce, station-ident, request-read, history-note | 2 | 3 |
| `all-hallows-eve` | All Hallows' Eve | 01:00 (8 pm) | `hostess` | `walnut` | hand-off (opens), intro, back-announce, station-ident, request-read, history-note | 2 | 3 |
| `the-vigil` | The Vigil | 04:00 (11 pm) | `vigil-keeper` | `candlelight` | hand-off (opens), intro, station-ident, request-read | 4 | 1 |

Beds: the chime stinger in every block but The Vigil, plus one hymn bed: `old-hundredth-organ` (Morning Hymnal), `lasst-uns-erfreuen-piano` (Afternoon Parlor, Hearthside Evening), `st-anne-organ` (All Hallows' Eve, The Vigil).

```
apps/godwoken-air/
├─ station.config.ts · station.literals.json · src/station.ts · .env.example
├─ app/                      # page.tsx, layout.tsx, station-radio.tsx, skin.css, api/time, api/requests
├─ content/
│  ├─ licenses.json
│  ├─ personas/              # staff-announcer, hostess, vigil-keeper .lines.json; banned-terms.json; voices.json
│  ├─ dj/                    # voice-rules.md, lines/history-notes.json
│  ├─ schedule/playlist.json
│  ├─ dj-segments/           # manifest.json, scripts/*.json, generation-report.json
│  ├─ music/                 # placeholders.json; procedural/{old-hundredth,lasst-uns-erfreuen,st-anne}.json
│  └─ requests/moderation.json
└─ public/audio/             # music/ (Tier 1 slots); dj/ (empty until a voice passes review); idents/ (.gitkeep)
```

### Kiro Community Radio

`apps/kiro-community-radio` is a modern, upbeat lofi and focus-music station for the Kiro.dev developer community (Req 15).

- **Host.** Reads community shout-outs, owner-verified tips about Kiro features (specs, hooks, steering, MCP, powers) and listener requests (Req 15.2). Shout-outs come only from committed lines or moderated request dedications and name no invented real person (Req 15.4).
- **Tips** live in `dj/lines/kiro-tips.json`. Each line carries a kiro.dev docs `sourceUrl` (`/docs/specs/`, `/docs/hooks/`, `/docs/steering/`, `/docs/mcp/`, `/docs/powers/`) that the owner confirms when setting `verifiedBy` and `verifiedOn` (Req 15.3). Draft: "Steering files are markdown files that give Kiro lasting knowledge of your project, so you do not repeat your conventions in every chat." (`https://kiro.dev/docs/steering/`)
- **Shout-outs** live in `dj/lines/shout-outs.json`, for example "A shout-out to everyone who writes the failing test before the fix."
- **Look.** A clean terminal/IDE skin in green and slate: no purple, which keeps it clear of Kiro's brand colour, and none of GitHub's or VS Code's theme values. A monospace system font stack, a blinking cursor that stops after 5 s and stays still under `prefers-reduced-motion` (WCAG 2.2.2), and no crackle, glow or grain (Req 15.5).
- **Name use.** "Kiro" appears only as plain text, with no logo, mascot or brand asset; the guide is Tilde, a text cursor rather than a figure (Req 15.6).
- **Call sign `~/kcr`**, a terminal-style handle that no broadcast service issues. Name-similarity risk, flagged for the open items: KIRO is a real Seattle radio and TV call sign, and KIRO-FM is at 97.3 MHz. The site always shows the full name with the unofficial-station disclaimer, never writes KIRO in capitals or as call letters, uses no Seattle reference and stays off 97.3.
- **Dial.** FM 87.5–108.0 MHz in tenths, with the station at 104.2 MHz: an even tenth, which no US FM channel uses (US channels sit on odd tenths), and far from 97.3.
- **Banned terms.** Today's list stays, so DJ copy never names Amazon, Google or other brands. The disclaimer is site copy, which the Copy_Validator does not read.
- **Music** (Tier 1, `bundled`). CC0 lofi slots with placeholder tones until tracks are sourced (CC0 only; Pixabay's own licence, for example, is not CC0), plus the procedural chord loops and the `build-passed` stinger. Content note: four lofi tracks rendered with MiniMax-Music3 already sit in the render cache. They may join later as Tier 2 output with `LicenseRef-MiniMax-Music3-Community` rows, pending OPEN ITEM 1; this spec does not read or move them.
- **Preview jump.** The debug clock lands just before Night Build, the block with the `nightshift` theme.

```typescript
// apps/kiro-community-radio/station.config.ts (excerpt)
import { defineStation } from "@station/core/config";

const MONO = `ui-monospace, "Cascadia Mono", "SF Mono", Menlo, Consolas, "Liberation Mono", monospace`;
const loop = (id: string, chords: number[][], bpm: number, durationMs: number) =>
  ({ id, style: "loop" as const, chords, beatsPerChord: 4, bpm, durationMs, voice: "lofi-keys" as const, level: 0.35 });

export default defineStation({
  identity: { name: "Kiro Community Radio", callSign: "~/kcr", tagline: "Lofi, focus and community, around the clock",
              era: "present-day community radio", theme: "daylight" },
  dial: { band: "FM", min: 875, max: 1080, step: 1, page: 10, station: 1042, lockOnHalfWidth: 2 }, // tenths of a MHz
  seed: "kiro-community-radio",
  blocks: [
    { id: "community-hour", name: "Community Hour", personaId: "day-host", start: "17:00", themeName: "daylight",
      showLabel: "Community Hour with {persona}",
      beds: [{ file: "procedural:build-passed", durationMs: 1400 }, { file: "procedural:lofi-loop-a", durationMs: 24000 }],
      playlistRules: { allowDjSlots: true, minTrackGapForDj: 1 },
      segmentKinds: ["intro", "back-announce", "station-ident", "request-read", "shout-out"], requestCadence: 12 },
    // morning-standup, deep-focus, lunch-and-learn, afternoon-flow and night-build: see the grid table below
  ],
  personas: [
    { id: "day-host", displayName: "Remy Lark",
      character: "An upbeat community host for developers: friendly, quick and practical; celebrates the community, one tip at a time.",
      promptStyle: { maxWords: 60, styleRules: ["Speak to one developer at their desk.", "Short and upbeat, no hype.",
        "Name no product or brand other than Kiro.", "Hand back to the music fast."] },
      voice: { speechSynthesis: { rate: 1.05, pitch: 1.05 } }, linesFile: "personas/day-host.lines.json" },
    { id: "night-host", displayName: "Theo Quill",
      character: "A calm night host for late coding sessions: low-key, kind and brief.",
      promptStyle: { maxWords: 45, styleRules: ["Speak softly and briefly.", "One idea per segment."] },
      voice: { speechSynthesis: { rate: 0.95, pitch: 0.95 } }, linesFile: "personas/night-host.lines.json" },
  ], // Piper voices: added after the voice licence review
  segmentTypes: [
    { kind: "intro", source: "llm", placement: { betweenTracks: true, minTrackGap: 3 } },
    { kind: "back-announce", source: "llm", placement: { betweenTracks: true, minTrackGap: 3 } },
    { kind: "station-ident", source: "llm", placement: { betweenTracks: true, minTrackGap: 4 } },
    { kind: "request-read", source: "llm", placement: { betweenTracks: true, minTrackGap: 1 } },
    { kind: "tip", source: "lines", linesFile: "dj/lines/kiro-tips.json",
      placement: { blocks: ["morning-standup", "lunch-and-learn", "afternoon-flow"], betweenTracks: true, minTrackGap: 3 } },
    { kind: "shout-out", source: "lines", linesFile: "dj/lines/shout-outs.json",
      placement: { blocks: ["morning-standup", "community-hour"], betweenTracks: true, minTrackGap: 2 } },
  ], // no hand-off: no block opens with one
  music: {
    tier: "bundled",
    houseBand: "Kiro Community Radio House Band",
    creditText: "Some tracks on this station are machine-generated{model}.",
    briefs: {
      "night-build": { style: "slow, clean lofi hip-hop with soft keys and brushed drums, no vinyl noise", bpm: [60, 72],
                       instruments: ["electric piano", "brushed drums", "upright bass"], moods: ["calm", "focused"], count: 4 },
      // morning-standup "bright lofi with warm keys" [78, 90] · deep-focus "minimal ambient lofi without a lead melody" [64, 76]
      // · lunch-and-learn "easy jazzy lofi" [80, 92] · afternoon-flow "steady chillhop" [82, 96] · community-hour "upbeat lofi house groove" [96, 112]
    },
    procedural: {
      beds: [loop("lofi-loop-a", [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]], 80, 24000),       // 8 bars of 3000 ms
             loop("lofi-loop-b", [[57, 60, 64, 67], [50, 54, 57, 60, 64], [55, 59, 62, 66], [48, 52, 55, 59]], 75, 25600)], // 8 bars of 3200 ms
      stingers: [{ id: "build-passed", style: "stinger", notes: [72, 79], noteMs: 180, voice: "soft-synth", level: 0.4 }],
    },
  },
  skin: {
    themes: {
      daylight:   { background: "#f5f7f6", surface: "#ffffff", text: "#14201b", mutedText: "#4b5b54",
                    accent: "#0a7a5f", outline: "#0a7a5f", lampOn: "#c8382a", lampOff: "#c3ccc8" },
      nightshift: { background: "#0e1214", surface: "#161c20", text: "#e4ebe7", mutedText: "#9fb0a8",
                    accent: "#7ad69b", outline: "#7ad69b", lampOn: "#ff6f5e", lampOff: "#34403b" },
    },
    fonts: { display: MONO, type: MONO },
    effects: { cursorBlink: true, crackle: false, tubeGlow: false, grain: false, scanlines: false },
    copy: {
      notices: { // all nine failure codes; two shown
        "empty-frequency": { opening: "404: no station here.",
                             plain: "Nothing broadcasts on this frequency. Turn the dial back, or press Back to Kiro Community Radio." },
        "dead-air": { opening: "Signal dropped, retrying.", plain: "The radio lost the audio and tries again by itself every few seconds." },
      },
      guide: { name: "Tilde", steps: [
        { id: "tune-in", text: "Hi, I'm Tilde. Press Tune in to join the broadcast. Everyone hears the same track at the same moment." },
        { id: "dial", text: "Turn the dial or use the arrow keys. Static means no station. The lamp lights up on Kiro Community Radio at 104.2." },
        { id: "request", text: "Want a track or a shout-out? Fill in the request form. The host may read your handle on air." },
      ] },
      labels: { backHome: "Back to Kiro Community Radio", send: "Send request", dialUnit: "MHz" },
    },
  },
  site: {
    title: "Kiro Community Radio · ~/kcr 104.2",
    description: "Lofi and focus music for the Kiro developer community, with tips, shout-outs and listener requests.",
    disclaimer: "Kiro Community Radio is an unofficial community station. It is not affiliated with or endorsed by Kiro or Amazon Web Services.",
  },
  requests: {
    limits: { displayNameMax: 32, dedicationMax: 200, ttlMs: 1_800_000, airLeadMs: 60_000,
              perListener: 5, perNetwork: 15, windowMs: 3_600_000, queueCapacity: 40 },
    moderationFile: "requests/moderation.json",
    cadence: 6,
  },
  contentDir: "content",
});
```

Grid, in UTC. Morning Standup opens the European working day; Community Hour falls at noon on the US East Coast and in the early evening in Europe.

| Block id | Name | Start | Persona | Theme | Segment kinds | DJ gap | Request reads |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `morning-standup` | Morning Standup | 06:00 | `day-host` | `daylight` | intro, back-announce, station-ident, request-read, tip, shout-out | 2 | 6 |
| `deep-focus` | Deep Focus | 08:00 | `day-host` | `daylight` | station-ident, request-read (minimal talk) | 6 | 2 |
| `lunch-and-learn` | Lunch and Learn | 12:00 | `day-host` | `daylight` | intro, back-announce, station-ident, request-read, tip | 2 | 6 |
| `afternoon-flow` | Afternoon Flow | 13:00 | `day-host` | `daylight` | intro, back-announce, station-ident, request-read, tip | 3 | 6 |
| `community-hour` | Community Hour | 17:00 | `day-host` | `daylight` | intro, back-announce, station-ident, request-read, shout-out | 1 | 12 |
| `night-build` | Night Build | 18:00 | `night-host` | `nightshift` | intro, back-announce, station-ident, request-read | 4 | 3 |

Beds: `lofi-loop-a` by day, `lofi-loop-b` in Deep Focus and Night Build, and the `build-passed` stinger in every block but those two.

```
apps/kiro-community-radio/
├─ station.config.ts · station.literals.json · src/station.ts · .env.example
├─ app/                      # page.tsx, layout.tsx, station-radio.tsx, skin.css, api/time, api/requests
├─ content/
│  ├─ licenses.json
│  ├─ personas/              # day-host, night-host .lines.json; banned-terms.json; voices.json
│  ├─ dj/                    # voice-rules.md, lines/kiro-tips.json, lines/shout-outs.json
│  ├─ schedule/playlist.json
│  ├─ dj-segments/           # manifest.json, scripts/*.json, generation-report.json
│  ├─ music/placeholders.json  # Tier 1 slot tones; the loops keep their chords in the config
│  └─ requests/moderation.json
└─ public/audio/             # music/ (Tier 1 slots); dj/ (empty until a voice passes review); idents/ (.gitkeep)
```

### Comparison

| | Godwoken Air | Kiro Community Radio |
| --- | --- | --- |
| Name | Godwoken Air | Kiro Community Radio ("Kiro" as plain text only) |
| Call sign | `W9XGA`: fictional, 1930s experimental style; OPEN ITEM 3 checks it against real US call signs | `~/kcr`: a terminal handle, not a broadcast call; name-similarity risk with Seattle's KIRO flagged |
| Tagline | "Hymns and parlor music for All Hallows' Eve" | "Lofi, focus and community, around the clock" |
| Era and theme | 1930s American AM; All Hallows' Eve and All Saints' Day as believing US Christians kept them; warm and reverent; default theme `walnut` | Present day; the Kiro.dev developer community; upbeat lofi and focus; default theme `daylight` |
| Dial | AM, 550–1500 kHz, step 10, page 100; station 1110 kHz, shown as "1110 kc"; lock-on ±20 kHz | FM, 87.5–108.0 MHz, step 0.1, page 1.0; station 104.2 MHz; lock-on ±0.2 MHz |
| Grid (UTC starts) | `morning-hymnal` Morning Hymnal 11:00 · `afternoon-parlor` Afternoon Parlor 17:00 · `hearthside-evening` Hearthside Evening 22:00 · `all-hallows-eve` All Hallows' Eve 01:00 (opens with a hand-off) · `the-vigil` The Vigil 04:00 (opens with a hand-off) | `morning-standup` Morning Standup 06:00 · `deep-focus` Deep Focus 08:00 · `lunch-and-learn` Lunch and Learn 12:00 · `afternoon-flow` Afternoon Flow 13:00 · `community-hour` Community Hour 17:00 · `night-build` Night Build 18:00 |
| Personas and voice | Clement Hale (`staff-announcer`): courteous period announcer · Ruth Ellery (`hostess`): tells how families kept the two days, reads letters · Amos Whitlock (`vigil-keeper`): few words, gentle, hopeful. speechSynthesis rate 0.85–0.92, pitch 0.8–0.95; Piper voice after the voice licence review | Remy Lark (`day-host`): upbeat and practical · Theo Quill (`night-host`): calm and brief. speechSynthesis rate 1.05 and 0.95, pitch 1.05 and 0.95; Piper voice after the voice licence review |
| Segment types | intro, back-announce, station-ident, hand-off, request-read; history-note from verified lines | intro, back-announce, station-ident, request-read; tip and shout-out from verified lines; no hand-off |
| Music | Tier 1 `bundled`. Style: public-domain hymn tunes and 1930s-style instrumentals. Sources: procedural organ and parlor-piano renderings of OLD HUNDREDTH, LASST UNS ERFREUEN and ST. ANNE, a chime stinger, and slots for PD/CC0 hymn recordings and swing-era, parlor-piano, church-organ and string-trio pieces | Tier 1 `bundled`. Style: clean lofi, chillhop and ambient focus music without vinyl noise. Sources: CC0 lofi slots, two procedural chord loops and the `build-passed` stinger; four MiniMax-Music3 renders may join later as Tier 2 (OPEN ITEM 1) |
| Skin | `walnut`: bg #1f140c, surface #38251a, text #f6e8cc, muted #d9c19a, accent and outline #f2a93b, lamp on/off #e4572e/#5c4331. `candlelight` (The Vigil): bg #120c07, surface #21160d, text #f4e3c1, muted #cdb48c, accent and outline #e8c060, lamp #f4b942/#4a3826. Serif display and typewriter type stacks; tube glow, grain, AM crackle | `daylight`: bg #f5f7f6, surface #ffffff, text #14201b, muted #4b5b54, accent and outline #0a7a5f, lamp on/off #c8382a/#c3ccc8. `nightshift` (Night Build): bg #0e1214, surface #161c20, text #e4ebe7, muted #9fb0a8, accent and outline #7ad69b, lamp #ff6f5e/#34403b. Monospace system stack; blinking cursor; no crackle, glow or grain |
| Notice and guide tone | Period and kind. Notice: "Only a soft hiss on this channel." Guide, Percy the station page: "Welcome, friend! I'm Percy, the station page. Press Tune in and I'll show you to a good seat by the set." | Friendly developer shorthand. Notice: "404: no station here." Guide, Tilde: "Hi, I'm Tilde. Press Tune in to join the broadcast. Everyone hears the same track at the same moment." |
| Requests | Letters. TTL 1 h, air lead 3 min, 2 per listener and 6 per network per hour, queue 12; 2 reads per block occurrence (1 in Morning Hymnal and The Vigil, 3 in Hearthside Evening and All Hallows' Eve) | A request queue. TTL 30 min, air lead 1 min, 5 per listener and 15 per network per hour, queue 40; 6 reads per block occurrence (2 in Deep Focus, 3 in Night Build, 12 in Community Hour) |
| Site disclaimer | "Godwoken Air, its call letters and its hosts are fictional. The hymn tunes are in the public domain." | "Kiro Community Radio is an unofficial community station. It is not affiliated with or endorsed by Kiro or Amazon Web Services." |

Both stations keep 32-character names and 200-character dedications, because the core's fixed reject-reason texts name those two limits.

Contrast ratios the palettes rely on, computed with the WCAG 2.x formula of the existing `contrastRatio` and rounded down to two decimals (minimum 4.5:1 for `text` and `mutedText`, 3:1 for `accent` and `outline`). The contrast test re-checks every theme of both shipped configs at implementation (Req 9.2).

| Theme | text / bg | text / surface | mutedText / bg | mutedText / surface | accent, outline / bg | accent, outline / surface |
| --- | --- | --- | --- | --- | --- | --- |
| Godwoken `walnut` | 14.89 | 11.97 | 10.35 | 8.32 | 9.03 | 7.26 |
| Godwoken `candlelight` | 15.35 | 14.00 | 9.71 | 8.86 | 11.22 | 10.24 |
| Kiro `daylight` | 15.58 | 16.77 | 6.67 | 7.18 | 4.92 | 5.30 |
| Kiro `nightshift` | 15.54 | 14.19 | 8.29 | 7.57 | 10.68 | 9.76 |

The distinctness test (Req 16.4) fails when a theme palette of one station equals one of the other's, when the persona ids or display names overlap, when the two grids are equal, or when the two sets of brief styles overlap.

## Migration plan

The steps run in this order, which refines Req 17.1. Each step is small enough to review on its own and ends with its gate fully green. The owner may commit after each green step; the agent never commits or pushes unless asked. Files move with `git mv` so history follows them, and every step that moves a test appends its folder or file prefix to `scripts/test-baseline/moves.json`.

### Gates

`npm run check` keeps the Scripts-table form `typecheck && lint && guards && test && test:baseline && build`. What each stage covers depends on which apps exist:

| Gate | Steps | Coverage |
| --- | --- | --- |
| R | 0–9, while the root app still lives at the repo root | `tsc --noEmit` for the root app and every member; one ESLint run; all guards; Vitest projects root and core; `test:baseline`; `next build` of the root app, plus `npm run build --workspaces --if-present` from step 1 |
| G | 10–11 | typecheck for the repo scripts, the core and `apps/godwoken-air`; lint; guards; projects repo, core and godwoken-air; `test:baseline`; build of `apps/godwoken-air` |
| GK | 12–18 | G plus the `kiro-community-radio` project and build |

`test:baseline` passes only when every `baseline.json` entry, mapped through `moves.json`, is found, enabled and passed (Req 17.3, 17.4). New tests come on top of the 458.

### Steps

0. **Capture the Baseline_Test_Set.**
   - Adds: `scripts/test-baseline/{baseline.json, moves.json, verify.mjs}` and the root script `test:baseline`. `npm test` also writes the Vitest JSON report to `test-results/vitest.json` (gitignored), which `verify.mjs` reads, so the suite runs once per check.
   - Edits: `check` takes the Scripts-table form (adds `test:baseline` and `build`); `.gitignore` adds `test-results/`; the PostTaskExec timeout goes to 600 s (see Hooks).
   - Green: Gate R; `baseline.json` holds 458 entries, none skipped or todo.
   - Risk: a title that changes between runs gets a new `fullName`, so verify reports it missing. Mitigation: capture twice and diff before freezing the file; `verify.mjs` counts duplicate titles per file (`it.each` rows).

1. **Workspaces and an empty core package.**
   - Adds: `"workspaces": ["packages/*", "apps/*"]`; `packages/station-core/{package.json, tsconfig.json, vitest.config.mts, src/index.ts}`, whose exports map also gets `"./test/*": "./src/test/*.ts"` for test helpers; `tsconfig.base.json`; `scripts/hooks/guard-reach.test.ts`. `src/test/no-network.setup.ts` moves into the core (a setup file, not a baseline test).
   - Edits: root `vitest.config.mts` lists the root project (today's `include`) and the core project (`src/**` and `scripts/**` tests of the package), both with the moved setup file; root `tsconfig.json` extends the base and excludes `packages/**` and `apps/**`; `typecheck` and `build` take their Gate R form; root `next.config.ts` adds `transpilePackages: ["@station/core"]`; every ESLint block lists both `src/…` and `packages/station-core/src/…` globs, and `@/*` imports are banned under `packages/station-core/**`; `run-guards.mjs` also scans `packages/station-core/src` and `packages/station-core/scripts`, with predicates that accept both prefixes, so steps 2–6 need no lint or guard edit; `npm install` updates `package-lock.json`.
   - Green: Gate R; `moves.json` is still empty.
   - Risk: an empty member breaks the tools (`tsc` stops with TS18003 "No inputs were found", Vitest exits 1 on "No test files found"), and a later move could leave a guard scanning nothing, so it passes vacuously. Mitigation: `src/index.ts` (`export {}`) and `passWithNoTests` until step 2; `guard-reach.test.ts` asserts that every guard reads at least one file from each folder it covers, wherever that folder lives.

2. **Move the engine (clock, licenses, scheduler).**
   - Moves: `src/lib/{clock,licenses,scheduler}/**`, tests and `testing/` folders included.
   - Edits: `@/…` becomes relative inside the moved folders; remaining root code and tests import `@station/core/lib/<module>/<file>`; `scheduler/content.test.ts` and `schedule-for-time.test.ts` read root `content/` through a deeper relative path until step 10; `passWithNoTests` goes.
   - Green: Gate R.
   - Risk: a leftover `@/` import inside the core resolves against the importing project's `src/` and type-checks or runs the wrong module. Mitigation: the step-1 lint ban fails on the first leftover; the engine imports nothing from dj, music, requests or radio, so no import points back into the root.

3. **Move DJ and TTS (dj, providers/llm, providers/tts).**
   - Moves: `src/lib/dj/**`; `src/lib/providers/{llm,tts}/**`, which include the Ollama provider and `ollama-select`; the shared `providers/http.ts` and `providers/factory.p03-fallback.property.test.ts`; `src/test/dj-content.ts`.
   - Edits: relative imports inside; root music, requests and radio code imports `@station/core/lib/{dj,providers}/…`; root tests take `committedContent` and `readJson` from `@station/core/test/dj-content`.
   - Green: Gate R.
   - Risk: `dj-content.ts` reads `content/**` and `.kiro/steering/dj-voice.md` from `process.cwd()`, which breaks when a member's tests run from its own folder (`npm test -w`). Mitigation: it finds the repo root by walking up from its own file to the `package.json` that declares `workspaces`.

4. **Move requests and the route context into the core.**
   - Moves: `src/lib/requests/**`; the logic of `app/api/requests/_lib/context.ts` and `crypto-port.ts` into `packages/station-core/src/lib/requests/server/{handlers.ts, crypto-port.ts}`.
   - Edits: the core `createRequestHandlers` takes `content` as a required input, and its process-wide key becomes `__stationRequestHandlers`. The root `_lib/context.ts` binds `loadCommittedContent()` and re-exports `LISTENER_TOKEN_HEADER` and `defaultRequestHandlers`, and `_lib/crypto-port.ts` re-exports the core port, so `context.test.ts`, `crypto-port.p22-id.property.test.ts` and the route tests keep their paths. The request lint block and `checkRequestPurity` allow `node:crypto` and `process.env` only under `lib/requests/server/**`; the provider ban still covers that folder.
   - Green: Gate R.
   - Risk: the route tests build handlers without content and depend on the committed catalog (`EVENING_TRACK`). Mitigation: the root wrapper keeps that default; a guards test proves `node:crypto` anywhere else under `lib/requests/` still fails.

5. **Move the Ollama scripts and the music pipeline.**
   - Moves: `src/lib/providers/music/**` and `src/lib/music/**`; `scripts/{dj-generate,music-generate,ollama-setup,ollama-probe}.ts` with their tests, and `generate-placeholder-audio.mjs`, into `packages/station-core/scripts/`.
   - Edits: `dj-generate`, `music-generate` and the placeholder script take `--station <dir>` (argv or `npm_config_station`, default cwd) as their root; scripts load `.env.local` and `.env` from the workspace root instead of `scripts/..`; the placeholder script reads its tone list from `<station>/content/music/placeholders.json`, where today's list moves; root `dj:generate` and `music:generate` become `tsx packages/station-core/scripts/<name>.ts --station .`, and `ollama:setup` keeps its name (Req 10.12); the core `tsconfig.json` includes `scripts/**`.
   - Green: Gate R.
   - Risk: the script tests copy `content/`, `public/audio` and `dj-voice.md` from `process.cwd()`, and a default root of `scripts/..` now points into the package. Mitigation: the tests pass `root` explicitly and run from the repo root until step 10 re-points them; a unit test covers `--station` from argv and from `npm_config_station`.

6. **Move the radio model and components.**
   - Moves: `src/lib/radio/**` and `src/components/radio/**`.
   - Edits: `lib/radio/content.ts` keeps only a pure `radioContentFrom(inputs)`, and its JSON imports move to a root `src/station-content.ts`. `RadioApp` and `useStationSession` take the content as a prop; a root client entry `app/station-radio.tsx` (`"use client"`) loads the content and renders `RadioApp`, while `page.tsx` keeps passing only the serialisable `initial`. `program.test.ts`, `now-playing-text.test.ts` and `station-session.test.ts` take `loadRadioContent` from a new core helper `packages/station-core/src/test/radio-content.ts`, which reads root `content/` until step 10.
   - Green: Gate R; the root build still prerenders the page.
   - Risk: the content holds functions (the licence index), so passing it from the server page fails the build with "Functions cannot be passed directly to Client Components". Mitigation: the client entry imports the content itself, as `RadioApp` does today, and the Gate R build catches a regression.

7. **Config schema, validator, `defineStation` and `createStation`.**
   - Adds: `lib/config/{schema,validate,define-station,create-station,block-grid,index}.ts`; generators in `lib/config/testing/`; the config-validity property (Req 4.4); the invalid-config property (Req 18.2); examples for the error messages and the loader's cross-file checks.
   - Edits: no runtime wiring yet; only tests call `createStation` until step 9.
   - Green: Gate R plus both properties at 100 runs.
   - Risk: generators that rarely leave the valid space make the rejection property vacuous, and slow generators push `npm test` past the 180 s tests-on-save timeout. Mitigation: each invalid case is a valid config plus one recorded single-field break, so both outcomes always run and the expected Field_Path is known; runs stay at 100.

8. **Generalised block grid: equivalence property first, then the swap.**
   - Adds, in order: (a) today's two-block `resolveBlockIntervals` copied into `scheduler/testing/block-grid-legacy.ts` as the oracle; (b) `normalizeBlocks` and an N-block resolver beside the current one, with the legacy-equivalence property: equal intervals and an identical `Schedule` (Req 5.5); (c) once (b) is green, `resolveBlockIntervals` and `buildSchedule` switch to them and `BlockId` widens to `string`; then the valid-day-schedule property on random grids (Req 5.4, 18.1) and multi-block runs of the broadcast-engine properties p05–p18 land as new files.
   - Edits: the `Record<BlockId, …>` tables (`BLOCK_NAME`, `DEFAULT_TRACK_COUNTS`, `BLOCK_BPM`, `BLOCK_STYLE`) become string-keyed lookups that hold the legacy keys; `createStation` hands the normalised grid to the scheduler.
   - Green: Gate R plus the new properties.
   - Risk: a boundary tie or the midnight carry-over shifts one item and turns p05, p06, p15 or p16 red. Mitigation: the swap waits for the equivalence property, and each shrunk counterexample becomes a regression example in a new test file.

9. **Route station constants through the config.**
   - Adds: the legacy fixture config `packages/station-core/src/test/fixtures/legacy-station/station.config.ts` (today's values from the Defaults table, copied verbatim before the constants go) and a frozen copy of `app/globals.css` beside it; the root app's `station.config.ts` with the same values, and `src/station.ts` (`createStation`), which replaces `src/station-content.ts` and the parsing in `_lib/content.ts`; `content/dj/voice-rules.md`, the steering body verbatim.
   - Edits: the station literals leave non-test core source: the name and seed constants (the mock LLM and the Copy_Validator now take the name from the prompt and rules), `DIAL_MIN_TENTHS`, `DIAL_MAX_TENTHS`, `DIAL_STEP_TENTHS`, `STATION_FREQUENCY_TENTHS`, `LOCK_ON_HALF_WIDTH_TENTHS` and the implicit FM band (the dial functions take a `DialSpec`), `HOUSE_BAND`, the credit sentence and catalog notes, `BLOCK_BPM`, `BLOCK_STYLE` and the `BANK` word bank of `brief.ts`, `HAUNTED_MESSAGES` (the module becomes `notices.ts` and re-exports the old names), `GUIDE_TEXT`, `PALETTES`, the theme names and the `"late-night"` theme flag (`themeFlag` and `themeName` take the `blockId → themeName` mapping), `BLOCK_NAME`, the late-night label, the now-playing station strings, the `TuningDial` and `RadioCabinet` text, the `godwoken-air:` storage prefix (now a slug of `identity.name`, same value) and the ComfyUI `client_id` and prefix. Legacy-fixture values outside core source move into the config too: the persona `tone`, `styleRules` and `maxWords` in `content/personas/*.json` become `personas[].character` and `promptStyle`, each persona's `voices` become `personas[].voice` (the `voices.json` licence registry stays content), the `content/schedule/block-config.json` blocks become `blocks[]`, and `app/layout.tsx` takes its `metadata` title and description from `site`. Values marked "core default" in the Defaults table stay in core: the request limits in `requests/constants.ts`, the 600000 ms overrun default, the track counts in `DEFAULT_TRACK_COUNTS` and the dial page step `DIAL_PAGE_TENTHS`. `app/globals.css` splits into the core `components/radio/radio.css` (exported as `"./components/radio/radio.css"`) and the root `app/skin.css`. Scripts and `dj-content.ts` read `content/dj/voice-rules.md`.
   - Green: Gate R plus the skin-variable test and a test that the root config deep-equals the legacy fixture config (replaced in step 11).
   - Risk: many baseline tests and `testing/` helpers assert today's exact strings, such as "Godwoken Air, station break", the quoted station name, `HOUSE_BAND`, `GUIDE_TEXT`, `STORAGE_KEYS` and the palettes in `globals.css`. Mitigation: functions read those strings from a context that the tests and helpers fill from the legacy fixture config, so every assertion stays byte-identical and each test changes only its import or context line (among them `catalog.gm-p03`, `brief.test.ts`, `guide.test.ts`, `palette.test.ts`, `copy-validator.p08`, `now-playing-text.test.ts` and `request-slip-controller.test.ts`); `palette.test.ts` reads the frozen `globals.css`.

10. **Move Godwoken Air into `apps/godwoken-air`.**
    - 10a, freeze first, with the root app unchanged: copy today's `content/**`, `public/audio/**` and `.env.example` into the fixture, then re-point every content-bound test. `dj-content.ts` and `radio-content.ts` read the fixture; the scheduler content tests import the fixture JSON; the script tests copy from the fixture, and their `dj-voice.md` line points at the fixture's `content/dj/voice-rules.md`; `debug-clock.test.ts` reads the fixture `.env.example`; `test-harness.ts`, the direct `loadCommittedContent()` call in `route.test.ts` and the direct `createRequestHandlers` call in `context.test.ts` use `legacyRequestContent()` from a new `@station/core/test/request-content`. Gate R must pass, and pass again with root `content/` renamed, which proves no test still reads it.
    - 10b, move: `app/`, `src/`, `station.config.ts`, `content/`, `public/` and `next.config.ts` go to `apps/godwoken-air/`, which gets a new `package.json` (name `godwoken-air`; next, react, react-dom), `tsconfig.json` (`@/*` → `./src/*`), `vitest.config.mts` and the runtime `.env.example` (`REQUESTS_HASH_SALT`, `REQUEST_STORE`, `NEXT_PUBLIC_DEBUG_CLOCK`); no app remains at the root. The root package is renamed `station-template`, keeps the generation `.env.example`, drops `dev`, `start` and the Next dependencies, and replaces `dj:generate` and `music:generate` with the per-app `generate` and `generate:music`. Vitest projects become repo (`scripts/**`), core and the app. ESLint drops the old `src/` and `app/` globs, adds `apps/*/app/**` and `apps/*/src/**`, and sets `settings.next.rootDir: ["apps/*/"]`. `next.config.ts` adds `turbopack.root`. The license guard checks each app pair plus the fixture pair; the env guards read the owning `.env.example`. `moves.json` maps `app/` to `apps/godwoken-air/app/`.
    - Green: Gate G.
    - Risk: a test still reads live content and turns red during the re-theme, or the nested app cannot resolve the core. Mitigation: 10a lands green before 10b, with the renamed-`content/` run as the proof; `transpilePackages` plus `turbopack.root`, and `npm ls react` shows a single copy.

11. **Re-theme Godwoken Air to the All Saints' Day brief.**
    - Edits, only under `apps/godwoken-air/`: `station.config.ts` as in "The two stations", with placeholder WAV beds until step 15 brings procedural keys; persona lines files with letter-style request reads and hand-off lines for both `handOffIn` blocks; `voice-rules.md`; draft history notes; `skin.css` with `walnut` and `candlelight` and no fog; the playlist maps today's five placeholder tones onto the new block ids; old DJ segments are cleared and regenerated on the mock providers (`npm run generate -w apps/godwoken-air`).
    - Green: Gate G plus app tests: the shipped config validates and loads, every theme passes contrast, Godwoken copy and lines carry no spooky or horror wording (a short list: haunt, spooky, eerie, ghostly, horror, gore, "after dark"; "Holy Ghost" in a hymn text stays allowed), and no unverified history note reaches a Segment_Plan.
    - Risk: `createStation` throws at build because the new content misses a cross-file item, such as a `handOffIn` block whose persona has no hand-off line, or a playlist entry with an old block id. Mitigation: `apps/godwoken-air/src/station.test.ts` loads the shipped files first and names the Field_Path; baseline tests sit on the fixture since step 10, so the re-theme cannot reach them.

12. **Create `apps/kiro-community-radio`.**
    - Adds: the same shell as Godwoken Air; config and content as in "The two stations": placeholder tones and idents from `generate-placeholder-audio.mjs --station`, CC0 placeholder rows, mock-generated DJ segments, draft tips and shout-outs; `scripts/stations/distinct.test.ts` in the repo project (Req 16.4).
    - Edits: none outside the new folder; the `apps/*` globs in workspaces, Vitest, ESLint and the guards pick it up.
    - Green: Gate GK plus the distinctness test and Kiro copy tests: "Kiro" only as plain text, the disclaimer present, no KIRO call letters, no 97.3.
    - Risk: the copied shell keeps a Godwoken literal or a relative import into `apps/godwoken-air`, or the second app loads a second React copy ("Invalid hook call" during prerender). Mitigation: `git grep -i godwoken apps/kiro-community-radio` must come back empty; React and Next are app dependencies and core peer dependencies, and `npm ls react` shows one version.

13. **Music tiers and `npm run music:setup` with `--dry-run`.**
    - Adds: `selectMusicTier` and the optional `config` of `createMusicProvider`; `lib/procedural/**` (`buildRecipe`, voices), which joins the radio purity lint and guard lists; `createProceduralPort` and `createRoutingAudioPort` in `browser-ports.ts`; kind `bed` in `LicenseKind`, `ALLOWED_LICENSES` (TS and `guards.mjs`), the bed filter and `kindsFor("bed")`; `planComfyLifecycle` and the `ComfyProcessPort` in `scripts/comfy-process.ts`; `scripts/music-setup.ts` and the root `music:setup`; `.tools/` in `.gitignore`; `COMFYUI_INSTALL_PATH` in the root `.env.example`.
    - Green: Gate GK plus the tier-selection unit tests (Req 18.3), dry-run tests with a fake probe and runner that assert zero runner calls and no writes (Req 18.4), a procedural-recipe property (every event inside `totalMs`; same seed, same recipe), the lifecycle-table tests and the no-cloud-verb test.
    - Risk: a `procedural:` key meets a layer that does not accept kind `bed` yet, so beds turn unplayable and the dead-air properties fail; or a setup test starts a real process. Mitigation: kind `bed` lands in one change across TS, `guards.mjs` and the resolver; setup and lifecycle tests use only fakes, and the no-network setup blocks fetch.

14. **Licensing changes and guards across apps.**
    - Adds: `lib/licenses/policy.ts` (`LICENCE_POLICY`, `LEGACY_LICENCE_POLICY`), mirrored in `guards.mjs` with an equality test; `indexManifest(manifest, policy)`; generated rows with `LicenseRef-MiniMax-Music3-Community`; `PDM-1.0` rows with `verification`; `generatedMusicCredit(manifest, creditText)`; `lib/config/literals.ts`, `npm run station:literals`, `apps/<app>/station.literals.json` and a drift test per app; the guard modes `neutrality` (Core_Neutrality_Guard) and `apps` (app isolation); the `gitignore` guard checks `.tools/`; the UI import checks reach `apps/*` and forbid `@station/core/test/*` in non-test app files; the licensing steering states the public-domain rule (Req 12.2); the `license-guard.json` descriptions name the allowed licences.
    - Green: Gate GK plus the policy, credit (no CC0 or public-domain claim while OPEN ITEM 1 is open), drift and guard tests.
    - Risk: the neutrality guard fails on literals that step 9 missed (comments count), or the new row format breaks `catalog.gm-p03`. Mitigation: run `node scripts/hooks/run-guards.mjs neutrality` and clear every hit before the mode joins `all`; gm-p03 and the music script test keep `LEGACY_LICENCE_POLICY` as their default.

15. **Content for both stations.**
    - Adds: Tier 1 track slots per block in each `playlist.json`, each a placeholder tone with a `CC0-1.0` row (`placeholder: true`) whose notes name what to source: for Godwoken Air, a CC0 or station-made recording of a named public-domain tune or a period-style instrumental; for Kiro Community Radio, a CC0 lofi track. Also the procedural presets, Godwoken's three `TuneFile`s and their licence rows, with the beds switched to `procedural:` keys; history notes, tips (each with its kiro.dev `sourceUrl`) and shout-outs as drafts; DJ segments regenerated on the mock providers.
    - Green: Gate GK plus content tests: every slot has a row and a playlist entry, every bed `durationMs` equals its recipe, no unverified line reaches a Segment_Plan, and no history note matches a banned pattern.
    - Risk: a bed `durationMs` drifts from its recipe, or a new media file lacks a row, so `createStation` throws during the build or the license guard fails. Mitigation: the loader prints the exact expected value; rows go in the same change as their files, and the license-guard hook fires on creation.

16. **README and `docs/05-MAKE-YOUR-OWN-STATION.md`.**
    - Adds and edits: the README (workspace layout, the two stations, the three tiers, per-app scripts, PowerShell flag forms); the new guide (copy an app folder, edit `station.config.ts`, run `station:literals`, `generate` and `check`); tech and structure steering for the workspace, the config and the tiers (Req 19.3); the `dj-duration-check.json` prompt points at `apps/<app>/content/dj-segments/` and the station's `content/dj/voice-rules.md`. No other file in `docs/` changes.
    - Green: Gate GK.
    - Risk: a test still reads a steering file and turns red when the steering changes. Mitigation: step 10 re-pointed every `dj-voice.md` reader to the fixture, and this step's check proves it.

17. **Final verification.**
    - Green: `npm run check` (Gate GK); `test:baseline` reports 458 of 458 found and passed, plus the count of new tests; both builds; `npm run guards` and each guard mode; `npm run music:setup --dry-run` prints the plan and leaves `git status` unchanged. Hooks by hand: saving a `.ts` file runs tests-on-save, a media file without a row in either app fails license-guard, and the PostTaskExec check finishes within 600 s.
    - Risk: the full check outgrows the hook timeout on the dev PC. Mitigation: time it once, and raise the timeout rather than drop a stage.

18. **Usage-log row.**
    - Adds: one row in the Log table of `docs/04-KIRO-USAGE-LOG.md`, after the last filled row, with the counts from step 17; nothing else in the file changes (Req 19.4).
    - Green: Gate GK, with no code change.
    - Risk: the edit touches more than one line of a user-owned file. Mitigation: `git diff docs/04-KIRO-USAGE-LOG.md` must show exactly one added line and no removed line.

### Hooks during the migration

| Hook | Change |
| --- | --- |
| `check-after-task.json`, "Full check after spec task" (PostTaskExec) | Timeout 300 → 600 s in step 0, because `check` now builds one app, later two, and verifies the baseline. |
| `check-after-task.json`, "Typecheck before spec task" (PreTaskExec) | None; `typecheck` covers every member. |
| `tests-on-save.json` | None. The matcher is extension-based and `npm test` from the root runs every project, so saves under `packages/` and `apps/` still trigger it. |
| `license-guard.json`, create and save | Matchers unchanged: their `public/audio` and `content/licenses.json` patterns already match nested app paths and the fixture. The guard behind them reaches each app from step 10; the descriptions change in step 14. |
| `protect-kiro.json` | None; the `gitignore` guard it runs also checks `.tools/` from step 14. |
| `dj-duration-check.json` | Prompt paths in step 16. |
| `writeup-breadcrumb.json` | None. |
## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Each property is one fast-check test with at least 100 runs, run under the no-network setup with an injected Station_Time and fake ports (no Ollama, ComfyUI, GPU or network), in a file named by the repo convention `<module>.st-pNN-<slug>.property.test.ts` next to the code it checks, tagged `// Feature: station-template, Property N: <title>`. These are new tests on top of the 458 baseline tests; the broadcast-engine (p05–p18), ai-dj-tts, listener-requests and retro-radio-ui properties keep running on the frozen legacy fixture config.

### Property 1: Validator totality

*For all* inputs — arbitrary JSON-like values and single-field mutations of a valid config — `validateStationConfig` returns exactly one of a typed validated config or a non-empty list of `ConfigError`, never both and never neither, and never throws.

**Validates: Requirements 4.1, 4.2, 4.4, 4.5**

*Test:* `lib/config/validate.st-p01-totality.property.test.ts`

### Property 2: Invalid config names the mutated field

*For all* valid configs and every mutation drawn from a catalogue of single-field invalid mutations (dial out of band or off-step, bad `HH:MM`, duplicate start, unknown persona id, unknown theme name, undeclared segment kind, low-contrast colour pair, non-positive request limit, non-loopback ComfyUI url, over-long notice or guide copy), `validateStationConfig` fails with at least one `ConfigError` whose `path` equals the mutated Field_Path and whose `message` is non-empty.

**Validates: Requirements 4.2, 5.2, 18.2**

*Test:* `lib/config/validate.st-p02-field-path.property.test.ts`

### Property 3: Grid tiles the day

*For all* valid configs and Schedule_Dates, the intervals produced by `normalizeBlocks` then `resolveBlockIntervals` are contiguous with no gap and no overlap across the whole resolved span, and `intervalAt` maps every sampled instant of the day to exactly one configured block.

**Validates: Requirements 5.1**

*Test:* `lib/scheduler/block-grid.st-p03-tiling.property.test.ts`

### Property 4: Valid day schedule

*For all* valid configs — random grids of 1–8 blocks with generated playlists, beds, segments and personas consistent with the config — and all Schedule_Dates, `buildSchedule` returns a Schedule that starts at 00:00:00.000 UTC of the date (or at the carry-over item's end when one exists), ends at or after the next date's midnight, is contiguous (each item starts at the previous item's end), has positive integer durations, carries on every item a `blockId` present in the grid, and keeps every silence at or below the `Dead_Air_Bound`.

**Validates: Requirements 5.3, 5.4, 18.1**

*Test:* `lib/scheduler/build-schedule.st-p04-valid-day.property.test.ts`

### Property 5: Legacy equivalence

*For all* legacy two-block configs and schedule inputs, the generalised engine (`normalizeBlocks` + the new `resolveBlockIntervals`) yields intervals equal to the frozen legacy oracle and `buildSchedule` returns a Schedule identical to the oracle's for the same seed, playlist, manifest and date.

**Validates: Requirements 5.5, 17.4**

*Test:* `lib/scheduler/block-grid.st-p05-legacy-equivalence.property.test.ts`

### Property 6: Persona and theme follow the block

*For all* valid configs and instants, the `personaId` of the DJ item at that instant and the active `themeName` both come from the block that contains the instant (the block `blockAt` resolves for that start time).

**Validates: Requirements 7.5, 9.1**

*Test:* `lib/scheduler/block-grid.st-p06-persona-theme.property.test.ts`

### Property 7: Station segment kinds stay in bounds

*For all* configs that declare station segment kinds with lines, every DJ item placed in a Schedule is of a kind declared for its block (and only where that kind's placement allows) and has a measured duration between 8000 ms and 45000 ms inclusive.

**Validates: Requirements 6.1, 6.2, 6.5**

*Test:* `lib/dj/segment-plan.st-p07-kinds-bounds.property.test.ts`

### Property 8: Dial stepping is exact for AM and FM

*For all* valid `DialSpec`s and key sequences, dial positions stay integers within `[min, max]`, `formatFrequency`/parse round-trips the position, and lock-on holds if and only if the distance from the position to `station` is at most `lockOnHalfWidth` — for both the AM and the FM band.

**Validates: Requirements 3.2, 9.3**

*Test:* `lib/radio/dial.st-p08-stepping.property.test.ts`

### Property 9: Procedural recipes are deterministic and bounded

*For all* presets, seeds and requested durations, `buildRecipe` returns an identical `ProceduralRecipe` on repeat, its `totalMs` equals the requested duration for loop presets, every event lies inside `[0, totalMs]` (`startMs + durationMs + gain.releaseMs <= totalMs`), every gain is in `[0, 1]`, and every event frequency is within an audible range.

**Validates: Requirements 10.2, 10.6**

*Test:* `lib/procedural/build-recipe.st-p09-deterministic-bounded.property.test.ts`

### Property 10: Setup dry-run is inert

*For all* probe results and option combinations with dry-run set (via `argv` or `npm_config_dry_run`), running the setup with an injected `StepRunner` never calls the runner, downloads nothing and writes no file, and the printed plan lists every step in run order.

**Validates: Requirements 11.3, 18.4**

*Test:* `scripts/music-setup.st-p10-dry-run-inert.property.test.ts`

### Property 11: Model licence gate

*For all* non-dry runs without the `--accept-model-licence` acknowledgement (with a fake `StepRunner`), the plan stops before the model steps and no `model:*` download step is ever executed.

**Validates: Requirements 11.4**

*Test:* `scripts/music-setup.st-p11-licence-gate.property.test.ts`

### Property 12: Licence guard rules

*For all* manifests and media lists, the License_Guard fails if and only if a media file lacks an allowed row, a `music` row carries a licence outside the allowed set, a `PDM-1.0` row lacks a `sourceUrl` or a `verification` note, or a generated row claims `CC0-1.0` while the named model's CC0 check is unrecorded (the open item is open).

**Validates: Requirements 12.1, 12.3**

*Test:* `lib/licenses/policy.st-p12-guard-rules.property.test.ts`

### Property 13: Request rules from config

*For all* non-default `RequestRules` and sequences of submissions, the number of accepted submissions per listener within any rolling `windowMs` never exceeds `perListener`, the station-wide count of active requests never exceeds `queueCapacity`, and every request is terminal (`aired` or `rejected`) by `ttlMs` after submission.

**Validates: Requirements 8.1, 8.3**

*Test:* `lib/requests/rules.st-p13-config-bounds.property.test.ts`

## Error Handling

Every failure names where it is caught, what the engine does, and what the listener or author sees. Validation and content errors fail fast before any output; runtime audio errors degrade through the existing legal-fallback chain and never break the `Dead_Air_Bound`; ComfyUI and setup errors stop only what the script itself started.

| Condition | Where detected | Behaviour | User-visible result |
| --- | --- | --- | --- |
| Invalid `StationConfig` | `validateStationConfig` via `createStation` at module load, and at script start (`dj-generate`, `music-generate`, `music-setup`) | Fail fast; return/throw the full `ConfigError` list; produce no page, build or file | Dev server, `next build` and scripts stop and print the Field_Path error list (e.g. `dial.station: 2000 is outside the band [875, 1080].`) |
| Missing or unparsable content file (lines, moderation, playlist, manifest, tune) | Loader cross-file checks in `createStation`/scripts (not the pure validator) | Fail fast with a `ConfigError`-shaped error naming the file and the field | Same error style as config errors, e.g. `segmentTypes[5].linesFile: dj/lines/history-notes.json not found` |
| A station segment kind with no verified lines | `buildSegmentPlan` (a `source: "lines"` kind whose file has no line with both `verifiedBy` and `verifiedOn`) | Omit that segment from the plan; record it in the generation report | No segment airs for that kind; report lists it as skipped; the next legal track plays |
| Web Audio unavailable in the browser, or a recipe render throws | `createProceduralPort` via `onError` → session `markUnavailable(key)` | Mark the `procedural:` key unavailable; fall through the resolver chain (in-block music, idents, beds, then bounded silence) | Existing legal fallback plays; silence never exceeds the `Dead_Air_Bound`; now-playing text stays honest |
| ComfyUI unreachable, no install path configured | `planComfyLifecycle` → `mock-with-hint` | Print how to start ComfyUI; continue on the deterministic mock with one warning; write nothing to ComfyUI | Generation completes on the mock; one `Warning:` line names the unreachable URL |
| ComfyUI unreachable, install path configured | `planComfyLifecycle` → `start-and-stop` via `ComfyProcessPort` | Start ComfyUI, wait for `ready()`, render, then stop only the process the script started (from `finally`, and on SIGINT/SIGTERM) | Generation runs against the started instance; it is stopped afterwards; nothing left running |
| ComfyUI start timeout or crash | `ComfyProcessPort.start` / readiness poll (`/system_stats`, 180 s) | Stop whatever was started; print the `.cache/music/comfyui.log` path; exit 1 with nothing written | Script exits non-zero; log path shown; `public/` and `content/` unchanged |
| ComfyUI reachable but `ready()` fails (nodes or model files missing) | `ComfyUiMusicProvider.ready()` | Stop before rendering; point at `npm run music:setup`; the script it did not start is left running | Script stops with a setup hint; the running ComfyUI is untouched |
| A ComfyUI the script did not start | `planComfyLifecycle` → `use-running` | Render through it; start nothing; never stop it | That ComfyUI keeps running after generation |
| comfy-cli missing, or a setup step fails | `music-setup` `StepRunner` result (non-zero exit) | Stop at that step; print the step id and the fix; mark finished steps skipped on re-run | Setup exits 1, names the failed step; re-running resumes and skips completed steps |
| Model-licence acknowledgement missing | `buildSetupPlan` → `plan.stop` before step 6 | Stop before any model download; print the licence URL and OPEN ITEM 1 | Setup exits 1 with the acknowledgement message; no model file fetched |
| Non-loopback ComfyUI host | `validateStationConfig` (config url) and `createMusicProvider`/`music-setup` (env override) | Config url is a Field_Path error; an env override falls back to the mock with one warning and forces loopback in setup | Author sees the validation error, or one `Warning:` line and mock output |
| Guard failure (license, neutrality, app isolation) | `run-guards.mjs` (`license`, `neutrality`, `apps`) via `npm run guards` and the hooks | Fail `npm run guards`; name the file, the literal or the unlicensed media and the owning app | Check/hook fails with a specific path, e.g. `apps/godwoken-air/public/audio/music/x.wav: no row in apps/godwoken-air/content/licenses.json` |
| Baseline verify failure | `scripts/test-baseline/verify.mjs` | Fail `npm run test:baseline` | Names the missing, skipped or failing test and both its old and mapped new path |

## Testing Strategy

**How the workspace runs tests.** One root `npm test` runs `vitest run` with `test.projects` listing the repo scripts, the `@station/core` package and each app (`apps/*`); every project loads the shared `no-network.setup.ts`, whose global `fetch` throws so no test reaches the network. Property tests use **fast-check** at a minimum of 100 runs each. No test needs Ollama, ComfyUI, a GPU or the network: hardware probes and process control enter only through injected fakes (`SetupProbe`, `StepRunner`, `ComfyProcessPort`), and provider HTTP tests inject their own fetch. `npm run check` = `typecheck && lint && guards && test && test:baseline && build`.

**Baseline_Test_Set.** Before the first migration step, step 0 captures `scripts/test-baseline/baseline.json` (458 `{ file, fullName }` entries from the Vitest JSON reporter, none skipped or todo). Each step that moves tests appends a `{ from, to }` prefix row to `scripts/test-baseline/moves.json`. `npm run test:baseline` (`verify.mjs`) reads the Vitest JSON report, maps each baseline `file` through the moves in order, and requires a passed result with the same `fullName`; a missing, skipped or failing entry fails the check (Req 17.3, 17.4). It also counts duplicate titles per file so `it.each` rows are not lost.

**Re-pointed legacy tests.** Content-bound baseline tests move to the frozen `packages/station-core/src/test/fixtures/legacy-station/` copy of today's content and config (Req 17.5): `dj-content.ts` and the new `radio-content.ts`/`request-content` helpers read the fixture; the scheduler content tests import the fixture JSON; the script tests copy from the fixture and point their `dj-voice.md` line at the fixture's `content/dj/voice-rules.md`; `debug-clock.test.ts` reads the fixture `.env.example`; `catalog.gm-p03`, `brief.test.ts`, `guide.test.ts`, `palette.test.ts` (against the frozen `globals.css`), `copy-validator.p08`, `now-playing-text.test.ts` and `request-slip-controller.test.ts` take their once-literal strings from a context filled from the fixture config, so every assertion stays byte-identical. `catalog.gm-p03` and `music-generate.test.ts` keep `LEGACY_LICENCE_POLICY` as the default, so they run unchanged.

**New unit and example tests.**

- **Tier 1 selection** (`selectMusicTier`, Req 18.3): omitted tier → `bundled` (generation `none`); explicit `bundled`/`generated`; `MUSIC_PROVIDER=mock` under `generated` → `mock`; an invalid `MUSIC_PROVIDER` value → `comfyui` with one warning; an input that skipped the validator → `bundled` with one warning. Each asserts the `reasons` line.
- **`music:setup` dry-run** (Req 18.3, 18.4): plan text for an NVIDIA probe and a CPU probe; dry-run requested via `argv` and via `npm_config_dry_run`; zero `StepRunner` calls and no writes; the acknowledgement message when the licence flag is absent. Property 10 and Property 11 cover the universal cases; these pin the exact plan text.
- **ComfyUI lifecycle** (`planComfyLifecycle` + a fake `ComfyProcessPort`, never a real process): one case per decision-table row (`use-running`, `start-and-stop`, `mock-with-hint`, `none`), plus the no-cloud-verb assertion on the plan.
- **Shipped configs**: both `apps/*/station.config.ts` validate and load, and every theme of each passes the `contrastRatio` ≥ 4.5:1 (text/mutedText) and ≥ 3:1 (accent/outline) check (Req 9.2).
- **Two-station distinctness** (`scripts/stations/distinct.test.ts`, Req 16.4): fails if the two configs share a theme palette, the persona id/display-name set, the Block_Grid, or the brief-style set.
- **Guards**: the `neutrality` (Core_Neutrality_Guard) and `apps` (app isolation) modes; the `LICENCE_POLICY` ⇔ `guards.mjs` equality test; the per-app `station.literals.json` drift test; `checkUiProviderImports`/`checkRequestApiImports` reaching `apps/*` and forbidding `@station/core/scripts/*`, `@station/core/test/*` and `node:child_process` in app runtime files; `guard-reach.test.ts`.
- **Credit line**: `generatedMusicCredit` on both shipped configs makes no CC0 or public-domain claim while OPEN ITEM 1 is open (Req 12.4).
- **Baseline verify** itself: `verify.mjs` with fake Vitest reports (all-pass, one missing, one skipped, one renamed) returns the right exit code.

**Requirement coverage.**

| Req | Covered by |
| --- | --- |
| 1 Workspace layout & scripts | `guard-reach.test.ts`, `apps` isolation guard, per-member build gates (integration/smoke) + review checklist |
| 2 Station-neutral core | `neutrality` guard + per-app literals-drift test (integration) + review |
| 3 Config schema | Properties 1, 2, 8, 13 + schema example tests |
| 4 Validation | Properties 1, 2 |
| 5 Block grid | Properties 3, 4, 5 |
| 6 Segment types | Property 7 + segment-plan example tests |
| 7 Personas & voice rules | Property 6 + persona merge/`checkPersonas` example tests |
| 8 Request rules | Property 13 + request-rules example tests |
| 9 UI skin & copy | Properties 6, 8 + contrast example tests + skin snapshot (9.1, 9.4, 9.6 by review/snapshot) |
| 10 Music tiers | Property 9 + tier-selection unit tests + lifecycle example tests |
| 11 One-command setup | Properties 10, 11 + dry-run plan-text tests |
| 12 Licensing & disclosure | Property 12 + credit-line test + licensing-steering review (12.2) |
| 13 Static deployment | Build gates + UI/request import guards (integration/smoke) |
| 14 Godwoken Air station | Shipped-config validate/contrast + no-spooky copy tests (example) + review |
| 15 Kiro Community Radio | Shipped-config validate + Kiro-plain-text / disclaimer / no-call-letters tests (example) + review |
| 16 Two distinct stations | Distinctness test (16.4); 16.1–16.3 by review of the comparison table |
| 17 Migration safety | `test:baseline` + per-step build gates (integration/smoke) |
| 18 Testing & safety | Properties 1, 2, 4, 9, 10, 11 + the no-network setup |
| 19 Documentation | Review checklist (README, guide, steering, one usage-log row) |

Documentation and steering requirements (Req 1 layout prose, 12.2, 16.1–16.3, 19.1–19.4) are covered by review checklists rather than automated tests, because they assert prose and repository shape, not input-varying logic.

## Open items

Each must be resolved before the work it blocks ships; until then the stated fallback holds.

1. **MiniMax-Music3 weights licence.** Verify that the weights licence allows the Music_Setup_Script to download the files automatically and allows using generated tracks in a published CC0 or open-source project, and reconcile the Comfy-Org repackage (tagged `apache-2.0` on Hugging Face, which redistributes MiniMax's weights) with MiniMax's own repository `LICENSE`, which governs. *Blocked until closed:* Tier 2 as a default, and any CC0 claim on generated tracks. Fallback: Tier 1 stays the default and generated rows carry `LicenseRef-MiniMax-Music3-Community` with `cc0Verified: false`, which the guard enforces.
2. **Pure static export.** Decide whether each app can ship as a pure `output: "export"` bundle or must keep the `/api/time` and `/api/requests/*` route handlers. *Blocked until closed:* a no-route-handler static target. Fallback: the design assumes the route handlers remain (Req 13.3), with the `Date`-header clock and the request-slip network notice on a static-only host.
3. **Godwoken Air call sign `W9XGA`.** Check it against real US call signs (FCC broadcast, experimental and amateur records and lists of 1930s experimental stations) before launch. Note from review: the modern system would not currently issue it — [47 CFR 2.303](https://www.govinfo.gov/content/pkg/CFR-2020-title47-vol1/pdf/CFR-2020-title47-vol1-sec2-303.pdf) bars the letter "X" immediately after the digit for amateur calls, and modern experimental calls use a two-letter prefix (for example `WA2XAA`), so a single-letter-prefix `W9X…` is a 1930s experimental style the current system does not assign (content rephrased for licensing compliance). *Blocked until closed:* launch. Fallback: it is treated as fictional and disclosed as such in site copy.
4. **"Kiro Community Radio" naming.** Resolve the similarity to the real KIRO Seattle radio and TV stations (KIRO-FM at 97.3 MHz), the exact affiliation-disclaimer wording, and the plain-text-only use of "Kiro". *Blocked until closed:* publishing the second station publicly. Fallback: the site always shows the full name with the unofficial-station disclaimer, never writes KIRO as call letters, adds no Kiro logo or brand asset, uses no Seattle reference and keeps the dial off 97.3 (station at an even tenth, 104.2 MHz).
5. **comfy-cli specifics.** Confirm the exact Hugging Face download URLs for the three model files and the real `COMFY_WHERE`/`--where local` behaviour of the pinned `COMFY_CLI_VERSION`. *Blocked until closed:* a non-dry `music:setup` run. Fallback: `--dry-run` only; the plan prints the intended URLs and local-routing env and runs nothing.
6. **Tier 1 tracks for both stations.** Source the actual bundled tracks — public-domain hymn recordings and period instrumentals for Godwoken Air, CC0 lofi for Kiro Community Radio — each with a verified licence row. *Blocked until closed:* real audio in the playlists. Fallback: placeholder tones with `placeholder: true` rows whose notes name what to source.
7. **TTS voice licences.** Review each Piper/Workers-AI voice model card for public-use and likeness terms. *Blocked until closed:* pre-generated DJ audio files. Fallback: both voices stay `publicUseAllowed: false`, so DJ copy airs as stored text through browser `speechSynthesis` (then a legal ident or bounded silence), and `public/audio/dj/` stays empty.
8. **Public-domain verification for hymn tunes and recordings.** Define and run the process that records, per `PDM-1.0` row, that the composition was first published before the US public-domain cut-off and that the recording or arrangement is CC0 or station-made. *Blocked until closed:* any `PDM-1.0` row airing. Fallback: procedural renderings from owner-transcribed melodies with CC0 rows, and placeholder tones for recordings.
9. **UTC-only grid.** The Station_Clock and Block_Grid are UTC-only; local-time or per-listener time-zone scheduling is out of scope. *Blocked until closed:* any time-zone feature. Fallback: grids are authored in UTC `HH:MM` with EST annotations in the docs.
10. **PostTaskExec hook timeout.** The "Full check after spec task" hook timeout rises to 600 s because `check` now builds one app, then two, and verifies the baseline; confirm it fits the dev PC and raise it (not drop a stage) if the full check outgrows it. *Blocked until closed:* reliable on-task hook runs. Fallback: run `npm run check` by hand when the hook times out.
11. **Found while writing.** (a) The root Vitest config must switch from today's single-project `include` to `test.projects` (Vitest ^5.1.2) so every member's tests and the shared no-network setup run under one `npm test`; verify no project is left out of `test:baseline`'s source report. (b) The Core_Neutrality_Guard matches literals under 6 characters with exact case on word boundaries; confirm `stationLiterals(config)` emits every short station-specific token that could leak into core (short persona ids and display names) so the guard neither misses a leak nor trips on a common English word.
