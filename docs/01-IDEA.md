# Godwoken Air — idea and pitch

Category: **Resurrection**  
Hackathon: Kiroween 2026  
Working title history: “Dead Air” → **Godwoken Air**.

## One-liner

Godwoken Air is a 24/7 web radio station that brings classic broadcast radio back to life: AI DJs with distinct personas talk between tracks, take listener requests and “call-ins” from the site, and run a late-night show — heard live through a retro radio you tune in the browser.

## Why this is Resurrection

Official Rules §4, category Resurrection: “Bring your favorite dead technology back to life. Reimagine obsolete tech with today’s innovations or solving tomorrow's problems.” ([rules](https://kiroween.devpost.com/rules))

The dead tech is **small-station broadcast radio as a living format** — a real DJ in your ear, a request line, a call-in, a late-night show you stumble onto by turning a dial. That texture has largely been replaced by silent on-demand queues. Godwoken Air resurrects the format, not a vintage receiver as a prop: one shared station clock, hosts that speak, and a request line that can actually get you on the air.

## Core demo moment (what the video must show)

1. Open the site. A retro radio fills the screen. Turn the **tuning dial** and land on Godwoken Air. The on-air light comes on.
2. A track is already in progress (shared station clock — it feels like a real station, not a personal playlist).
3. The track ends. An **AI DJ** with a distinct persona talks: a short bed, a listener request submitted through the site, a hand-off into the next song.
4. Jump the schedule (or wait, if timing allows) to the **spooky late-night show**: different host, different tone.
5. Cut to the repo and **show `.kiro`** (specs, hooks, steering) while the voiceover explains how Kiro built it.

Total story: under 3 minutes, with voiceover, no copyrighted music or third-party trademarks (Official Rules §4 Submission Requirements).

## Music and voice licensing (hard flag)

The Official Rules require that the demo video “must not include third-party trademarks, or copyrighted music or other material unless the Entrant has permission to use such material.” The same standard applies to the app itself (§4 Intellectual Property; third-party terms).

**Allowed in the station and in the YouTube video:**
- Music that is CC0, or clearly royalty-free with a license that allows this public hackathon use (keep the license text).
- AI-generated music only if the tool’s terms allow commercial / public hackathon use. Save the terms snapshot and generation receipt.
- TTS / voice only from a provider or model whose terms allow this use. No cloned voices of real people without rights.

**Not allowed:** ripped radio rips, major-label tracks, “temporary” copyrighted beds, unlicensed samples, trademarked jingles, or copyrighted music in the demo.

Keep `assets/licenses.md` (or equivalent) with: track title, source URL, license, date added. A hook should fail the build if a media file is added without a manifest row (see `docs/03-STEERING-HOOKS-MCP.md`).

## Mapping to the five judging criteria

Each criterion is 20% (10 points) in Stage Two. Source: Official Rules §6.

### Potential Impact (20%)
Late-night and background listening is a real habit; what disappeared is a station that talks back. Godwoken Air gives anyone with a browser a living radio they can request into. The demo should make a judge think: I would actually leave this on.

### Technological Implementation — Kiro (20%)
This is not a vibe-coded landing page. The build should show a deliberate Kiro strategy: Spec mode with EARS requirements and correctness properties, steering (including a DJ-voice file), hooks, at least one MCP (Chrome DevTools for the UI), and property-based tests for the schedule and request pipeline. The write-up and the video must make that visible. Judges need to **see `.kiro`**.

### Design (20%)
A complete station experience, not a technical proof of concept: tuning dial, on-air lamp, now-playing, request slip, late-night lighting. It should feel intentional and slightly haunted, and still be obvious to use.

### Innovation / Idea (20%)
The idea is the resurrection of *broadcast* (one clock, many listeners) rather than “an AI that picks songs for you.” Unusual pieces to lean on: a shared station clock so every visitor hears the same moment; persona-true DJ beds generated ahead of time to stay on free tiers; a request line that is either aired or rejected with a reason.

### Presentation (20%)
A short, memorable video: problem → living radio moment → how Kiro was used → who it is for. Easy to follow, voiceover, demo of the real URL. Best Demo is scored from Presentation among high overall scores; a clean video is worth the time.

## MVP scope (tight, ~3 weeks, solo)

In scope for **Fri 5 Dec 2026, 00:00 Kyiv**:

- One station, one public web app, one deployed HTTPS URL.
- A shared UTC **station clock** and a scheduler that plays a playlist plus DJ beds so listeners hear the same show. (Avoid a paid always-on Icecast/VPS stream.)
- A small library of license-clean tracks, with a license manifest.
- At least **two** AI DJ personas and spoken segments between some tracks (TTS pre-generated or free-tier).
- Listener **requests** submitted on the site: queued, then either aired (DJ reads them) or rejected with a stored reason.
- One **late-night** show block with a different tone.
- Retro radio UI with a working tuning dial and an obvious on-air / now-playing state.
- Tests, including property-based tests for the properties listed in `docs/02-KIRO-SPEC-PROMPTS.md`.
- Public GitHub repo, license in About, `.kiro` at the root, English README, Kiro write-up, YouTube demo.

Out of MVP scope (do not start these before the MVP is on a public URL):

## Stretch goals (after MVP only)

- Browser-mic “call-in” with free-tier or on-device STT, plus moderation.
- More stations on the dial (talk, all-night ambient, etc.).
- Listener chat or a studio “on air” page.
- A Kiro Crew experiment (only if chasing the Best Kiro Crew App bonus — needs a separate public repo write-up per the rules).
- Extra language hour (e.g. a Ukrainian late-night block) if personas stay consistent.
- Public blog post and a Social Blitz post (bonus prizes; both have strict wording/hashtag rules).

## Proposed stack (proposed — Dima decides)

Nothing below is mandatory. Prefer free tiers only.

| Layer | Proposal | Why it fits a no-spend build |
| --- | --- | --- |
| App | **Next.js** (or SvelteKit / Astro — your call) | Fast to ship a polished web radio UI; easy deploy to a free host. |
| “Broadcast” | Shared station clock in the client + scheduled playlist/DJ beds (Web Audio). Optional lightweight edge worker to mint the current program. | A true 24/7 encoded stream usually needs a paid always-on box. A shared clock still feels live. |
| DJ copy (LLM) | Free-tier **Cloudflare Workers AI**, **Groq**, or **Gemini** — your call. Pre-generate beds, do not call a paid API per listener. | Keep runtime cost at zero. Do not burn Kiro credits on production inference; those credits are for building in Kiro. |
| TTS | Pre-generate with a free-tier or local model (e.g. Workers AI, Piper locally). Browser `speechSynthesis` only as a fallback — quality is uneven. | Pre-generating also makes segment lengths testable and demo-stable. |
| Hosting | **Cloudflare Pages** or **Vercel** hobby/free | Public URL, HTTPS, no server bill. |
| Light data | Cloudflare D1/KV, or a committed JSON schedule plus a tiny edge store for the request queue | Enough for requests and now-playing. |
| Music | Curated CC0 / royalty-free library; manifest committed in git | Required for rules compliance. |

If a “free” API requires a credit card or will surprise-bill, skip it.

## Open questions for Dima

1. **Stack.** Fine with the proposal above (Next.js + station clock + Cloudflare/Vercel + free-tier LLM/TTS), or do you already want a different stack?
2. **Solo or team?** Official maximum is 3. Solo is the default in this plan.
3. **Hours per week** you can actually give this until 3 Dec?
4. **Bonus prizes** you want to chase (Social Blitz, blog / 2,000 credits, Kiro Crew, Ghost of Kiroween Past if you registered in 2025, Startup, Student)? Each has extra proof and deadlines in the rules.
5. **Station flavour.** Any must-have personas, languages, or late-night tone before the spec is generated?
6. **Credits.** Still waiting on the 4,000 official Kiroween credits — no paid Kiro usage until they arrive, per your constraint.
