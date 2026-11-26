# Steering, hooks, MCP, PBT, and the demo

This is a checklist of what to add **in Kiro**, not a substitute for the `.kiro` tree. Let Kiro create `.kiro` when you run Spec mode. Never gitignore that folder (Official Rules §4 Submission Requirements: the repo must contain `/.kiro` at the root; adding it or its subfolders to `.gitignore` can disqualify the submission).

All of the below is material for the required Kiro write-up. Record what you actually enable in `docs/04-KIRO-USAGE-LOG.md`.

---

## Steering docs

Put these in `.kiro/steering/` (or whatever path the current Kiro version uses). Suggested inclusion:

| File | Inclusion | Purpose |
| --- | --- | --- |
| `product.md` | Always / auto | What Godwoken Air is, who it is for, Resurrection framing, MVP vs stretch, demo moment, “one shared station clock.” |
| `tech.md` | Always / auto | Stack Dima actually chose, free-tier only, no Sponsor credits, license manifest required for audio, pre-generate DJ beds when possible. |
| `structure.md` | Always / auto | Where schedules, personas, assets, license manifest, UI, and tests live. Keep broadcast logic testable without the React tree. |
| `dj-voice.md` | Manual, **or** a file-pattern such as `**/personas/**`, `**/dj/**`, `**/prompts/**`, `**/*tts*` | Persona rules so generated copy stays in character and legal. |

### `product.md` — ideas to include

- One-liner and Resurrection angle (dead format: live DJ radio; not a personal playlist).
- Listeners should feel they joined a station already in progress.
- MVP: two personas, requests with reject reasons, one late-night block, retro dial.
- Out of scope until MVP is deployed: live mic call-ins, extra stations, paid APIs.

### `tech.md` — ideas to include

- The concrete stack, once chosen (see `docs/01-IDEA.md`).
- Station clock is UTC; do not trust the device clock as source of truth.
- Every media file must have a row in the license manifest.
- No copyrighted music, trademarked logos, or cloned celebrity voices.
- Tests: unit tests for UI-adjacent helpers; property-based tests for scheduler, DJ bounds, and requests.

### `structure.md` — ideas to include

- Keep a clear split: `scheduler` / `requests` / `dj` / `ui` / `assets` / `licenses`.
- Specs stay under `.kiro` (requirements, design, tasks, properties).
- Usage log and write-up notes live in `docs/`.

### `dj-voice.md` — ideas to include

- Persona A (evening): warm, brief, never sarcastic about listeners.
- Persona B (late night): quieter, a little uncanny, still kind; spooky without gore or slurs.
- Beds are short. No fake sponsors, no real-world trademarked slogans, no invented song titles.
- When reading a request, use only the allowed display name and the catalog track.
- If unsure, say less and introduce the next legal track.

---

## Hooks worth adding (pick 4–6 and actually use them)

Implement these as Kiro agent hooks so they run in the real workflow, not as a wish list.

1. **On save → tests.** Run the fast unit tests plus a small PBT subset (scheduler dead-air and request terminal states). Fail the hook on red tests.
2. **Before a spec task / before commit → lint.** Typecheck and lint so task waves do not accumulate broken types.
3. **After a completed spec task → write-up breadcrumb.** Append a dated note to `docs/CHANGELOG.md` or `docs/kiro-notes.md`: task name, what changed, link to the spec. This becomes the Kiro write-up.
4. **On add/save of media → license guard.** If a file lands under the audio/assets path without a matching allowed row in the license manifest, fail and tell the agent to add the license or remove the file. This is the “no copyrighted assets” hook.
5. **On save of `.gitignore` (or pre-commit) → protect `.kiro`.** Fail if `.kiro` or a `.kiro/` subpath appears in `.gitignore`.
6. **After TTS / bed generation → duration check.** Reject or regenerate beds outside the [min, max] length bounds from the DJ spec.

Optional extra, only if it stays cheap: a hook that records a screenshot path or DevTools snapshot after a UI task, for the demo and write-up.

---

## MCP uses that fit this project

### 1. Chrome DevTools MCP (primary)

Let Kiro open the local or preview URL and check:

- The dial can be moved; lock-on range starts audio (after the user-gesture rule).
- On-air lamp and now-playing match the tuned state.
- Leaving the frequency stops station audio.
- The request form returns a visible status or rejection reason.
- Late-night theme appears when the clock is forced into that window (use a debug clock only in preview).

This is a concrete answer to the rules’ MCP write-up prompt: “How did extending Kiro’s capabilities help you build your project?”

### 2. Docs or Context MCP (secondary)

A docs MCP (official framework docs, or Cloudflare/Vercel docs if that is the host) so Kiro looks up real APIs instead of inventing them. Useful while writing the design and during deploy. Do not use it as a substitute for a license manifest.

Do not wire paid MCP servers. If an MCP needs a key that bills, skip it.

---

## Property-based testing

PBT is explicitly called out in Official Rules §4 (write-up on how Kiro was used) and is a strong signal for the Technological Implementation criterion.

Enable PBT for the properties already listed in `docs/02-KIRO-SPEC-PROMPTS.md`, especially:

- schedules never have dead air longer than N seconds;
- join-at-T matches the station clock;
- every request is eventually `aired` or `rejected` with a reason;
- DJ segment length stays in bounds;
- no schedule item or aired request escapes the license manifest.

In the write-up, name at least one bug PBT caught that a single example test would have missed (even a small one). If it catches nothing, say what you generated and what stayed green — honesty is better than a fake anecdote.

---

## How to show all of this in the demo video

Rules: public YouTube, **under 3 minutes**, Project actually running, no copyrighted music or third-party trademarks, English (or English captions/translation). Judges are not required to watch past three minutes. Presentation is 20% of the score.

Suggested beat sheet (leave time to **see `.kiro`**):

| Time (guide) | On screen | Voiceover |
| --- | --- | --- |
| 0:00–0:25 | Problem: silent queues vs a real station. Cut to the retro radio. | Impact: who it is for, why broadcast radio is the dead tech. |
| 0:25–1:20 | Tune the dial, join mid-song, DJ speaks, a request is read, late-night look. Use the live URL if it is stable. | This is the working product. |
| 1:20–2:20 | IDE/repo: `.kiro` specs, a steering file (especially `dj-voice`), a hook, a PBT test, maybe DevTools MCP in the loop. | How Kiro was used — be specific, not “we used AI.” |
| 2:20–2:45 | Design details + one unusual idea (shared station clock, reject-with-reason request line). | Design and idea. |
| 2:45–2:55 | Repo link / URL on screen. | Close. Stop before 3:00. |

Record original voiceover. Use only license-clean beds under the video, or no music at all. Do not put copyrighted tracks in the demo “just for vibe.”

After recording, copy screenshots of `.kiro`, hooks, and a PBT run into the usage log so the written Kiro write-up matches the video.
