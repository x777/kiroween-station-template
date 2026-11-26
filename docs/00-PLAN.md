# Godwoken Air — Kiroween 2026 plan

All dates and times below are **Kyiv time (Europe/Kiev, UTC+2)**.

Source of record: [Kiroween 2026 Official Rules](https://kiroween.devpost.com/rules) (retrieved 12 Nov 2026). Do not treat this file as a substitute for the rules.

## Hard constraints

| Item | When (Kyiv) | Rules reference |
| --- | --- | --- |
| Submission Period started | 30 Oct 2026, 19:00 (9:00 AM PT) | §1 Dates and Timing |
| **Submission deadline** | **Fri 5 Dec 2026, 00:00** (Thu 4 Dec 2026, 2:00 PM PT) | §1 — no extensions; late Submissions will not be accepted |
| Credit request cutoff | Tue 1 Dec 2026, 22:00 (12:00 PM PT) | §4 How To Enter |
| Credit codes must be redeemed by | Fri 4 Dec 2026 (end of day PT) | §4 — unredeemed codes expire and are not replaced |
| Redeemed Kiro credits expire | 1 Jan 2027, 09:59 (31 Dec 2026, 11:59 PM PT) | §4 |
| Judging Period | 16 Dec 2026 – 29 Jan 2027 | §1 |
| Winners announced | on or around 3 Feb 2027 | §1 |

**Target submit date: Thu 3 Dec 2026.** That leaves a one-day buffer before the hard deadline.

Budget rule for this project: use only free tiers plus the official 4,000 Kiroween Kiro credits. Do not spend personal money. Do not use AWS Activate / FILTRIX (or any other Sponsor) credits on this repo — Official Rules §4 *Financial or Preferential Support* bar a Project developed with financial or preferential support from the Sponsor (AWS) or Administrator.

This plan assumes a solo build of roughly three weeks. Adjust if a teammate joins or weekly hours change (see open questions in `docs/01-IDEA.md`).

---

## Week 1 — Spec and foundation (Fri 13 Nov – Thu 19 Nov)

### Fri 13 Nov
- Create the public GitHub repo. Add an OSI-approved license (recommended: MIT) with GitHub’s “Add a license” flow so it is visible in the repository **About** section (§4 Submission Requirements).
- Make sure `.kiro` will **not** be gitignored. Do not invent a `.kiro` tree by hand — let Kiro create it when specs are generated.
- In Kiro **Spec mode**, paste the prompts in `docs/02-KIRO-SPEC-PROMPTS.md` (one feature area at a time).
- Add steering and hooks from `docs/03-STEERING-HOOKS-MCP.md`.
- Start `docs/04-KIRO-USAGE-LOG.md` on day one.

### Sat 14 Nov — milestone: **spec done**
- Review Kiro’s requirements (EARS), design, correctness properties, and task list with a parallel wave plan.
- Freeze MVP scope (see `docs/01-IDEA.md`). Stretch goals stay out of the critical path.
- Confirm the music/TTS licensing approach and the station-clock architecture (no paid always-on stream server).

### Sun 15 Nov – Mon 16 Nov
- Implement the broadcast engine / playlist scheduler from the spec, via Kiro.
- Assemble a small, license-clean music bed (CC0 / royalty-free / commercial-safe AI). Log source and license for every track.

### Tue 17 Nov – Thu 19 Nov
- AI DJ hosts + TTS segment generation (at least two distinct personas).
- Property-based tests for “no dead air longer than N seconds” and DJ segment length bounds.

---

## Week 2 — Requests, UI, MVP on air (Fri 20 Nov – Thu 26 Nov)

### Fri 20 Nov – Sun 22 Nov
- Listener request / call-in flow: submit on the site, queue, air or reject with a reason.
- Hook: every request is either aired or rejected with a stored reason.

### Mon 23 Nov – Tue 24 Nov
- Retro radio UI: tuning dial, on-air state, now-playing, request box. Use Chrome DevTools MCP so Kiro can inspect the UI.

### Wed 25 Nov – Thu 26 Nov — milestone: **MVP on air** (local or preview URL)
- End-to-end: a listener opens the radio, hears music and an AI DJ, and can hear a request read on air.
- Include one late-night show block in the schedule.
- Fill the usage log as you go. Do not leave it until the video week.

---

## Week 3 — Deploy, polish, video, submit (Fri 27 Nov – Thu 3 Dec)

### Fri 27 Nov – Sat 28 Nov — milestone: **deploy URL**
- Ship to free hosting (proposed: Cloudflare Pages or Vercel — Dima decides).
- Public HTTPS URL loads and plays for a cold visitor. If a login is required, write test credentials for the Devpost form.

### Sun 29 Nov – Mon 30 Nov — milestone: **polish**
- Design pass so it feels like a station, not a demo page.
- Property-based and lint hooks green.
- Draft the English Devpost description and start the Kiro write-up from the usage log.

### Tue 1 Dec
- Credit request cutoff is **22:00 Kyiv**. If the code still has not arrived, follow up the same day.
- Redeem any outstanding hackathon credit code (must be redeemed by 4 Dec).
- Write the demo script in this order: impact → how Kiro was used (**show `.kiro` on screen**) → design → idea. Voiceover. Under 3 minutes. No copyrighted music or third-party trademarks.

### Wed 2 Dec — milestone: **video + write-up**
- Record and upload a **public** YouTube video (< 3 minutes, project actually running).
- Finish the Kiro write-up, README, and repo About. Category: **Resurrection**.

### Thu 3 Dec — milestone: **submit** (buffer)
- Complete every required field on Devpost “Enter a Submission”.
- Walk the eligibility checklist below.
- Do not wait until Thursday night 4 Dec / Friday 00:00.

### Fri 4 Dec
- Emergency fixes only. Draft Submissions may still be edited until the deadline; after the Submission Period ends, the entry is frozen (§5).
- Redeem any last unused official credit code.

### Fri 5 Dec, 00:00 Kyiv — hard deadline
- Stop. No extensions.

---

## Eligibility and submission checklist

Cite: Official Rules §3 Eligibility, §4 Project Requirements, §4 Submission Requirements, §4 Financial or Preferential Support, and §6 Judges & Criteria. https://kiroween.devpost.com/rules

### Build and eligibility
- [ ] Project newly created after the start of the Submission Period (30 Oct 2026, 9:00 AM PT). No pre-existing app (including FILTRIX) reused as the submission.
- [ ] Any starter template or third-party code is disclosed.
- [ ] Built with Kiro (IDE, CLI, Web, and/or Kiro Crew). Insufficient Kiro use can be disqualified at the Judges’ discretion.
- [ ] Submitted into **Resurrection**.
- [ ] Team size ≤ 3; if a team, one authorized Representative submits.
- [ ] Eligible geography: Ukraine is allowed except Crimea, DNR, and LNR (Kyiv is fine).
- [ ] No financial or preferential support from AWS or Devpost on this Project (no Activate / FILTRIX sponsor credits here).
- [ ] Third-party APIs and data used only under their terms. Music and TTS are license-clean (see `docs/01-IDEA.md`).

### Repository (GitHub only — not GitLab or Bitbucket)
- [ ] Public GitHub repo with all source, assets, and run instructions.
- [ ] Open-source license file; license visible in the About section at the top of the repo page.
- [ ] `/.kiro` directory at the **repo root** (specs, hooks, steering, etc.).
- [ ] `.kiro` and its subfolders are **not** in `.gitignore`.

### Devpost submission (all materials in English, or with an English translation)
- [ ] URL of a functional application. If a login is needed, credentials and instructions are in the Submission Form.
- [ ] English text description of features and functionality.
- [ ] Public YouTube demo, **under 3 minutes**, showing the Project running, with no third-party trademarks or copyrighted music unless permission exists. Judges are not required to watch past 3 minutes.
- [ ] Write-up of how Kiro was used (surfaces tried, hooks, spec-driven development, steering, MCP, property-based testing, powers, custom agents — whatever was actually used).
- [ ] Category (and any bonus categories) identified, with any extra URLs those bonuses require.
- [ ] Entered before **Fri 5 Dec 2026, 00:00 Kyiv**. Target: **Thu 3 Dec 2026**.

### Optional bonuses (only if you opt in)
- [ ] Social Blitz: during the Submission Period, a public post that **starts with** `#KiroweenHackathon26`, plus the post URL in the form.
- [ ] Bonus Blog: public post on a third-party platform, during the Submission Period, that mentions it is written as part of Kiroween 2026, plus the URL.
- [ ] Startup / Student / Ghost of Kiroween Past / Kiro Crew — only with the proof the rules ask for.

### Judging reminder (equal 20% each, §6 Stage Two)
Potential Impact · Technological Implementation (Kiro) · Design · Innovation/Idea · Presentation.
