---
inclusion: fileMatch
fileMatchPattern: ["scripts/**", "**/licenses/**", "apps/*/public/audio/**", "apps/*/content/**", "apps/*/station.config.ts", "packages/station-core/scripts/**", "**/music/**", "**/procedural/**"]
---

# Music and media licensing

The Official Rules forbid copyrighted music and third-party trademarks in the app and the demo video. This project is stricter: **music is CC0 or verified public domain**, and generated music is not claimed as CC0 until the model licence is verified (open item below).

## Manifest

Every media file under an app's `public/audio/` needs one entry in that app's `content/licenses.json`, whose paths are relative to the app folder. Tier 1 procedural assets (beds and stingers rendered in the browser, asset key `procedural:<presetId>`, no file) need a row too, so the closed world still holds.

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

- `kind`: `music` | `dj` | `ident` | `sfx` | `bed` (a bed the browser renders, or a bed file).
- An allowed `music` row has one of these licences, and nothing else:
  - `CC0-1.0`.
  - `PDM-1.0` (public domain mark). Bundled public-domain music is allowed only after its status is verified and recorded: the row carries `PDM-1.0`, a `sourceUrl` and a `verification` note that says what was checked, by whom and when. The composition must be public domain in the US: as of 1 January 2026 that means first published in 1930 or earlier ([Internet Archive, Public Domain Day 2026](https://blog.archive.org/2026/01/01/welcome-to-the-public-domain-in-2026/)). The recording must be CC0, made by the station, or public domain in its own right: in the US only sound recordings published in 1925 or earlier are public domain in 2026, so most 1930s recordings are still protected. Period-style music for Godwoken Air therefore comes from new CC0 recordings, station-made renderings of public-domain tunes, or verified early recordings, never from a 1930s record by default.
  - Generated tracks only (the row names a `generator`): the model's own licence id, `LicenseRef-MiniMax-Music3-Community` for MiniMax-Music3. Never `CC0-1.0` while the open item below is open. Test chords of the built-in mock (`mock:chords`) are project code and carry `CC0-1.0`.
- No CC-BY, no "royalty-free with attribution", no NC/ND, no "free for personal use".
- `dj`, `ident`, `sfx` and `bed` may be `CC0-1.0` or `generated`. `generated` entries must name the `generator` (e.g. `workers-ai:<model>` or `piper:<voice>`) and that tool's voice/model license must allow public use. Procedural rows use `CC0-1.0` with `generator: "procedural:web-audio"` and notes that name the public-domain tune and its source.
- `sourceUrl` points to the page that states the CC0 dedication or the public-domain status. Keep it reachable.
- `allowed: false` keeps a row for history but the scheduler must never play it.
- `placeholder: true` marks a test tone that stands in for a real track; its `notes` say what to source. The shipped music is placeholders today.
- The rules are code: `LICENCE_POLICY` in `packages/station-core/src/lib/licenses/policy.ts`, with a copy in `scripts/hooks/guards.mjs` that a test keeps equal.

## Generated music (specs `.kiro/specs/generated-music/`, `.kiro/specs/station-template/`)

A station may make its own tracks (Tier 2, `music.tier: "generated"`, `npm run generate:music -w apps/<app>`). That music is allowed only under these rules:

- **Local model with an open licence.** The model runs on this machine and its licence must allow public use of the output. Used today: MiniMax-Music3 (MiniMax-Music3 Community License) on a local ComfyUI, pending the open item below. Not allowed: paid or cloud music APIs (including Comfy Cloud), and models under non-commercial licences (YuE, MusicGen, MAGNeT: CC-BY-NC). A new model needs this check first and goes in as a new `MusicProvider`.
- **Instrumental only.** The caption forbids vocals, singing and spoken words; the lyrics are section tags only.
- **Honest licence rows.** The script writes the row; do not hand-edit it: `kind: "music"`, `license: "LicenseRef-MiniMax-Music3-Community"`, `allowed: true`, `artist` from the station's `music.houseBand` (for example "Godwoken Air House Band"), `generator: "<provider>:<model>"` (for example `comfyui:minimax-music3`), `sourceUrl` with the licence, and `notes` that say the track is machine-generated and not dedicated CC0.
- **Disclosure on air.** While generated music is in a station's manifest, its radio shows visible text from `music.creditText` that says the music is machine-generated and names the model, with no CC0 or public-domain claim while the open item is open. The MiniMax-Music3 licence asks for both: "MiniMax-Music3" shown in the UI of a commercial product, and machine-generated content in public clearly disclosed (Acceptable Use Policy).
- **Known risk, accepted by the owner.** MiniMax does not publish the music the model was trained on. If a rendered track sounds like an existing song, take it off air: delete its file, licence row and playlist entry.

## OPEN ITEM: MiniMax-Music3 weights licence (not verified)

Verify that the MiniMax-Music3 weights licence ([MiniMax-Music3 Community License](https://huggingface.co/MiniMaxAI/MiniMax-Music3/blob/main/LICENSE)) allows:

1. automatic download of the weights by `npm run music:setup` (from the [Comfy-Org repackage](https://huggingface.co/Comfy-Org/MiniMax-Music-3); its repository tag may differ from MiniMax's own licence, which governs), and
2. the use of generated tracks in a published CC0 or open-source project, including whether the project may dedicate those tracks CC0.

Known so far: Comfy's MiniMax Music 3 guide says the Community License allows commercial use for companies under 20 million USD yearly revenue, and the licence asks for the model name in the UI and for disclosure of machine-generated content. Nothing has been checked against the exact licence text for points 1 and 2.

Until this is verified and recorded here (date, who, licence version, conclusion) and in `cc0Verified` of `LICENCE_POLICY`:

- Tier 1 (bundled CC0 or public-domain tracks plus browser-generated beds) is the default for every station.
- Generated tracks are not claimed as CC0: their rows carry `LicenseRef-MiniMax-Music3-Community`, and the on-air credit names the model and says the music is machine-generated, without a CC0 claim.
- `npm run music:setup` downloads the model only when the owner passes `--accept-model-licence` after reading the licence.

## Names and marks

- "Kiro" appears only as plain text naming the product (Kiro Community Radio, Kiro tips). No Kiro logo, mascot, icon or brand artwork, and the site says the station is unofficial and not affiliated with or endorsed by Kiro or Amazon Web Services.
- Call signs and host names are fictional. Check a call sign against real stations before launch; never use KIRO as call letters.
- Fonts are system font stacks, or font files under OFL or Apache-2.0 with their licence noted in the README.

## Enforcement

- `npm run guards` (and the license-guard Kiro hook) fails if any media file lacks an allowed manifest row in its own app, a music row has a licence outside the list above, a `PDM-1.0` row lacks its `sourceUrl` or `verification`, or a generated row claims `CC0-1.0` while the open item is open.
- The scheduler must treat each app's manifest as a closed world: anything not listed and allowed is unplayable, including procedural keys.

## Never

Radio rips, major-label tracks, "temporary" copyrighted beds, unlicensed samples, trademarked jingles, 1930s records that are not verified public domain, AI music from tools whose terms do not allow public use, cloned voices of real people.
