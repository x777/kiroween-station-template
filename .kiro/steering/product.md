---
inclusion: always
---

# Product: station template (Skeleton Crew)

This repo is a **station template**: a lean, station-neutral core for small web radio stations plus one declarative station config per station, proven by two distinct stations built from it. Built for Kiroween 2026, category **Skeleton Crew**: a skeleton code template lean enough to understand and flexible enough for many uses, shown by two distinct applications in two separate folders. Spec: `.kiro/specs/station-template/`.

Every station keeps what made the first one work: classic broadcast radio as a living format. One shared program, a host in your ear, a request line, shows you find by turning a dial. It is not a personal playlist and not "an AI that picks songs for you".

## What every station gets from the core

- **One shared station clock (UTC).** Every listener hears the same item at the same offset at the same moment. A new listener joins a show already in progress.
- **A 24-hour block grid.** Blocks tile the UTC day; each block names its host, theme, music and segment kinds.
- **Hosts that speak.** Short, persona-true DJ segments between some tracks, pre-generated ahead of time.
- **A request line with consequences.** Every listener request ends either `aired` (the DJ reads it, the track plays) or `rejected` with a visible reason.
- **A retro radio UI** skinned by the config: an AM or FM dial, on-air lamp, now-playing text, request slip.
- **Music in tiers:** Tier 1 bundled CC0 or public-domain tracks plus browser-generated beds and stingers (default, zero install); Tier 2 local generation on ComfyUI; Tier 3 a one-command setup for Tier 2.

## The two stations

### Godwoken Air (`apps/godwoken-air`)

A 1930s American AM station whose programme talks about the era when Halloween meant All Hallows' Eve and All Saints' Day (1 November) as kept by believing Christians in the United States.

- Tone: warm, reverent and historically flavoured, with a courteous period announcer voice. It is not a spooky or horror station: no haunting, fright or gore. The late block is a quiet, candlelit vigil before All Saints' Day.
- Music: public-domain hymn melodies and period-style instrumentals (swing-era, parlor piano, church organ, string trio).
- Look: a warm tube radio in amber and walnut, an AM dial, tube glow and a soft crackle.
- History notes are owner-written, owner-verified lines. If a fact is unsure, the station leaves it out.

### Kiro Community Radio (`apps/kiro-community-radio`)

A modern, upbeat lofi and focus-music station for the Kiro.dev developer community.

- The DJ reads community shout-outs, tips about Kiro features (specs, hooks, steering, MCP, powers) and listener requests. Tips are owner-verified lines with a kiro.dev docs link.
- Look: a clean terminal or IDE skin with its own palette (not a copy of any brand palette), monospace type and a blinking cursor.
- It is an unofficial community station: "Kiro" appears only as plain text, with no logo or mascot, and the site says the station is not affiliated with or endorsed by Kiro or Amazon Web Services. It never uses KIRO as call letters (a real Seattle station).

The two stations must clearly differ in look, voice, schedule and music. A test fails if they share a palette, a persona set, a block grid or a music style.

## Audience

- Listeners: people who leave something on in the background or late at night and miss a station that talks back.
- Station authors: developers who want a station of their own. A third station is a copied app folder and an edited `station.config.ts` (guide: `docs/05-MAKE-YOUR-OWN-STATION.md`).
- Hackathon judges must understand each station, and the template behind them, in under a minute without a manual.

## Demo moment (the video must show this, < 3 min)

1. Open Godwoken Air: a warm tube radio fills the screen. Turn the AM dial, land on the station, the on-air lamp comes on. A hymn or parlor piece is already in progress (shared clock).
2. The announcer speaks: a short segment, a listener's letter read on air, a hand-off into the next program.
3. Open Kiro Community Radio: same core, a different station. Terminal skin, lofi, a host reading a Kiro tip and a community shout-out (both air only once the owner has verified the lines; all of them are drafts today).
4. Show that a station is a config: the two `station.config.ts` files side by side.
5. Cut to the repo and show `.kiro` (specs, steering, hooks, PBT).

## Scope (ship by 3 Dec 2026, hard deadline 5 Dec 2026 00:00 Kyiv)

- One shared core package and two station apps, each deployable on its own, with every track and DJ segment generated ahead of time, so it needs no Ollama, ComfyUI, GPU or key at runtime.
- Everything from the first station keeps working: shared UTC clock, deterministic scheduler, bounded dead air, licence closed world, DJ personas, requests aired or rejected with a reason, the retro UI.
- The 458 tests from before the template keep passing (`npm run test:baseline`), with unit tests and fast-check properties for the config, the block grid, the music tiers and the setup script on top.

## Out of scope until both stations are on public URLs

Live microphone call-ins, a third shipped station, listener chat, extra languages, time zones other than UTC, any paid API or paid hosting (including Comfy Cloud), Kiro Crew experiments. If scope creeps, cut stretch goals, never the demo moment or the licence and dead-air guarantees.

## Product rules

- If something is unsure (a name, a title, a fact), the station says less and plays the next legal track.
- UI copy is English and comes from the station config. It should feel complete and true to its station, never like a developer dashboard. Kiro Community Radio may use developer shorthand, but every notice still says what happened and what to do next.
- No information conveyed by color alone; now-playing is always visible as text.
- Station names, call signs and hosts are fictional. No real people, no trademarked logos.
