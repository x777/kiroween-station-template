# Design Document: Generated music

## Overview

```
npm run music:generate --evening=8 --late-night=6 --seconds=90 [--briefs-only] [--replace-placeholders]
  scripts/music-generate.ts                     I/O: env, content, Render_Cache, commit
    planTracks()            src/lib/music/brief.ts        Track_Slots gen-<block>-NN, seeds
    prepareBriefs()         src/lib/music/generate.ts     LLM complete() -> parseBrief -> briefViolations, else templateBrief
    renderTracks()          src/lib/music/generate.ts     musicCaption + instrumentalLyrics -> MusicProvider -> measure
      ComfyUiMusicProvider  src/lib/providers/music/      POST /prompt, poll /history, GET /view (loopback only)
    mergeGeneratedMusic()   src/lib/music/catalog.ts      licence rows, playlist entries, tracks.json, files to delete

npm run dj:generate
  buildSegmentPlan({ ..., tracks })  one Track_Intro per catalog track (trackFile, trackNote, mentions)
  runGeneration()                    unchanged rules; writes trackFile on rows and scripts

buildSchedule()      Track_Intro only as a mid-block DJ slot followed by its own track (introFor)
selectRequests()     skips the music item right after a DJ item with introFor
RadioApp             shows generatedMusicCredit(manifest)
```

## Model choice

The developer PC (RTX 4060, 8 GB) already holds MiniMax-Music3 in ComfyUI format, so the first provider renders through the installed ComfyUI (0.45) with the official text-to-music graph. Findings from probe runs on that PC: 30 s of audio took 7.6 min and 90 s took 13 min (the 8B text encoder does not fit in 8 GB and is offloaded); output is 44.1 kHz stereo MP3; the model may end a track earlier than asked (90 s asked, 49 s returned).

Licence terms that shape the design (MiniMax-Music3 Community License): free use including commercial below USD 20 M yearly revenue; a commercial product must show "MiniMax-Music3"; the Acceptable Use Policy requires public machine-generated content to be clearly disclosed. MiniMax does not publish what music the model was trained on; this risk is stated in the licensing steering and to the owner. The MusicProvider interface keeps other local models (for example ACE-Step or Stable Audio) a one-file change.

## Modules

### `src/lib/music` (pure)

- `constants.ts`: `HOUSE_BAND`, `CC0_DEED_URL`, `MUSIC_MIN_MS = 20 000`, `MUSIC_MAX_MS = 360 000`, `DEFAULT_TRACK_SECONDS = 90`, `DEFAULT_TRACK_COUNTS = { evening: 8, late-night: 6 }`, tempo ranges per block (evening 70–100, late-night 52–76), `BRIEF_ATTEMPTS = 2`.
- `brief.ts`: `planTracks`, `briefRequest` (JSON-only reply, block style, host tone, tempo range, per-slot `slotHints`, used titles and title words), `parseBrief` (first `{...}` in the reply, string or array instruments, numeric strings, title case), `briefViolations` (Req 1.4), `templateBrief` (seeded word bank, unique), `resolveBrief`.
- `caption.ts`: `musicCaption` (Global Metadata / Vocal Details: none / Arrangement, as MiniMax documents) and `instrumentalLyrics` (3–12 bare section tags).
- `catalog.ts`: `mergeGeneratedMusic` (Req 3.1, 3.2, 3.4), `licenseRowFor`, `parseMusicCatalog`, `serializeMusicCatalog`, `isGeneratedFile`, `MODEL_DISPLAY`.
- `generate.ts`: `prepareBriefs` (reserves titles of music not replaced, reuses still-valid cached briefs) and `renderTracks` (render, measure, bounds, merge, report).
- `credits.ts`: `generatedMusicCredit(manifest)`.

### `src/lib/providers/music`

- `types.ts`: `MusicProvider { name, model, generate(request, signal) }`, `MusicRequest { caption, lyrics, durationSec, seed }`.
- `comfyui.ts`: `parseLocalUrl`, `minimaxGraph` (UNETLoader, CLIPLoader `minimax`, VAELoader, MiniMaxMusic3TextEncode, ConditioningZeroOut, EmptyMiniMaxMusic3LatentAudio, KSampler euler/simple 30 steps cfg 1.7, VAEDecodeAudioTiled, SaveAudioMP3 128k), `ComfyUiMusicProvider` with `ready()` and a timeout of `max(20 min, 30 s per requested second)`; on timeout it calls `/interrupt`.
- `mock.ts`: seeded soft chords, 8 kHz 8-bit mono WAV, at most 120 s.
- `factory.ts`: `MUSIC_PROVIDER` = `comfyui` | `mock`; `COMFYUI_HOST` empty means `http://127.0.0.1:8188`; anything invalid falls back to the mock with one warning.

### LLM `complete`

`LlmProvider.complete?(request: TextRequest)`, where `TextRequest = { system, user, maxTokens }`. Ollama and the three network providers implement it by sharing the chat request they already build; `generate` now calls the same path. The mock has no `complete`, so mock runs use Template_Briefs.

### Script `scripts/music-generate.ts`

Flags are read as `--name value`, `--name=value`, or from `npm_config_<name>` (PowerShell drops `--` in `npm run x -- ...`). Order: read content, choose providers, prepare briefs, save `.cache/music/briefs.json`, stop if `--briefs-only`, check `ready()`, render through a caching wrapper (`.cache/music/audio/<sha256-of-request>.<ext>`), then write audio, `content/licenses.json`, `content/schedule/playlist.json`, `content/music/tracks.json`, `content/music/generation-report.json`, and delete replaced files. Exit 1 when nothing was written.

### Track intros (ai-dj-tts extension)

- `SegmentPlanItem.trackFile`, `SegmentPlanItem.trackNote`, `CopyPrompt.trackNote`, `SegmentRow.trackFile`, `SegmentScript.trackFile`.
- `buildSegmentPlan({ ..., tracks })` appends, per catalog track sorted by id, an intro `"<personaId>-intro-<trackId>"` with `allowedMentions = mentionsFor([catalog track])` and `trackNote = "<title>" by <artist>: <mood>, about <bpm> BPM, with <instruments>`.
- `renderPrompt` adds one line with the note and asks to introduce the song by name.
- Both manifest parsers keep `trackFile`.

### Scheduler (broadcast-engine extension)

`blockRuntime` splits valid segments into generic ones and Track_Intros whose `trackFile` is approved music of the block. At a mid-block DJ slot the candidate pool is the generic segments plus the Track_Intros whose track fits right after them; when there are none, the pool is exactly the old one, so the random draws and the schedule are unchanged (Req 5.3). A chosen Track_Intro is pushed with `introFor` and followed by its track. `ScheduleItem.introFor` round-trips through the schedule codec.

### Request_Selector (listener-requests extension)

A music slot whose previous item is a DJ item with `introFor` is not eligible.

## Correctness properties

Each property is one fast-check test with 100 runs, file `*.gm-pNN-*.property.test.ts`, tagged `// Feature: generated-music, Property N: <title>`.

### Property 1: Every planned track gets a valid, unique brief
*For any* plan, LLM reply sequence (valid, fenced, junk, banned, duplicate, failing) and existing catalog titles, `prepareBriefs` returns one brief per slot in slot order, each passing an independent oracle of Req 1.4, with titles unique against each other and the existing music; without `complete` all briefs are templates; a valid, unused first reply is kept. **Validates: Requirements 1.2 to 1.5**

### Property 2: The music model is only ever asked for instrumentals
*For any* brief and duration, the caption forbids vocals and contains tempo, mood and every instrument but not the title; the lyrics are 3 to 12 bare section tags from `[Intro]` to `[Outro]`. **Validates: Requirements 2.1, 2.2**

### Property 3: Every written track is licensed, listed once and placed in its block
*For any* existing catalog, licences, playlist and produced tracks, after the merge each produced file has exactly one allowed CC0 music row with its generator and one playlist entry in its block with its duration; only replaced renders and (with the flag) placeholder music of blocks with generated music are removed; other tracks, hand-added music and placeholder idents remain; the licence guard accepts the result. **Validates: Requirements 3.1, 3.2, 3.4**

### Property 4: Only measured audio inside the bounds is ever written
*For any* provider behaviour (WAV around both bounds, errors, garbage, throws), each produced track is staged once, its staged bytes measure to its duration within `[MUSIC_MIN_MS, MUSIC_MAX_MS]`, and a slot is written exactly when its audio is measurable and in bounds. **Validates: Requirements 2.3, 2.4**

### Property 5: The music server is only ever this machine
*For any* host, `parseLocalUrl` accepts exactly localhost, 127.0.0.0/8 and ::1, drops paths, refuses credentials and fills the default port. **Validates: Requirement 2.5**

### Property 6: A track intro always leads straight into its own track
*For any* schedule inputs with Track_Intros for approved tracks plus stale ones, every DJ item with `introFor` is followed by music with that file in the same block, no Track_Intro is used generically, stale intros never air, and adding only stale intros leaves the schedule unchanged. **Validates: Requirements 5.1 to 5.3**

### Property 7: A request never takes the slot of an announced track
*For any* base schedule with DJ items marked `introFor` and any minimum track gap including 0, no assignment targets the music item right after such a DJ item. **Validates: Requirement 6.1**

### Property 8: Every catalog track gets exactly one intro from its block's host
*For any* catalog, personas, block config and generated tracks, the plan keeps the generic items as a prefix and adds exactly one intro per eligible track, by the block's persona, mentioning only its title and artist, with a note whose text appears in the rendered prompt. **Validates: Requirements 4.1 to 4.3**

## Error handling

| Situation | Handling |
|---|---|
| LLM missing, failing or invalid twice | Template_Brief, codes in the report |
| ComfyUI not reachable or model files missing | Stop before rendering with the reason; briefs stay saved |
| Render error, timeout, unmeasurable or out-of-bounds audio | No file for that track, outcome in the report; earlier render kept |
| Every render failed | Exit 1, licence rows and playlist unchanged |
| Interrupted run | Nothing under `public/` or `content/` changed; rerun resumes from the cache |
| Track intro whose track was removed | Ignored by the scheduler |

## Testing strategy

Property tests 1 to 8 above; example tests for the ComfyUI client (graph, polling, download, errors, timeout and `/interrupt`, `ready()`), the factory and mock, briefs (parsing, rejections, template determinism, prompt content), the credit line, `complete` for Ollama and the network providers, the manifest and schedule fields; an integration test of `music:generate` on a temp copy (write, resume from cache, `--briefs-only`, `--replace-placeholders`, all renders failing). All run in Node with no network.
