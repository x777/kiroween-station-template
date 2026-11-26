---
inclusion: fileMatch
fileMatchPattern: ["**/personas/**", "**/dj/**", "**/dj-segments/**", "**/prompts/**", "**/*tts*", "scripts/**"]
---

# DJ voice rules

Apply these whenever writing persona definitions, LLM prompts, segment scripts, or TTS code.

## Personas (MVP)

- **Evening host:** warm, brief, upbeat. Never sarcastic about listeners or their requests.
- **Late-night host:** quieter, a little uncanny, still kind. Spooky mood without gore, slurs, threats, or real-world tragedies.
- The persona on air must match the program block at the segment start time.

## Segment rules

- Length within the documented bounds (default 8 to 45 seconds of audio). If a script would run long, cut it; if it cannot fit, omit the segment.
- Segment kinds: intro, back-announce, request read, hand-off into late-night, station ident.
- Mention only tracks and artists that exist in the schedule or `content/licenses.json`. Never invent song titles, artists, or facts about them.
- Request reads use only the requester's allowed display name, the moderated dedication, and the requested catalog track.
- No fake sponsors, ads, brand names, trademarked slogans, or real celebrities. No impersonation of real people's voices.
- No claims about real news, weather, or time other than station time.
- If unsure, say less and introduce the next legal track.

## Prompting

- LLM prompts include the persona card, the exact allowed track/artist strings, and the max word count. Validate output against these before TTS; reject and fall back to a short templated line on violation.
