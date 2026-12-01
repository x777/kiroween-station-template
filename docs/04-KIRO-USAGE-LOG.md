# Kiro usage log — Godwoken Air

Fill this in as you work. It is the source for the required Devpost write-up: “Provide a write up on how Kiro was used” (Official Rules §4, https://kiroween.devpost.com/rules).

Dates in **Kyiv time (UTC+2)**. Add a row whenever you use a Kiro surface or feature, even if the session fails — failed experiments are useful for the write-up.

Do not invent entries at the end. If you have no screenshot, leave the cell blank and capture it next time.

---

## How to use this later

When writing the Devpost text, answer only what you actually did, using the official prompts as a checklist:

- Kiro IDE, CLI, Web, Crew — which ones, and how they differed if you tried more than one
- Custom agents — which app, what they changed
- Agent hooks — which workflows, what improved
- Spec-driven development — how the spec was structured, what improved vs vibe coding
- Steering docs — what you added, which strategy helped most
- MCP — what became possible that was hard without it
- Property-based testing — which requirements, what (if anything) PBT caught
- Kiro powers — which ones, any third-party tooling they pulled in

---

## Log

| Date (Kyiv) | Kiro surface (IDE / CLI / Web / Crew) | Feature (Spec, hook, steering, MCP, PBT, power, custom agent, other) | What I asked or triggered | What it produced | Screenshot or clip (path or URL) | Notes for the write-up |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-11-26 | Kiro CLI | Steering + hooks (plus project skeleton) | Phase 1 prompt (`kiro-logs/prompt-1.md`): create steering, hooks and a minimal Next.js + TypeScript skeleton from docs/01 and docs/03 | Steering in `.kiro/steering/`: `product.md`, `tech.md`, `structure.md` (always), `dj-voice.md` and `licensing.md` (fileMatch). Hooks in `.kiro/hooks/` (v1 JSON): tests on save, typecheck before / full check after spec task, write-up breadcrumb to `docs/kiro-notes.md`, CC0 license guard for `public/audio/**`, `.kiro` gitignore guard, DJ segment duration check. Guard logic in `scripts/hooks/` with Vitest + fast-check tests. Next.js 16 App Router skeleton, empty `content/licenses.json`, `.gitignore`, `.env.example`, MIT `LICENSE`. `npm run build` and `npm test` (13 tests) pass. |  | Hooks use the current v1 format (`trigger`/`matcher`/`action`). License and gitignore guards were checked by hand: a dummy unlisted mp3 and a `.kiro/hooks` ignore line both made them fail. |
| 2026-11-26 | Kiro CLI | Spec + PBT | Phase 2b prompt (`kiro-logs/prompt-2b.md`): implement every task in `.kiro/specs/broadcast-engine/tasks.md` with fast-check properties for all 18 correctness properties | Pure TS engine in `src/lib/clock`, `src/lib/licenses`, `src/lib/scheduler` (seeded PRNG, block windows with midnight crossing, `buildSchedule`, `resolvePlayback` with fallbacks, JSON round-trip, daily cache, input parsers); `app/api/time` route; ESLint purity rule for `src/lib/**`; placeholder sine-tone audio + manifest rows + playlist/block/segment content. 18 property tests (one file each, 100 runs) plus unit tests: 81 tests pass, `npm run check` and `npm run build` pass. All tasks marked `[x]`. |  | Properties were also run at 1500-3000 runs by hand to look for rare failures. Property 14 found a real bug (see Extra notes). The Property 16 test was narrowed: its first draft also checked a randomly generated carry-over item, which is an input, not scheduler output. Spec design updated where the code differs (bed durations, days end at midnight, fallback tiling). |
| 2026-11-26 | Kiro CLI | Spec + PBT | Phase 3b prompt (`kiro-logs/prompt-3b.md`): implement every task in `.kiro/specs/ai-dj-tts/tasks.md` with fast-check properties for all 27 correctness properties | Pure DJ core in `src/lib/dj` (persona loader, copy validator, segment plan, prompts, WAV/MP3 duration reader, manifest codec, `runGeneration`, request-read composer, speech offset); `LlmProvider` / `TtsProvider` interfaces with mock, Cloudflare, Groq, Gemini and Piper implementations behind two env factories; `npm run dj:generate` (tsx) with commit-after-run writes; two personas, banned terms and a voice registry under `content/personas/`; `speech:<id>` key in `resolvePlayback`; client `speech-fallback-player.ts`; new DJ/provider guards in `npm run guards`; Vitest setup that blocks the network. 27 property tests (one file each, 100 runs) plus unit, example and integration tests: 70 files, 201 tests pass. `npm run check` and `npm run build` pass. Mock run committed: 13 text-only segments. |  | No key needed: everything runs on the mock providers. The DJ properties were also run at 1000 runs by hand with no failure. PBT found no bug in the feature code; one Property 25 draft failed because the test cloned the license index (functions cannot be cloned), and one example test assumed the closing line is always added. Both were test mistakes. The scheduler content test now accepts any late-night hand-off because generated rows sort before the placeholder. Both voices in `voices.json` stay `publicUseAllowed: false` until the owner reads the model cards. |
| 2026-11-26 | Kiro CLI | Spec + PBT | Phase 4b prompt (`kiro-logs/prompt-4b.md`): implement every task in `.kiro/specs/listener-requests/tasks.md` with fast-check properties for all 23 correctness properties | Pure request core in `src/lib/requests` (reject-reason vocabulary, NFKC moderator, catalog check, rate limit, Status_Function, codec, Memory_Store with compare-and-set, Request_Selector, Air_Log_Overlay, submission pipeline, advancer, public Air_Log view); `content/requests/moderation.json`; route handlers `POST /api/requests`, `GET /api/requests/[id]`, `/air-log`, `/catalog` with an HMAC CryptoPort and a CAS retry loop; ESLint and `npm run guards` rules for request purity, providers and env; `REQUESTS_HASH_SALT` and `REQUEST_STORE` in `.env.example`. 23 property tests (one file each, 100 runs) plus example and route tests: 105 files, 310 tests pass. `npm run check` and `npm run build` pass. All tasks marked `[x]`. |  | No key needed: with no salt the API makes a random one per process and warns. The properties were also run at 1000 runs by hand with no failure, so PBT caught no bug in the feature code. The real find came while writing the overlay: the design's reflow-and-clip splice could leave a gap or push late-night items past the window end, so the splice now keeps later base items in place and fills the gap with legal idents (design.md, Implementation notes). Property 15 now checks the broadcast-engine late-night rules on the on-air Schedule to hold that line. One Property 13 draft timed out from deep-equal on whole-day schedules (test cost, not a bug). |
| 2026-11-26 | Kiro CLI | Spec + PBT | Phase 5b prompt (`kiro-logs/prompt-5b.md`): implement every task in `.kiro/specs/retro-radio-ui/tasks.md` with fast-check properties for all 12 correctness properties | Pure Radio_Model in `src/lib/radio` (integer-tenths dial, Radio_State and lamp, on-air program with memoised Air_Log overlay, honest now-playing text with a sanitizer, late-night theme and WCAG-checked palettes, Haunted_Message_Catalog, Wisp guide reducer, request-slip parsers and display, base64url listener token, debug-clock jump); port-injected `station-session.ts` and `request-slip-controller.ts`; browser adapters (single primed `<audio>`, generated Web Audio static, in-memory silent WAV, guarded `localStorage`); React components and hooks; `app/page.tsx` server-renders the cabinet and the on-air line; both themes in `app/globals.css`; new `radio` purity guard in `npm run guards`. 12 property tests (one file each, at least 100 runs) plus unit, session and controller tests: 125 files, 370 tests pass. `npm run check` and `npm run build` pass. All tasks marked `[x]`. |  | No key needed and no new env var: the UI only uses the existing `NEXT_PUBLIC_DEBUG_CLOCK=false`. Property 4 (request echo) caught a real parser bug (see Extra notes). The radio properties were re-run 10 times with fresh seeds after the fix with no failure. One session example test first expected late night 1 s after the window start; the scheduler starts the block at the first item boundary after it, so the test now waits for that boundary (test mistake, not a bug). |
| 2026-12-01 | Kiro CLI | Spec + PBT | Goal: plan and build extra functionality that uses only local models through Ollama, picking models automatically for the PC at start | Spec `.kiro/specs/local-ollama/` (requirements, design, tasks). `OllamaLlmProvider` (loopback-only host, `think: false`, `<think>` stripping, 120 s timeout, not rate limited); pure `ollama-select.ts` (memory budget from RAM / VRAM / unified memory, eligibility filter for cloud, embedding and abliterated models, largest-installed-first selection, Qwen3 catalog fallback, `resolveOllamaEnv`); `scripts/ollama-probe.ts` (`nvidia-smi`, `/api/tags`) and `npm run ollama:setup [-- --pull]`; `dj:generate` auto-selects before the factory; guards cover `OllamaLlmProvider` and `OLLAMA_*`. 5 property tests plus examples: 134 files, 422 tests pass; `npm run check` and `npm run build` pass. |  | Real run on the dev PC (RTX 4060 8 GB, 96 GB RAM, 13 local models): budget 6.8 GB on GPU, picked `nemotron3.5-bolt-e4b` and skipped `bge-m3`, two abliterated/heretic models and everything over budget. `dj:generate` on Ollama: the validator accepted 12 of 13 lines (7 written, 5 omitted at the commit step, the hand-off fell back to its template line); that output was not committed. PBT found no bug. |
|  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |

---

## Extra notes (bugs PBT caught, hook saves, steering edits)

<!-- Dated bullets. Example:

### 2026-11-15
- PBT: dead-air property failed when a missing manifest file was skipped with no fallback. Tightened the scheduler.
- Hook: license guard blocked an unlabeled mp3.

-->

### 2026-11-26
- PBT: Property 14 ("resolver never throws, error fallback is bounded silence") failed at 1500 runs with `resolvePlayback({ items: [] }, 576460752303424000, …)`. At that size, floating-point spacing is coarser than 1 ms, so the "2 s" error silence came out longer than `DEAD_AIR_BOUND_MS`. Fix: treat times outside the JS Date range (±8.64e15 ms) as `invalid-time` and anchor the error silence at 0. A regression example test was added to `resolve-playback.test.ts`.
- PBT: the first Property 16 test failed on a random carry-over item that ended 1 ms into a late-night window starting at 00:00. The test was wrong, not the scheduler: a carry-over is input from the previous day. The test now checks only evening-to-late-night transitions the scheduler builds.

### 2026-11-26 (retro-radio-ui)
- PBT: Property 4 (request echo) failed after 217 runs with `parseSubmitResponse(200, { status: "queued", reason: "nope", requestId: "ok_id_123" })`. The parser accepted it as `queued` and silently dropped the invented reason, although the documented submit shape has no reason on a queued body, so it should parse to `network`. Fix: a queued body with any `reason` field is rejected as malformed. Regression example in `src/lib/radio/request-slip.test.ts`.
