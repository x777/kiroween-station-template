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
|  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |
|  |  |  |  |  |  |  |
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
