# Make your own station

A station is an app folder: a config, its words and its music. The shared core never changes. This takes about ten minutes before you start writing copy.

## 1. Copy a station

Copy `apps/kiro-community-radio` to `apps/my-station`, without `node_modules` and `.next`. Then, in the copy:

- Set the new name in `package.json` and `vitest.config.mts`.
- Delete `src/station-copy.test.ts`. It checks how that one station uses its name.

Run `npm install` in the repo root, so npm links the new app.

## 2. Edit `station.config.ts`

Everything specific to the station is in this file. Start with:

| Field | What to set |
| --- | --- |
| `identity` | Name, call sign, tagline. Use a fictional call sign that no real station has. |
| `dial` | `AM` in kHz or `FM` in tenths of a MHz, and where your station sits. |
| `seed` | Any text. The same seed always gives the same schedule. |
| `blocks` | The programmes of the day, each with a UTC start time. A block runs until the next one starts. |
| `personas` | Your fictional hosts, and how each one talks. |
| `skin` | Colours, fonts, and every word the radio shows. |
| `site` | Page title, description and disclaimer. |

A mistake stops the dev server and names the field, for example `blocks[2].start: "24:00" is not a valid HH:MM UTC time.`

If you rename a host's `id` or `linesFile`, or a file in `content/`, change its import in `src/station.ts` too.

## 3. Write the station's words

| File | What it holds |
| --- | --- |
| `content/personas/<host>.lines.json` | What each host says when no model writes for them, and how they read a request |
| `content/dj/voice-rules.md` | The rules a model follows when it writes for your hosts |
| `content/dj/lines/*.json` | Tips, notes or shout-outs, read exactly as written |
| `app/skin.css` | The colours of `skin.themes` again, as CSS, and the rest of the look |

A line in `content/dj/lines/` airs only once you have checked it and set `verifiedBy` and `verifiedOn` (`YYYY-MM-DD`).

## 4. Add music

Put files in `public/audio/music/`. Each one needs two entries:

- A row in `content/licenses.json`. Music must be CC0, or verified public domain.
- A row in `content/schedule/playlist.json`, with its block and its length in milliseconds.

Until you have tracks, list test tones in `content/music/placeholders.json` and run:

```
node packages/station-core/scripts/generate-placeholder-audio.mjs --station apps/my-station
```

## 5. Generate, check, listen

```
npm run station:literals
npm run generate -w apps/my-station
npm run check
npm run dev -w apps/my-station
```

`station:literals` records your station's names, so the checks can keep them out of the shared core. Run it again whenever you change a name, a host or the frequency.

To pass a flag, write it after the script name. PowerShell drops the `--` that other shells need, and both forms work:

```
npm run generate:music -w apps/my-station --briefs-only
npm run generate:music -w apps/my-station -- --briefs-only
```
