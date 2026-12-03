---
inclusion: fileMatch
fileMatchPattern: ["**/personas/**", "**/dj/**", "**/dj-segments/**", "**/prompts/**", "**/*tts*", "scripts/**", "apps/*/station.config.ts", "packages/station-core/scripts/**"]
---

# DJ voice rules

Apply these whenever writing persona definitions, LLM prompts, segment scripts, or TTS code.

Each station defines its own hosts in its `station.config.ts` (name, character, prompt style, voice) and `content/personas/<id>.lines.json`, and the voice rules its prompts use in `content/dj/voice-rules.md` (spec `.kiro/specs/station-template/`). The rules below hold for every station. This file guides agents only: no script reads it, and a rule the LLM must follow goes into the station's `voice-rules.md`.

## Personas

- **Godwoken Air** (1930s American AM, All Hallows' Eve and All Saints' Day): courteous, warm and reverent period announcers who speak of the two days as believing Christians kept them, with respect and never with mockery. The late vigil host is quiet, gentle and hopeful. Never spooky: no haunting, fright, gore, threats or real-world tragedies. History comes only from owner-verified lines.
- **Kiro Community Radio** (lofi and focus for the Kiro.dev community): upbeat, practical and friendly by day, calm and brief at night. Kiro tips and shout-outs come only from owner-verified lines in `content/dj/lines/`; a listener's own greeting airs only as a moderated request read.
- Every host is fictional, brief and kind. Never sarcastic about listeners or their requests.
- The persona on air must match the program block at the segment start time.

## Segment rules

- Length within the documented bounds (default 8 to 45 seconds of audio). If a script would run long, cut it; if it cannot fit, omit the segment.
- Segment kinds: intro, back-announce, request read, hand-off into a block that asks for one, station ident, plus the station's own kinds from its config (for example tip, shout-out, history note).
- Fact segments (tips, history notes) read owner-verified lines as written, at most inside a short persona template. A line without `verifiedBy` and `verifiedOn` never airs. Never add, change or invent a fact, a feature, a date or a custom.
- Mention only tracks and artists that exist in the schedule or the station's licence manifest. Never invent song titles, artists, or facts about them.
- Request reads use only the requester's allowed display name, the moderated dedication, and the requested catalog track.
- No fake sponsors, ads, brand names, trademarked slogans, or real celebrities. No impersonation of real people's voices. "Kiro" is named only as plain text on Kiro Community Radio.
- No claims about real news, weather, or time other than station time.
- If unsure, say less and introduce the next legal track.

## Prompting

- LLM prompts include the persona card, the station's voice rules, the exact allowed track/artist strings, and the max word count. Validate output against these before TTS; reject and fall back to a short templated line on violation.
