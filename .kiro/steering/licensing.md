---
inclusion: fileMatch
fileMatchPattern: ["public/audio/**", "content/licenses.json", "content/**", "scripts/**", "**/licenses/**"]
---

# Music and media licensing (CC0 only)

The Official Rules forbid copyrighted music and third-party trademarks in the app and the demo video. This project is stricter: **music is CC0 only**.

## Manifest

Every media file under `public/audio/` needs one entry in `content/licenses.json`:

```json
{
  "file": "public/audio/music/example-track.mp3",
  "kind": "music",
  "title": "Example Track",
  "artist": "Example Artist",
  "license": "CC0-1.0",
  "sourceUrl": "https://...",
  "dateAdded": "2026-11-27",
  "allowed": true
}
```

- `kind`: `music` | `dj` | `ident` | `sfx`.
- `music` must be `CC0-1.0`. No CC-BY, no "royalty-free with attribution", no NC/ND, no "free for personal use".
- `dj`, `ident`, `sfx` may be `CC0-1.0` or `generated`. `generated` entries must name the `generator` (e.g. `workers-ai:<model>` or `piper:<voice>`) and that tool's voice/model license must allow public use.
- `sourceUrl` points to the page that states the CC0 dedication. Keep it reachable.
- `allowed: false` keeps a row for history but the scheduler must never play it.

## Enforcement

- `npm run guards` (and the license-guard Kiro hook) fails if any media file lacks an allowed manifest row or a music row is not CC0.
- The scheduler must treat the manifest as a closed world: anything not listed and allowed is unplayable.

## Never

Radio rips, major-label tracks, "temporary" copyrighted beds, unlicensed samples, trademarked jingles, AI music from tools whose terms do not allow public use, cloned voices of real people.
