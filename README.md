# Godwoken Air

A 24/7 web radio station that brings classic broadcast radio back to life — AI DJs, listener requests, and late-night shows, heard through a retro radio in the browser.

Built with [Kiro](https://kiro.dev) for [Kiroween 2026](https://kiroween.devpost.com/), category **Resurrection**.

## Status

Planning and specs first. The working app, public URL, and demo video will be linked here before submission (target: 3 Dec 2026; hard deadline 5 Dec 2026, 00:00 Kyiv / 4 Dec 2026, 2:00 PM PT).

## Links (fill in)

- Live app:
- Demo video (YouTube, < 3 minutes):
- Devpost submission:
- How Kiro was used: see `docs/04-KIRO-USAGE-LOG.md` (draft) and the final write-up on Devpost

## Docs

- `docs/00-PLAN.md` — week-by-week plan and eligibility checklist
- `docs/01-IDEA.md` — pitch, MVP, proposed stack
- `docs/02-KIRO-SPEC-PROMPTS.md` — prompts for Kiro Spec mode (Kiro generates the specs)
- `docs/03-STEERING-HOOKS-MCP.md` — steering, hooks, MCP, PBT, demo notes
- `docs/04-KIRO-USAGE-LOG.md` — fill this in as you build

## Audio content: placeholders now, real CC0 tracks later

The broadcast engine runs end to end on **placeholder audio**. Nothing in `public/audio/` is a real song yet.

- `packages/station-core/scripts/generate-placeholder-audio.mjs` writes soft sine-tone WAV files (8 kHz, 8-bit, mono, about 1.7 MB in total) from the tone list in `content/music/placeholders.json`. The tones are original to this project and dedicated CC0. Re-run with `node packages/station-core/scripts/generate-placeholder-audio.mjs --station .`.
- Every placeholder has a row in `content/licenses.json` with `"placeholder": true`. Titles read "Placeholder Tone, …" so no one mistakes them for real tracks.
- `content/dj-segments/manifest.json` has three text-only placeholder DJ segments (no audio yet). The client reads them with browser speech synthesis until the DJ + TTS spec produces real audio.

To replace the placeholders before launch, add these real CC0 files:

| Slot | What to find | How many |
| --- | --- | --- |
| Evening music (`blockId: evening`) | Warm, mellow instrumentals: lounge, soft jazz, lo-fi, light piano. 2 to 6 minutes each. | 15 to 25 |
| Late-night music (`blockId: late-night`) | Quiet ambient, drones, slow piano, music-box textures. Uncanny but calm. | 8 to 12 |
| Station idents | Short chimes or tones, 3 to 6 seconds. One per block. | 2 |
| Beds | Quiet pads or room tone, 10 to 30 seconds, to fill gaps. One or two per block. | 2 to 4 |

Where to look (filter for CC0 / public domain, then check the license on each track's own page):

- Free Music Archive, filtered to the CC0 license
- FreePD.com (public domain music)
- OpenGameArt.org, filtered to CC0
- Freesound.org, filtered to CC0 (good for idents and beds)

Do not use CC-BY, NC/ND, "royalty-free", Pixabay-license or "free for personal use" tracks. For each file:

1. Put it under `public/audio/music/` or `public/audio/idents/`.
2. Add a `content/licenses.json` row with `license: "CC0-1.0"`, a `sourceUrl` to the page that states the CC0 dedication, and `allowed: true` (see `.kiro/steering/licensing.md`).
3. Add it to `content/schedule/playlist.json` (music) or a block's `beds` in `content/schedule/block-config.json`, with the measured `durationMs`.
4. Remove the matching placeholder file, its manifest row and its playlist entry. `npm run guards` must stay green.

## Generated music (`npm run music:generate`)

The station can also make its own instrumentals on this PC. For each planned track the LLM writes a brief (title, mood, tempo, instruments), MiniMax-Music3 renders it on a local ComfyUI, and the track joins the catalog as "Godwoken Air House Band", dedicated CC0 by the project. `npm run dj:generate` then writes an intro for each track in its host's voice, and the schedule plays that intro only right before its own track. No key, account or paid service is involved. Spec: `.kiro/specs/generated-music/`.

You need a ComfyUI build with the MiniMax-Music3 nodes (0.45.3 was used) and the three Comfy-Org model files: `diffusion_models/minimax_music3_dit_fp16.safetensors`, `text_encoders/minimax_music3_text_encoder_pruned_int8_convrot.safetensors`, `vae/minimax_music3_dav.safetensors`. The script checks the nodes and files before it renders.

```
# 1. Start ComfyUI and leave it running (portable build: run_nvidia_gpu.bat)
# 2. .env.local: MUSIC_PROVIDER=comfyui, and LLM_PROVIDER=ollama for the briefs
npm run music:generate --briefs-only            # optional: see the planned titles first
npm run music:generate --replace-placeholders   # 8 evening + 6 late-night tracks
npm run dj:generate                             # intros for the new tracks
npm run check
```

These are PowerShell forms: PowerShell drops the `--` in `npm run x -- --flag`, so pass flags as `--flag` or `--name=value` right after the script name (the script reads both, and `-- --flag` still works in other shells).

| Flag | Default | Effect |
| --- | --- | --- |
| `--evening=N`, `--late-night=N` | 8, 6 | Tracks per block (0 to 40). |
| `--seconds=N` | 90 | Requested length (30 to 300). The model may end a track earlier. |
| `--seed=x` | `godwoken` | Seed for the track seeds and the briefs. |
| `--briefs-only` | off | Save the briefs to `.cache/music/briefs.json` and stop. |
| `--new-briefs` | off | Discard the saved briefs and ask the LLM again. |
| `--replace-placeholders` | off | Remove the placeholder music (file, licence row, playlist entry) of every block that got generated music. Idents and beds stay. |

It writes `public/audio/music/gen-<block>-NN.mp3`, one `CC0-1.0` row per file in `content/licenses.json` (`generator: "comfyui:minimax-music3"`, notes saying it is machine-generated), playlist entries with the measured length, `content/music/tracks.json` (brief, seed and caption per track) and `content/music/generation-report.json`.

On an RTX 4060 (8 GB) one 90-second track takes 15 to 17 minutes, so the default 14 tracks take about 4 hours. Progress is cached in `.cache/music/` (gitignored): stop the run at any time and the same command resumes without rendering finished tracks again. Nothing under `public/` or `content/` changes until every track was tried. A track that fails, or measures under 20 seconds or over 6 minutes, is skipped and listed in the report; an earlier render of it is kept. ComfyUI also keeps its own copy of each render in `ComfyUI/output/godwoken-air/`.

| Variable | Default | Purpose |
| --- | --- | --- |
| `MUSIC_PROVIDER` | `mock` | `comfyui` renders on ComfyUI. `mock` writes short synthetic chord WAVs, for tests and machines without a GPU. |
| `COMFYUI_HOST` | empty = `http://127.0.0.1:8188` | ComfyUI address. Only `localhost`, `127.x.x.x` and `::1` are accepted. |

With the mock LLM (or when the LLM's reply is invalid twice) the brief comes from a fixed word bank. While generated music is in the catalog, the radio shows: "The music on Godwoken Air is machine-generated by the station with MiniMax-Music3 and dedicated to the public domain (CC0)." The MiniMax-Music3 licence asks for the model name in the UI and for machine-generated content to be disclosed. MiniMax does not publish what music the model was trained on; see `.kiro/steering/licensing.md`.

## AI DJ segments (`npm run dj:generate`)

DJ copy and speech are made ahead of time, never per listener. Run:

```
npm run dj:generate            # default seed "godwoken"
npm run dj:generate -- --seed x
```

It reads the station config `station.config.ts` (hosts, their character, style rules and voices; it stops before any provider call when the config or a file it names is broken), `content/personas/*.json` (fallback lines, request-read templates), `content/personas/banned-terms.json`, `content/personas/voices.json`, the station's voice rules in `content/dj/voice-rules.md` and the schedule content, then writes `content/dj-segments/manifest.json`, `content/dj-segments/scripts/*.json` and `content/dj-segments/generation-report.json`. Generated audio goes to `public/audio/dj/` with a matching `dj` row in `content/licenses.json`. Every line is checked before it is voiced: no invented titles, no ads or brands, no links or markup, and a length between 8 and 45 seconds. Rejected copy falls back to the persona's own fallback line.

**No key is needed.** With nothing set, a deterministic mock writes the copy and the segments stay text-only; the browser reads them with `speechSynthesis`. Optional free-tier keys, all in `.env.example` (copy to `.env.local`, never commit):

| Purpose | Variables |
| --- | --- |
| Choose the LLM | `LLM_PROVIDER` = `mock` \| `cloudflare` \| `groq` \| `gemini` \| `ollama` |
| Cloudflare Workers AI (LLM and TTS) | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_LLM_MODEL`, `CLOUDFLARE_TTS_MODEL` |
| Groq | `GROQ_API_KEY`, `GROQ_MODEL` |
| Gemini | `GEMINI_API_KEY`, `GEMINI_MODEL` |
| Local Ollama (no key) | `OLLAMA_HOST` (empty = `http://127.0.0.1:11434`, loopback only), `OLLAMA_MODEL` (`auto` or a model name) |
| Choose the TTS | `TTS_PROVIDER` = `mock` \| `cloudflare` \| `piper` |
| Local Piper | `PIPER_BIN`, `PIPER_VOICE_MODEL` (paths to the binary and the `.onnx` voice) |

### Local models with Ollama

With `LLM_PROVIDER=ollama` the DJ copy is written by a model on your own machine and no text leaves it. Run `npm run ollama:setup` once: it reads total RAM, the GPU's VRAM (`nvidia-smi`) or Apple unified memory, lists the models installed in Ollama, and picks the largest text model that fits (85% of VRAM minus 512 MiB on a GPU, at most 6 GiB on CPU only). Cloud, embedding and abliterated/uncensored models are skipped. If nothing installed fits it recommends a Qwen3 size (Apache-2.0); `npm run ollama:setup -- --pull` downloads it. `npm run dj:generate` makes the same choice at start when `OLLAMA_MODEL` is `auto`. If Ollama is not running or the model is missing, generation continues on the mock with one warning. Speech still comes from Piper or the mock; Ollama does not do TTS.

A missing key or binary falls back to the mock with a warning. Speech is only synthesized with voices that have `publicUseAllowed: true` in `content/personas/voices.json`; both listed voices are `false` until their model cards are reviewed, so real TTS output stays text-only until then.

## Listener requests (`/api/requests`)

The request line runs on the server with no paid service, no LLM and no TTS call: moderation is rule-based (`content/requests/moderation.json` plus `content/personas/banned-terms.json`) and the host's read is filled from the persona's request-read templates. Every request ends `aired` or `rejected` with a fixed reason within 30 minutes.

| Route | What it does |
| --- | --- |
| `POST /api/requests` | Submit `{ trackFile, displayName, dedication?, listenerToken }` (at most 2048 bytes). Returns `{ requestId, status }` or a reject code and text. |
| `GET /api/requests/:id` | Status of your request; send the same token in the `x-listener-token` header. |
| `GET /api/requests/air-log` | The shared Air_Log every client applies to the base Schedule, plus server time. |
| `GET /api/requests/catalog` | Requestable CC0 tracks for the request slip. |

**No key is needed.** Two optional server-only variables, both in `.env.example`:

| Variable | Default | Purpose |
| --- | --- | --- |
| `REQUESTS_HASH_SALT` | unset | Salt for the keyed hashes of listener tokens and network addresses. Unset: a random salt per process with a warning, so rate limits reset on restart. Set a long random value in production. |
| `REQUEST_STORE` | `memory` | Request storage. Only the in-memory store exists until the host is chosen; any other value falls back to it with a warning. |

## The radio (`/`)

The page is a haunted valve radio. Press **Tune in** and the station plays from the shared clock, already in progress. Turn the dial (drag, or arrow keys / Page Up / Page Down / Home / End) and you get generated static off 96.6 MHz. The lamp lights only while station audio is really audible. During the late-night block the cabinet turns cold and shows the late-night show label. Wisp, a small ghost, walks first-time listeners through Tune in, the dial and the request slip, and failures show short spooky messages that still say what happened.

- UI decisions (dial, lamp, now-playing text, theme, guide, messages, request slip) are pure TypeScript in `packages/station-core/src/lib/radio`, with fast-check properties next to each module.
- `packages/station-core/src/components/radio/station-session.ts` drives audio through injected ports, so it is tested in Node. Only `browser-ports.ts` touches `<audio>`, Web Audio, `speechSynthesis`, `localStorage` and `crypto`. The app hands the radio its content from the client entry `app/station-radio.tsx`.
- No media file is added: static and the 100 ms priming blip are generated in the browser.

**No key is needed.** The radio uses one existing, non-secret flag:

| Variable | Default | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_DEBUG_CLOCK` | `false` | `true` only in preview builds: shows a "Preview clock" control that jumps to 30 s before the late-night show, for the demo. |

## License

Recommended: **MIT**. Add a `LICENSE` file with GitHub’s “Add a license” / About-section flow so the open-source license is detectable and visible at the top of the repository page. Kiroween requires a public GitHub repo with an open-source license visible in About, and a `/.kiro` directory at the repo root that is **not** gitignored.

Until `LICENSE` is added, this placeholder README is not itself a license grant.
