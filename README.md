# Station template

A template for small 24/7 web radio stations: one shared core, one config file per station. Every listener hears the same programme at the same moment, hosts speak between the tracks, and a request line reads letters on air. It runs without a streaming server, a paid service or a key.

Two stations are built from it, in two folders, on the same unchanged core:

| | Godwoken Air | Kiro Community Radio |
| --- | --- | --- |
| Folder | `apps/godwoken-air` | `apps/kiro-community-radio` |
| What it is | A 1930s American AM station for All Hallows' Eve and All Saints' Day | An unofficial lofi and focus station for the Kiro.dev developer community |
| Look | Walnut tube radio, 1110 kc on an AM dial, tube glow, soft crackle | Clean terminal window, 104.2 MHz on an FM dial, light by day and dark at night |
| Hosts | Clement Hale, Ruth Ellery, Amos Whitlock: courteous period announcers | Remy Lark by day, Theo Quill by night: brief and practical |
| Schedule | Five blocks, from a morning hymnal to a candlelit vigil | Six blocks, from a morning standup to a night build |
| Music | Generated instrumentals (MiniMax-Music3), plus public-domain hymn tunes the browser plays | Generated lofi and ambient tracks (MiniMax-Music3), plus chord loops the browser plays |
| Says on air | Letters, and history notes the owner has checked | Requests, plus tips and shout-outs the owner has checked |

An entry for [Kiroween 2026](https://kiroween.devpost.com/), category **Skeleton Crew**. The plan is in Kiro specs, steering and hooks under `.kiro/`; how Kiro was used is logged in `docs/04-KIRO-USAGE-LOG.md`.

## Links

- Godwoken Air: https://godwoken-air.vercel.app
- Kiro Community Radio: https://kiro-community-radio.vercel.app
- Source: https://github.com/x777/kiroween-station-template
- [Demo video (2:38)](https://www.youtube.com/watch?v=9nP0jwKfaQo)
- [Devpost submission](https://devpost.com/software/godwoken-air)

## Run it

You need Node 20.9 or newer.

```
npm install
npm run dev -w apps/godwoken-air
npm run dev -w apps/kiro-community-radio
```

Open the page, press **Tune in**, and you join the programme already in progress.

To make a third station, copy an app folder and edit its config: see [docs/05-MAKE-YOUR-OWN-STATION.md](docs/05-MAKE-YOUR-OWN-STATION.md).

## How it is laid out

```
packages/station-core/   the shared core: clock, scheduler, DJ, requests, music, radio UI. It names no station.
apps/<station>/
  station.config.ts      everything specific to the station: hosts, schedule, dial, palette, words, limits
  content/               its prose and data: host lines, voice rules, playlist, licences, DJ segments
  public/audio/          its media files
  app/skin.css           its look
scripts/                 repository checks (guards, baseline tests)
.kiro/                   specs, steering and hooks
```

A mistake in a config stops the dev server and the build, and names the field: `blocks[2].start: "24:00" is not a valid HH:MM UTC time.`

## Commands

| Run in the repo root | What it does |
| --- | --- |
| `npm run check` | Types, lint, guards, tests and the production build of every app |
| `npm run guards` | Licences, purity rules, a core that names no station, apps that stay apart |
| `npm test`, `npm run test:baseline` | All tests; then proof that the 458 tests from before the template still pass |
| `npm run station:literals` | Update `station.literals.json` after you change a station's name, hosts or frequency |
| `npm run ollama:setup` | Pick a local text model for this PC |
| `npm run music:setup` | Install ComfyUI and the music model on this PC; `--dry-run` only prints the plan |

| Run for one station, with `-w apps/<station>` | What it does |
| --- | --- |
| `npm run dev`, `build`, `start`, `test` | The usual Next.js and Vitest commands |
| `npm run generate` | Write the hosts' segments (text, and speech when a voice is set up) |
| `npm run generate:music` | Render music, for a station on the `generated` tier |

PowerShell drops the `--` in `npm run x -- --flag`. The scripts also read flags the way npm passes them on, so `npm run music:setup -- --dry-run` and `npm run music:setup --dry-run` both work. Write values as `--name=value`.

## Music

`music.tier` in the config decides where music comes from. Listeners never need more than a browser.

1. **`bundled` (the default).** Tracks in `public/audio/music/`, plus beds and short stingers the browser plays itself from note data, with no media file. Godwoken Air's beds are OLD HUNDREDTH, LASST UNS ERFREUEN and the opening of ST. ANNE.
2. **`generated`.** `npm run generate:music` writes a brief per track and renders an instrumental with MiniMax-Music3 on a ComfyUI on this machine. A track takes about 15 minutes on an 8 GB GPU, and an interrupted run resumes.
   - A ComfyUI that is already running is used, and left running.
   - Otherwise the command starts the one in `COMFYUI_INSTALL_PATH` (`.env.local` in the repo root) and stops it when it is done.
   - With neither, it says how to start ComfyUI and renders soft test chords for the tracks that are still missing.
   - The address is `COMFYUI_HOST` in `.env.local`, else `music.comfyui.url`, else `http://127.0.0.1:8188`. It must be on this machine.

**No ComfyUI yet?** `npm run music:setup` installs it and the three model files (14.3 GB) into the gitignored `.tools/` folder. Run it with `--dry-run` first to see every step. The model files download only with `--accept-model-licence`: read [the licence](https://huggingface.co/MiniMaxAI/MiniMax-Music3/blob/main/LICENSE) before you use it. So far only the dry run has been tested.

**Both shipped stations use the `generated` tier:** 10 tracks on Godwoken Air and 9 on Kiro Community Radio, made with MiniMax-Music3 on a local ComfyUI. Each page shows a credit that names MiniMax-Music3 and says the music is machine-generated. The licence rows use `LicenseRef-MiniMax-Music3-Community`, and the tracks are not claimed as CC0.

To add a track of your own, add the file, its licence row and its playlist entry with the measured length. Music must be one of:

- CC0.
- Verified public domain (`PDM-1.0`, with a `sourceUrl` and a `verification` note).
- Generated, under its model's own licence (`.kiro/steering/licensing.md`).

`npm run guards` fails on anything else.

## Hosts and segments

`npm run generate -w apps/<station>` writes every segment ahead of time, never per listener. Copy is checked before it airs: no invented titles, brands or links, and 8 to 45 seconds long. Copy that fails is replaced by one of the host's own lines.

Tips, shout-outs and history notes are read exactly as written in `content/dj/lines/`, and only once a line has both `verifiedBy` and `verifiedOn`. **All of them are unchecked drafts today, so none air yet.**

The committed segments were written ahead of time with a local model through Ollama and spoken with Kokoro-82M voices (Apache-2.0). The model's copy passed the checks for 13 of the 72 segments; the rest are the hosts' own lines. Without a model, `generate` uses the built-in mock writer, which is the default. These settings choose a writer and a voice. All of them are free, and none is required:

| Purpose | Variables, in `.env.local` in the repo root |
| --- | --- |
| Choose the writer | `LLM_PROVIDER` = `mock`, `ollama`, `cloudflare`, `groq` or `gemini` |
| Local Ollama, no key | `OLLAMA_HOST`, `OLLAMA_MODEL` (`auto` picks the largest that fits) |
| Cloudflare, Groq, Gemini | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_LLM_MODEL`, `GROQ_API_KEY`, `GROQ_MODEL`, `GEMINI_API_KEY`, `GEMINI_MODEL` |
| Choose the voice | `TTS_PROVIDER` = `mock`, `piper`, `kokoro` or `cloudflare` |
| Local Piper | `PIPER_BIN`, `PIPER_VOICE_MODEL` |
| Local Kokoro | `KOKORO_PYTHON` (a Python with `kokoro-onnx`), `KOKORO_MODEL`, `KOKORO_VOICES`; optional `KOKORO_FFMPEG` for MP3 output when ffmpeg is not on PATH |
| Cloudflare voice | `CLOUDFLARE_TTS_MODEL`, with the Cloudflare account and token above |

Without an approved voice, the browser reads the text aloud. A voice speaks only after its licence review, recorded as `publicUseAllowed` in `content/personas/voices.json`.

## Requests

Every request ends `aired`, or `rejected` with a reason the listener sees. Moderation is rule-based; no model runs while a listener waits. Each station sets its own limits in `requests` of its config.

The live demo sites run on the default in-memory request store, so on serverless hosting a request can be lost between instances. The opt-in Upstash Redis store (`REQUEST_STORE=upstash`, [described below](#persistent-requests-with-upstash-redis)) fixes that and is not enabled on the demo sites.

These variables go in `apps/<station>/.env.local`. All are optional:

| Variable | Default | Purpose |
| --- | --- | --- |
| `REQUESTS_HASH_SALT` | random per process | Salt for the hashes of listener tokens and addresses. Set a long random value in production, or rate limits reset on restart. |
| `REQUEST_STORE` | `memory` | Where requests are kept: `memory`, or `upstash` for [Upstash Redis](#persistent-requests-with-upstash-redis). |
| `KV_REST_API_URL`, `KV_REST_API_TOKEN` | none | Upstash credentials, as the Vercel integration names them. `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` also work. |
| `REQUEST_STORE_PREFIX` | `station` | Key namespace in Upstash. Stations that share one database each need their own. |
| `NEXT_PUBLIC_DEBUG_CLOCK` | `false` | `true` shows a preview control that jumps to just before the station's night programme, for a demo. |

### Persistent requests with Upstash Redis

The in-memory store is the default, and it suits one long-running server. On a serverless host such as Vercel, each instance has its own memory, so requests get lost between instances and on every restart. Upstash Redis fixes that, because every instance shares one copy:

1. In the Vercel Marketplace, create a free Upstash Redis database and connect it to the station's project. This adds `KV_REST_API_URL` and `KV_REST_API_TOKEN`.
2. In the project's environment variables, set `REQUEST_STORE=upstash`, and set `REQUESTS_HASH_SALT` to a long random value. Without a shared salt, one instance cannot recognise a listener that another one served.
3. Redeploy.

If the credentials are missing, the station logs a warning and falls back to the in-memory store. If Upstash is down, requests fail until it is back.

## Deploy

Each app deploys as its own project, with its folder as the root. Its build needs no key, GPU or network, and reads only its own files and the core.

## Licence

Code: [MIT](LICENSE). Media: see each station's `content/licenses.json`. Both stations, their call signs and their hosts are fictional. Kiro Community Radio is not affiliated with or endorsed by Kiro or Amazon Web Services.
