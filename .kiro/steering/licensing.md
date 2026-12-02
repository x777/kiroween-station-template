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

## Generated music (spec `.kiro/specs/generated-music/`)

The station may make its own tracks with `npm run music:generate`. That music is allowed only under these rules:

- **Local model with an open licence.** The model runs on this machine and its licence claims no rights in the output and allows public and commercial use. Approved today: MiniMax-Music3 (MiniMax-Music3 Community License) on the local ComfyUI. Not allowed: paid or cloud music APIs, and models under non-commercial licences (YuE, MusicGen, MAGNeT: CC-BY-NC). A new model needs this check first and goes in as a new `MusicProvider`.
- **Instrumental only.** The caption forbids vocals, singing and spoken words; the lyrics are section tags only.
- **The project dedicates each track CC0.** The script writes the row; do not hand-edit it: `kind: "music"`, `license: "CC0-1.0"`, `sourceUrl: "https://creativecommons.org/publicdomain/zero/1.0/"`, `allowed: true`, `artist: "Godwoken Air House Band"`, `generator: "<provider>:<model>"` (for example `comfyui:minimax-music3`), and `notes` that say the track is machine-generated.
- **Disclosure on air.** While generated music is in the manifest, the radio shows visible text that the music is machine-generated, names the model and says CC0. The MiniMax-Music3 licence requires both: "MiniMax-Music3" shown in the UI of a commercial product, and machine-generated content in public clearly disclosed (Acceptable Use Policy).
- **Known risk, accepted by the owner.** MiniMax does not publish the music the model was trained on. If a rendered track sounds like an existing song, take it off air: delete its file, licence row and playlist entry.

## Enforcement

- `npm run guards` (and the license-guard Kiro hook) fails if any media file lacks an allowed manifest row or a music row is not CC0.
- The scheduler must treat the manifest as a closed world: anything not listed and allowed is unplayable.

## Never

Radio rips, major-label tracks, "temporary" copyrighted beds, unlicensed samples, trademarked jingles, AI music from tools whose terms do not allow public use, cloned voices of real people.
