---
inclusion: always
---

# Product: Godwoken Air

Godwoken Air is a 24/7 web radio station that brings classic broadcast radio back to life. AI DJs with distinct personas talk between tracks, read listener requests, and run a late-night show. Listeners hear it through a retro radio they tune in the browser.

Built for Kiroween 2026, category **Resurrection**. The dead technology is small-station broadcast radio as a living format: one shared program, a host in your ear, a request line, a late-night show you find by turning a dial. It is not a personal playlist and not "an AI that picks songs for you".

## Core idea

- **One shared station clock (UTC).** Every listener hears the same item at the same offset at the same moment. A new listener joins a show already in progress.
- **Hosts that speak.** Short, persona-true DJ segments between some tracks, pre-generated ahead of time.
- **A request line with consequences.** Every listener request ends either `aired` (the DJ reads it, the track plays) or `rejected` with a visible reason.

## Audience

People who leave something on in the background or late at night and miss a station that talks back. Hackathon judges must understand it in under a minute without a manual.

## Demo moment (the video must show this, < 3 min)

1. Open the site: a retro radio fills the screen. Turn the dial, land on Godwoken Air, the on-air lamp comes on.
2. A track is already in progress (shared clock).
3. Track ends, an AI DJ speaks: a short segment, a listener request read on air, hand-off to the next song.
4. Jump (debug clock in preview only) to the spooky late-night show: different host, different tone and look.
5. Cut to the repo and show `.kiro` (specs, steering, hooks, PBT).

## MVP scope (ship by 3 Dec 2026, hard deadline 5 Dec 2026 00:00 Kyiv)

- One station, one public HTTPS URL.
- Shared UTC station clock + deterministic scheduler for music and DJ segments; bounded dead air.
- Small CC0 music library with a license manifest.
- At least two DJ personas: warm evening host, quieter uncanny late-night host.
- Text listener requests: queued, then aired or rejected with a reason from a fixed vocabulary.
- One late-night block with its own persona, programming and visual treatment.
- Retro radio UI: tuning dial (keyboard accessible), on-air lamp, now-playing, request slip.
- Unit tests plus property-based tests for scheduler, DJ bounds and requests.

## Out of scope until the MVP is on a public URL

Live microphone call-ins, extra stations, listener chat, extra languages, any paid API or paid hosting, Kiro Crew experiments. If scope creeps, cut stretch goals, never the demo moment or the license/dead-air guarantees.

## Product rules

- If something is unsure (a name, a title, a fact), the station says less and plays the next legal track.
- UI copy is English. It should feel complete and slightly haunted, never like a developer dashboard.
- No information conveyed by color alone; now-playing is always visible as text.
