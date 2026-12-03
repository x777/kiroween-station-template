# Requirements Document

## Introduction

This spec turns Godwoken Air from one hard-coded station into a reusable station template for the Kiroween 2026 category **Skeleton Crew**: a skeleton codebase lean enough to understand yet flexible enough for many stations, whose versatility is shown by two distinct applications built from it.

Everything station-specific moves into a declarative Station_Config plus one content folder per station. The broadcast engine, AI DJ, TTS, listener requests, local Ollama text generation and the music pipeline become a shared, station-neutral Station_Core that knows nothing about any one station. The repository becomes an npm Workspace with a core package and two application folders: `apps/godwoken-air` and `apps/kiro-community-radio`. Each application builds to a static, pre-generated site that needs no Ollama, ComfyUI, GPU, key or network at runtime.

Music becomes pluggable in three tiers chosen in the Station_Config: Tier 1 bundled CC0 or public-domain tracks plus a browser procedural generator (default, zero install), Tier 2 the existing local ComfyUI MiniMax-Music3 renderer, and Tier 3 a one-command local setup for Tier 2's tools.

The two shipped stations differ deliberately:

- **Godwoken Air** becomes a 1930s American AM station with a warm, reverent, historically flavoured tone that talks about the era when Halloween meant All Hallows' Eve and the All Saints' Day that follows (1 November) as kept by believing Christians in the United States. It is not a spooky or horror station; the earlier haunted framing is removed.
- **Kiro Community Radio** is a modern, upbeat lofi and focus-music station for the Kiro.dev developer community, whose host reads community shout-outs, tips about Kiro features (specs, hooks, steering, MCP, powers) and listener requests, with a clean terminal or IDE look.

All 458 existing tests keep passing through every migration step.

This spec builds on the implemented `broadcast-engine`, `ai-dj-tts`, `listener-requests`, `retro-radio-ui`, `local-ollama` and `generated-music` specs and does not redefine their internals. It changes where those pieces live (Station_Core), removes station identity from them, and feeds them a Station_Config instead of hard-coded constants and committed content. The UTC Station_Clock, the deterministic Scheduler, the license closed world, the Dead_Air_Bound, the provider interfaces and the purity rules of each layer are reused unchanged in behaviour; their default values reproduce today's Godwoken Air.

## Glossary

- **Station_Framework**: The complete Skeleton Crew template: the shared Station_Core, the Workspace layout, the Config_Schema and the per-application tooling from which any number of stations are built.
- **Workspace**: The npm-workspaces repository whose members are the Station_Core package and each Station_App.
- **Station_Core**: The shared package (working name `packages/station-core`) holding the broadcast engine, AI DJ, TTS, listener requests, local Ollama text generation and the music pipeline, with no station-specific name, id or copy in non-test source.
- **Station_App**: One deployable station under `apps/<station>/`, made of its Station_Config, its station content folder, its public assets and a thin application shell that depends on Station_Core.
- **Station_Config**: The declarative configuration object for one station that lists every station-specific value Station_Core reads. The concrete file form (`station.config.ts` or `station.json`) is decided in design.
- **Config_Schema**: The typed schema that defines the shape, types and allowed values of a Station_Config.
- **Config_Validator**: The pure function that checks a Station_Config against the Config_Schema and returns either a validated config or a list of Field_Path errors.
- **Field_Path**: A human-readable dotted path that names one field inside a Station_Config, for example `blocks[2].window.startHhMm` or `skin.palette.evening.text`.
- **Block_Grid**: The ordered list of Program_Blocks in a Station_Config that together tile one 24-hour UTC day.
- **Segment_Type**: A named kind of DJ segment declared in a Station_Config, with its placement rules. Base kinds are `intro`, `back-announce`, `station-ident`, `hand-off` and `request-read`; stations may declare extra kinds such as `tip`, `shout-out` or `history-note`.
- **Voice_Rules**: The station's DJ content rules (persona cards, allowed mentions, word limits and prohibited content) that a Copy_Prompt uses, supplied by the Station_Config and station content rather than by a steering file.
- **Request_Rules**: The configurable request-line limits and cadence in a Station_Config: display-name limit, dedication limit, request TTL, air-lead time, per-listener and per-network rate limits, queue capacity and per-block request cadence.
- **Skin**: The UI theme in a Station_Config: palette per theme name, fonts, visual effects, control labels, dial band and station Frequency, failure-notice copy and guide copy.
- **Frequency**: A dial position, stored as an integer in the dial band's unit: kHz for an `AM` band, tenths of a MHz for an `FM` band. This generalizes the MHz-only Frequency of the `retro-radio-ui` spec.
- **Site_Copy**: The visible English text strings of a Station_App, supplied by the Station_Config.
- **Music_Tier**: The music strategy a Station_Config selects: `bundled` (Tier 1) or `generated` (Tier 2). Tier 3 is the one-command setup that prepares Tier 2's local tools.
- **Procedural_Audio_Generator**: The built-in browser Web Audio generator that produces beds and stingers at runtime for Tier 1 with no media file.
- **Music_Provider_Factory**: The single factory in Station_Core that reads the Music_Tier and environment and returns one MusicProvider.
- **Music_Setup_Script**: The command `npm run music:setup` that prepares Tier 2 locally through the official comfy-cli.
- **Comfy_Install_Root**: A gitignored, framework-owned folder at the repository root into which the Music_Setup_Script installs ComfyUI.
- **License_Guard**: The guard, run by `npm run guards` and the license-guard hook, that fails when a media file under a Station_App lacks an allowed manifest row or a music row carries a license that Requirement 12.1 does not allow.
- **Core_Neutrality_Guard**: A guard that fails when non-test Station_Core source contains a station-specific literal.
- **Migration**: The ordered sequence of small steps that moves today's single app into the Workspace while keeping the checks green.
- **Baseline_Test_Set**: The set of today's 458 test identifiers captured before the first Migration step, with a moved-path map, used to prove every existing test still runs and passes.
- **Godwoken_Air**: The first Station_App: a 1930s American AM station, warm and reverent.
- **Kiro_Community_Radio**: The second Station_App: a modern lofi station for the Kiro.dev developer community.
- **Inherited terms**: Station_Clock, Station_Time, Scheduler, Schedule, Schedule_Date, Schedule_Item, Program_Block, Gap, Dead_Air_Bound, License_Manifest and Playback_Resolver have the meanings defined in the `broadcast-engine` spec. Persona, Persona_Loader, Segment_Plan, Segment_Generator, Copy_Prompt, Copy_Validator, Banned_Terms, LlmProvider and TtsProvider have the meanings defined in the `ai-dj-tts` spec. Request_API, Request_Selector, Moderator, Reject_Reason_Vocabulary and Air_Log have the meanings defined in the `listener-requests` spec. MusicProvider and the ComfyUI MiniMax-Music3 renderer have the meanings defined in the `generated-music` spec.

## Requirements

### Requirement 1: Workspace layout and per-application scripts

**User Story:** As a maintainer, I want a shared core package and a folder per station under npm workspaces, so that several stations reuse one engine and each ships on its own.

#### Acceptance Criteria

1. THE Workspace SHALL be an npm-workspaces repository whose members are the Station_Core package and each Station_App under `apps/`.
2. THE Station_Framework SHALL place the broadcast engine, AI DJ, TTS, listener requests, local Ollama text generation and the music pipeline in Station_Core.
3. THE Station_Framework SHALL provide the two application folders `apps/godwoken-air` and `apps/kiro-community-radio`, each a self-contained Station_App.
4. THE Station_Core SHALL import only modules within Station_Core and third-party dependencies, so that Station_Core stays independent of any Station_App.
5. THE Station_Core SHALL reference its own modules through its package specifier or relative paths rather than an application-relative `@/*` alias.
6. THE Station_Framework SHALL provide, for each Station_App, the scripts `dev`, `build`, `generate` and `test` runnable from that application.
7. THE Workspace SHALL provide a root `check` script that runs typecheck, lint, guards and the test suites of every Workspace member.
8. WHEN existing code under `src/`, `content/` and `public/` is relocated, THE Station_Framework SHALL map engine, provider and pure-logic modules into Station_Core and map station identity, content and media into the owning Station_App.

### Requirement 2: Station-neutral core

**User Story:** As a maintainer, I want the core free of any single station's identity, so that adding a station needs no change to the core.

#### Acceptance Criteria

1. THE Station_Core SHALL contain no station name, call sign, persona id, frequency value, palette value or Site_Copy string in non-test source.
2. IF non-test Station_Core source contains a station-specific literal from the Core_Neutrality_Guard checked list, THEN THE Core_Neutrality_Guard SHALL fail `npm run guards` and name the file and literal.
3. THE Station_Core SHALL read every station-specific value from the Station_Config that the Station_App supplies.
4. THE Station_Core SHALL keep the existing purity rules: the clock, scheduler, DJ, requests and radio-model layers import no React, Next.js or browser globals, and crypto, file-system and provider access enter only through injected ports.
5. WHERE a station-neutral setting such as a request limit, the request cadence, a block overrun bound or a DJ slot gap has a documented default, THE Station_Core SHALL use a default equal to today's Godwoken Air value when the Station_Config omits that setting, and SHALL hold no default for identity and look values, which are required in every Station_Config.

### Requirement 3: Station configuration schema

**User Story:** As a station author, I want one declarative config that lists every station-specific field, so that I describe a whole station in one place.

#### Acceptance Criteria

1. THE Config_Schema SHALL define identity fields: station name, call sign, tagline, era label and theme name.
2. THE Config_Schema SHALL define the dial band as a band kind, `AM` or `FM`, plus the minimum, maximum and step Frequencies, the station Frequency and the lock-on half-width, each an integer in the band's unit (kHz for `AM`, tenths of a MHz for `FM`), so that dial stepping stays exact.
3. THE Config_Schema SHALL define the schedule Seed used by the Scheduler.
4. THE Config_Schema SHALL define the Block_Grid as an ordered list of Program_Blocks, each naming a persona id, a UTC time window as `HH:MM` start and end, playlist rules and beds.
5. THE Config_Schema SHALL define the persona set, giving for each persona a display name, a character description, a prompt style, a voice id with TTS settings, fallback lines and request-read templates.
6. THE Config_Schema SHALL define the Segment_Types available to the station, each with a kind name and placement rules.
7. THE Config_Schema SHALL define the music settings: the Music_Tier, the brief style and tempo range per Program_Block, the house-band artist name and the generated-music credit text.
8. THE Config_Schema SHALL define the Skin: a palette per theme name, fonts, visual effects, control labels, failure-notice copy and guide copy.
9. THE Config_Schema SHALL define the Site_Copy strings shown in the Station_App.
10. THE Config_Schema SHALL define the Request_Rules: display-name limit, dedication limit, request TTL, air-lead time, per-listener rate limit, per-network rate limit, queue capacity and per-block request cadence.
11. THE Config_Schema SHALL define the path of the station content folder that holds the station's committed manifests, scripts and media.

### Requirement 4: Configuration validation

**User Story:** As a station author, I want invalid config to fail with a clear message, so that I can fix the exact field that is wrong.

#### Acceptance Criteria

1. WHEN a Station_Config satisfies the Config_Schema, THE Config_Validator SHALL return a typed validated config.
2. IF a Station_Config violates the Config_Schema, THEN THE Config_Validator SHALL return a list of errors, each naming the offending Field_Path and the problem in plain English.
3. IF a Station_Config is invalid, THEN THE Station_App development server, production build and generation scripts SHALL stop and report the Field_Path errors before producing any output.
4. FOR ALL Station_Config inputs, THE Config_Validator SHALL return either one validated config or at least one Field_Path error, and never both and never neither (config validity property).
5. THE Config_Validator SHALL run with no network, file-system or provider access.

### Requirement 5: Twenty-four-hour block grid

**User Story:** As a station author, I want my blocks to describe a full day, so that the scheduler always has a defined program at every moment.

#### Acceptance Criteria

1. THE Block_Grid SHALL tile a 24-hour UTC day so that every instant of the day maps to exactly one Program_Block.
2. IF a Block_Grid leaves an uncovered instant or overlaps two Program_Blocks, THEN THE Config_Validator SHALL reject the Station_Config with a Field_Path error.
3. WHEN the Scheduler builds the Schedule for a Schedule_Date from a valid Station_Config, THE Scheduler SHALL produce a Schedule that starts at 00:00:00.000 UTC of the Schedule_Date, or at the end time of the carry-over item (the previous date's overrunning last Schedule_Item) when one exists, ends at or after 00:00:00.000 UTC of the next Schedule_Date, and is contiguous, with each later Schedule_Item starting at the previous Schedule_Item's end time, and SHALL keep every Gap at or below the Dead_Air_Bound.
4. FOR ALL valid Station_Configs and all Schedule_Dates, THE Scheduler SHALL produce a Schedule that starts at 00:00:00.000 UTC of the Schedule_Date, or at the end time of the carry-over item (the previous date's overrunning last Schedule_Item) when one exists, ends at or after 00:00:00.000 UTC of the next Schedule_Date, and is contiguous, with each later Schedule_Item starting at the previous Schedule_Item's end time (valid-day-schedule property).
5. WHEN the Scheduler is given Godwoken Air's evening and late-night blocks expressed as a Block_Grid, THE Scheduler SHALL produce the same Schedule as today's two-block model for the same Seed, playlist, manifest and date.

### Requirement 6: Configurable segment types

**User Story:** As a station author, I want to declare the segment kinds my station uses, so that one station can run tips and shout-outs while another runs hand-offs.

#### Acceptance Criteria

1. THE Segment_Generator SHALL build a Segment_Plan only from the Segment_Types that the Station_Config declares.
2. THE Scheduler SHALL place a DJ Schedule_Item only where the placement rules of that item's Segment_Type allow.
3. WHERE a Station_Config declares a station-specific Segment_Type, THE Station_Core SHALL treat that kind as valid input to the Segment_Generator, Copy_Validator and Scheduler.
4. WHERE a Station_Config declares no station-specific Segment_Type, THE Station_Core SHALL use only the base kinds.
5. THE Scheduler SHALL place in a Schedule only DJ Schedule_Items whose measured duration is between 8000 ms and 45000 ms inclusive, for every Segment_Type.

### Requirement 7: Personas and per-station voice rules

**User Story:** As a station author, I want each host and the voice rules to come from my station, so that two stations sound different without touching the core.

#### Acceptance Criteria

1. THE Persona_Loader SHALL load each Persona from the Station_Config and the station content folder.
2. THE Copy_Prompt SHALL take its Voice_Rules from the Station_Config rather than from a steering file.
3. THE Station_Framework SHALL use `.kiro/steering/dj-voice.md` only as agent guidance and SHALL read runtime Voice_Rules from the Station_Config instead.
4. THE Copy_Validator SHALL check candidate copy against the station's Voice_Rules and Banned_Terms.
5. WHEN a Program_Block boundary is crossed, THE Station_Core SHALL use the persona that the Station_Config assigns to the Program_Block containing the segment start time.

### Requirement 8: Request rules from configuration

**User Story:** As a station author, I want request limits and cadence in my config, so that each station tunes its own request line.

#### Acceptance Criteria

1. THE Request_API SHALL read the display-name limit, dedication limit, request TTL, air-lead time, rate limits and queue capacity from the Station_Config Request_Rules.
2. THE Request_Selector SHALL read the per-block request cadence from the Station_Config Request_Rules.
3. WHERE the Station_Config omits a Request_Rules field, THE Station_Core SHALL use the documented default equal to today's value.
4. THE Request_API SHALL keep moderation rule-based and SHALL make no LlmProvider or TtsProvider call while serving a request.

### Requirement 9: User interface skin and copy from configuration

**User Story:** As a station author, I want the look and every visible string from my config, so that the station's identity lives in one place.

#### Acceptance Criteria

1. THE Station_App SHALL render every palette, font, visual effect, control label and Site_Copy string from the Station_Config Skin and Site_Copy.
2. WHILE a theme is active, THE Station_App SHALL keep a text-to-background contrast ratio of at least 4.5:1 for all text.
3. THE Station_App SHALL render the dial band, station Frequency and lock-on range from the Station_Config.
4. THE Station_App SHALL render failure-notice copy and listener-guide copy from the Station_Config.
5. THE Station_App SHALL use only system fonts or font files under an open license such as OFL or Apache-2.0.
6. THE Station_App SHALL convey no information by color alone and SHALL keep the now-playing description visible as text.

### Requirement 10: Pluggable music tiers

**User Story:** As a station author, I want to pick a music tier in config, so that a station runs with zero install or with local generation.

#### Acceptance Criteria

1. THE Station_Config SHALL select the Music_Tier for the station.
2. WHERE the Music_Tier is `bundled`, THE Music_Provider_Factory SHALL serve audio from the bundled CC0 or public-domain tracks in the station content folder and SHALL use the Procedural_Audio_Generator for beds and stingers, with no install required.
3. WHERE the Music_Tier is `generated`, THE Music_Provider_Factory SHALL render tracks through the ComfyUI MiniMax-Music3 MusicProvider at the configured loopback URL, defaulting to `http://127.0.0.1:8188`.
4. WHERE the Music_Tier is `generated` and a ComfyUI install path is configured, IF ComfyUI is unreachable at the configured loopback URL, THEN THE generation script SHALL start ComfyUI before rendering and SHALL stop only the ComfyUI process that the script itself started.
5. IF the configured ComfyUI host is not a loopback address, THEN THE Music_Provider_Factory SHALL fall back to the deterministic mock provider and log one warning.
6. THE Procedural_Audio_Generator SHALL run in the browser through Web Audio and SHALL add no media file under `public/`.
7. THE deployed Station_App SHALL play music at runtime from pre-generated or bundled assets with no Ollama, ComfyUI, GPU or network call.
8. WHERE the Station_Config omits the Music_Tier, THE Music_Provider_Factory SHALL use the `bundled` tier.
9. WHERE no ComfyUI install path is configured, THE generation script SHALL start no ComfyUI process and SHALL stop no ComfyUI process.
10. WHERE the Music_Tier is `generated` and no ComfyUI install path is configured, IF ComfyUI is unreachable at the configured loopback URL, THEN THE generation script SHALL report how to start ComfyUI and SHALL continue on the deterministic mock provider with one warning.
11. WHERE the Music_Tier is `generated`, WHEN ComfyUI is already reachable at the configured loopback URL, THE generation script SHALL render through that running ComfyUI, SHALL start no second ComfyUI process and SHALL leave that ComfyUI running.
12. THE Station_Framework SHALL require only Ollama for local text generation and SHALL keep the `npm run ollama:setup` command unchanged.
13. THE Music_Setup_Script SHALL install nothing for text generation.

### Requirement 11: One-command music setup

**User Story:** As a new user, I want one command to prepare local generation, so that Tier 2 works without manual installation.

#### Acceptance Criteria

1. WHEN `npm run music:setup` runs without the dry-run flag and with the license acknowledgement flag, THE Music_Setup_Script SHALL install ComfyUI through the official comfy-cli into the Comfy_Install_Root, fetch the required custom nodes and fetch the MiniMax-Music3 model files.
2. THE Music_Setup_Script SHALL route every comfy-cli command to the local ComfyUI only and SHALL restrict the ComfyUI host to a loopback address.
3. WHERE the `--dry-run` flag is given, THE Music_Setup_Script SHALL print the ordered plan, start no process, download nothing and write no file.
4. IF the model-license acknowledgement flag is absent, THEN THE Music_Setup_Script SHALL stop before downloading the model files and report that acknowledgement is required.
5. THE Comfy_Install_Root SHALL be listed in `.gitignore` so that the installed tools are never committed.

### Requirement 12: Licensing and disclosure per application

**User Story:** As the owner, I want every station's media licensed and generated music honestly labelled, so that the project meets the contest rules and model terms.

#### Acceptance Criteria

1. IF a media file under any Station_App lacks an allowed License_Manifest row, if an allowed music row carries a license other than `CC0-1.0`, a verified public-domain mark (for example `PDM-1.0`) with a `sourceUrl` and a recorded verification note, or (only for a generated file whose row names a `generator`) the model's own license identifier, or if a music row that names a `generator` carries `CC0-1.0` while the MiniMax-Music3 weights-license verification is not recorded, THEN THE License_Guard SHALL fail `npm run guards`.
2. THE licensing steering SHALL state that bundled public-domain music is allowed only after the source's public-domain status is verified and recorded in the License_Manifest row as a public-domain mark with a `sourceUrl` and a verification note.
3. WHILE the MiniMax-Music3 weights-license verification is not recorded, THE Station_Framework SHALL keep Tier 1 the default and SHALL label each generated track's License_Manifest row with a `generator` and the model's own license identifier rather than `CC0-1.0`.
4. WHILE a station's catalog holds allowed generated music, THE Station_App SHALL show visible text that discloses machine generation and names the model.

### Requirement 13: Static pre-generated deployment

**User Story:** As a listener, I want the deployed site to work on a free static host, so that a station needs no server-side model or key.

#### Acceptance Criteria

1. THE Station_App SHALL build to a static, pre-generated site whose runtime needs no Ollama, ComfyUI, GPU, LLM key, TTS key or outbound network call.
2. THE Station_App SHALL commit every station asset in its application folder: schedule inputs, DJ scripts, DJ audio, music, idents, beds and License_Manifest rows.
3. THE deployed runtime SHALL consist of the pre-built pages, the static media and the existing small route handlers `/api/time` and `/api/requests/*`, none of which call a provider.
4. WHERE a host serves static files only, THE Station_Clock SHALL derive Station_Time from the HTTP `Date` header, and THE request slip SHALL show its existing network notice.
5. THE Station_App SHALL build and deploy from its own folder under `apps/` without building, or reading the content of, any other Station_App.

### Requirement 14: Godwoken Air station

**User Story:** As a listener, I want Godwoken Air to be a warm 1930s American AM station about All Hallows' Eve and All Saints' Day, so that the first station shows a reverent, historical voice.

#### Acceptance Criteria

1. THE Godwoken_Air Station_Config SHALL describe a 1930s American AM station with a warm, reverent, historically flavoured tone and a period announcer voice.
2. THE Godwoken_Air Site_Copy and segment scripts SHALL speak about the era when Halloween meant All Hallows' Eve and the All Saints' Day that follows on 1 November as kept by believing Christians in the United States.
3. THE Godwoken_Air Station_Config SHALL use warm, reverent wording throughout and SHALL carry no horror, gore or spooky framing.
4. THE Godwoken_Air Skin SHALL present a warm tube-radio look with an amber-and-walnut palette, an AM dial and a crackle effect.
5. THE Godwoken_Air music SHALL be public-domain hymn melodies and period-style instrumentals such as swing-era, parlor piano, church organ and string trio.
6. THE Godwoken_Air history notes SHALL be read only from owner-written, owner-verified lines in the station content.

### Requirement 15: Kiro Community Radio station

**User Story:** As a Kiro.dev community listener, I want a modern lofi station with Kiro tips and shout-outs, so that the second station clearly differs from the first.

#### Acceptance Criteria

1. THE Kiro_Community_Radio Station_Config SHALL describe a modern, upbeat lofi and focus-music station for the Kiro.dev developer community.
2. THE Kiro_Community_Radio DJ SHALL read community shout-outs, tips about Kiro features including specs, hooks, steering, MCP and powers, and listener requests.
3. THE Kiro feature tips SHALL be read only from owner-written, owner-verified lines in the station content.
4. THE community shout-outs SHALL come only from committed station content or moderated listener input, and SHALL name no invented real person.
5. THE Kiro_Community_Radio Skin SHALL present a clean modern terminal or IDE look with a palette distinct from Godwoken Air.
6. THE Station_Framework SHALL refer to Kiro only as plain text in Site_Copy and SHALL add no Kiro logo, mascot or brand asset.

### Requirement 16: Two clearly distinct stations

**User Story:** As a judge, I want the two stations to look, sound and play differently, so that the template's versatility is obvious.

#### Acceptance Criteria

1. THE two Station_Configs SHALL differ in Skin palette, in persona set and voice, in Block_Grid, and in music style.
2. THE Station_Framework SHALL build both Station_Apps from the same unchanged Station_Core.
3. WHERE the design documents the two stations, THE Station_Framework SHALL include a comparison of the two Station_Configs across look, voice, schedule and music.
4. IF the two shipped Station_Configs share the same Skin palette, the same persona set, the same Block_Grid or the same music style, THEN THE Workspace test suites SHALL fail.

### Requirement 17: Migration safety

**User Story:** As a maintainer, I want the move to the template done in safe steps, so that the working station never breaks and no test is lost.

#### Acceptance Criteria

1. THE Migration SHALL proceed in ordered, small steps: introduce the Workspace and core package, move the engine, move DJ and TTS, move requests, move Ollama and the music pipeline, define the Config_Schema, move Godwoken Air into its app, create Kiro Community Radio, add the music tiers and setup dry-run, add station content, then update the documentation.
2. WHEN a Migration step completes, THE root `npm run check` and the production build of every application that exists at that step SHALL pass: the single root application until Godwoken Air moves into `apps/godwoken-air`, then every Station_App under `apps/`, which includes both Station_Apps once Kiro Community Radio exists.
3. THE Migration SHALL capture the Baseline_Test_Set of the 458 existing test identifiers before the first step.
4. THE Migration SHALL keep every Baseline_Test_Set test present, enabled and passing after each step, compared through a moved-path map.
5. WHERE a Baseline_Test_Set test reads live station content, THE Migration SHALL re-point that test to a frozen fixture copy of today's content so that re-theming Godwoken Air does not break it.

### Requirement 18: Testing and safety

**User Story:** As a maintainer, I want the template's new behaviour covered by tests that run anywhere, so that correctness holds without special hardware.

#### Acceptance Criteria

1. THE Station_Framework SHALL include a fast-check property that every valid Station_Config yields a valid 24-hour Schedule with no gaps or overlaps.
2. THE Station_Framework SHALL include a fast-check property that every invalid Station_Config is rejected with at least one Field_Path error.
3. THE Station_Framework SHALL include unit tests for Tier 1 music-provider selection and for the `--dry-run` path of the Music_Setup_Script.
4. THE Music_Setup_Script tests SHALL exercise only the dry-run path and SHALL perform no download and start no process.
5. THE Workspace test suites SHALL run to completion with no Ollama, ComfyUI, GPU or network access.

### Requirement 19: Documentation

**User Story:** As a new author, I want a short guide and updated docs, so that I can make a third station in a few steps.

#### Acceptance Criteria

1. THE Station_Framework SHALL provide `docs/05-MAKE-YOUR-OWN-STATION.md` explaining how to build a third station from the template in a few steps.
2. THE README SHALL describe the Workspace layout, the two stations, the three Music_Tiers and the per-application scripts.
3. THE licensing, tech and structure steering SHALL be updated for the template, the Station_Config and the Music_Tiers.
4. THE Station_Framework SHALL append exactly one row to `docs/04-KIRO-USAGE-LOG.md` and SHALL only append to that file.

## Assumptions and open items

Recorded because this document was produced in a non-interactive run; confirm or revise during design.

### Assumptions (adopted)

1. **Static pre-generated site (decision A).** Every station asset is pre-generated and committed in the app folder; building an app needs no Ollama, ComfyUI, GPU, LLM or TTS key, or network. The deployed runtime is the pre-built pages and static media plus the existing `/api/time` and `/api/requests/*` route handlers, which call no provider. On a static-only host the clock falls back to the `Date` header and the request slip shows its existing network notice. A pure `output: "export"` build is not assumed to be a goal (see open items).
2. **Check scope (decision B).** The root `npm run check` covers typecheck, lint, guards and all Workspace tests; Requirement 17.2 additionally requires the production build of every application that exists at a Migration step to pass after that step. Whether the production build is folded into `check` or kept as a separate `npm run build` is a design choice.
3. **Defaults reproduce today (decision C).** Station-specific constants become Station_Config fields whose defaults reproduce today's Godwoken Air behaviour, so existing tests pass on defaults. Today's `BlockId` union (`evening`, `late-night`) becomes config-driven block ids with those two as the Godwoken Air defaults.
4. **Proving 458 tests pass (decision D).** A Baseline_Test_Set of today's test ids is captured before the first move and compared after each step through a moved-path map; no baseline test is deleted or skipped; tests that read live content are re-pointed to a frozen fixture copy of today's content.
5. **Machine-specific ComfyUI settings (decision E).** ComfyUI URL and install path may be set in the Station_Config, but `.env.local` variables (`COMFYUI_HOST`, a new `COMFYUI_INSTALL_PATH`) override them. Committed configs leave the install path empty. The host stays loopback-only. Auto start/stop stops only a ComfyUI process the script started.
6. **Tier 3 setup (decision F).** The Music_Setup_Script stays on this machine, forces local routing, installs into the gitignored Comfy_Install_Root at the repo root, lists its plan (python check, venv, comfy-cli, ComfyUI, any custom nodes, the three model files), and in `--dry-run` executes nothing. Because of the license open item, the real run requires an explicit license acknowledgement flag before downloading the model.
7. **Facts on air are never invented (decision G).** Kiro feature tips and Godwoken Air history notes come from owner-written, owner-verified lines in station content, read verbatim or with only a templated wrapper. Community shout-outs come from committed content or moderated listener input, never invented real people.
8. **Name and asset use (decision H).** "Kiro" appears only as plain text; no Kiro logo, mascot or brand asset is added. Fonts are system fonts or open-licensed files.
9. **Clock and grid in UTC (decision I).** The Station_Clock stays UTC and the 24-hour Block_Grid is defined in UTC `HH:MM`.
10. **Config file form.** The Station_Config file form (`station.config.ts` versus `station.json`) is left to design; the schema and validation requirements hold for either.
11. **Core package name.** `packages/station-core` is a working name; design may rename it, but the import alias `@/*` cannot remain app-relative for code shared by two apps (Requirement 1.5).
12. **Spec identifier.** This spec reuses the `requirements-first` feature workflow and is named `station-template`; it supersedes the single-station framing of the `product` steering, which is being updated in the same session.

### Open items (resolve before the dependent work ships)

1. **MiniMax-Music3 weights license (blocks Tier 2 defaults; goes into licensing steering).** Verify that the model weights license allows automatic download by the Music_Setup_Script and the use of generated tracks in a published CC0 or open-source project. Until verified, Tier 1 is the default and generated tracks are not claimed as CC0 (Requirement 12.3).
2. **Pure static export.** Whether each app can ship as a pure `output: "export"` static bundle, or must keep the Next.js route handlers for `/api/time` and `/api/requests/*`, is unresolved; Requirement 13.3 assumes the route handlers remain.
3. **Godwoken Air call sign.** The call sign must be fictional and should be checked against real United States station call signs before launch.
4. **Bundled Tier 1 tracks.** The actual public-domain hymn melodies, period instrumentals (Godwoken Air) and lofi tracks (Kiro Community Radio) are to be sourced later with verified license rows; four already-rendered lofi tracks noted in `.cache/music/` are a content note for Kiro Community Radio only and are not read or moved by this spec.
5. **Guard reach across apps.** Today's guard scripts hard-code the repo-root `public/audio` and `content/licenses.json`; design must decide how the License_Guard and Core_Neutrality_Guard iterate over every app in the Workspace.
