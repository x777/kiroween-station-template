# Requirements Document

## Introduction

This spec lets the station make its own music. A language model writes a short brief for each planned instrumental track (title, mood, tempo, instruments); a local music model renders the track from that brief; the track joins the catalog under a CC0 dedication by the project; and the host of the track's block gets an intro that announces the track by name and plays right before it. Everything is pre-generated on the developer's machine with `npm run music:generate`, then `npm run dj:generate`. Nothing is generated per listener.

It builds on the implemented `broadcast-engine`, `ai-dj-tts`, `listener-requests`, `retro-radio-ui` and `local-ollama` specs and does not redefine them:

- LLM access goes through `LlmProvider` and `createLlmProvider` (with the Ollama auto-selection pre-step). This spec adds an optional `complete` method for free-form prompts.
- Copy for intros comes from the existing Segment_Generator (`runGeneration`), Copy_Validator and Fallback_Lines. This spec only adds track intros to the Segment_Plan.
- Licence rows, the closed-world licence index and the licence guard are unchanged. Music stays `CC0-1.0`; the project dedicates its generated tracks to the public domain, as it did with the placeholder tones.
- The scheduler, the Air_Log_Overlay and the Request_Selector keep their rules; this spec adds the pairing of a track intro with its track.

Instrumental only: the station's host talks between tracks, so generated tracks carry no vocals.

## Glossary

- **Track_Brief**: Title, mood, tempo in BPM and instruments of one planned track, with its source (`template` or the LLM provider name).
- **Track_Slot**: A planned track: id `gen-<block>-NN`, Program_Block and a seed derived from the run seed.
- **Template_Brief**: A Track_Brief built only from a fixed word bank, used when the LLM is missing or its output is invalid.
- **MusicProvider**: Interface that renders a caption and section-tag lyrics to WAV or MP3 bytes. Implementations: `comfyui` (MiniMax-Music3 on a local ComfyUI) and a deterministic `mock`.
- **Music_Catalog**: `content/music/tracks.json`, one row per generated track with its brief, file, measured duration, seed, generator and caption.
- **Track_Intro**: A DJ segment of kind `intro` that names one generated track and carries `trackFile`; the schedule places it only right before that track.
- **House_Band**: The fictional artist credited on every generated track, `Godwoken Air House Band`.
- **Render_Cache**: `.cache/music/` (gitignored): saved briefs and rendered audio by request hash, so a long run can resume.

## Requirements

### Requirement 1: Track briefs

**User Story:** As the station owner, I want each track to have a fitting, original name and character, so that the host can announce it and listeners see a real title.

#### Acceptance Criteria

1. THE Music_Generator SHALL plan Track_Slots per Program_Block from counts given on the command line, with ids `gen-<block>-NN` and seeds derived deterministically from the run seed.
2. WHEN the LlmProvider offers `complete`, THE Music_Generator SHALL ask it for one Track_Brief as a JSON object, giving the block's style, the host's tone, the block's tempo range, content rules, a per-slot variety hint, and the titles and title words already used.
3. IF the LlmProvider has no `complete`, fails twice, or returns invalid briefs twice, THEN THE Music_Generator SHALL use a Template_Brief for that slot and record the codes.
4. THE Music_Generator SHALL accept a Track_Brief only when its title has 1 to 6 words of letters (spaces, apostrophes and hyphens allowed, no digits or quotes), is not used by any other music in the catalog, does not contain the station name or a host's display name, contains no Banned_Term, its tempo lies in the block's range, and it has 1 to 5 distinct short instruments.
5. FOR ALL Track_Slots and LLM outputs, THE Music_Generator SHALL return exactly one valid Track_Brief per slot with titles unique across the catalog (brief validity property).

### Requirement 2: Instrumental rendering

**User Story:** As the station owner, I want the tracks made on my own PC from those briefs, so that no paid service is involved and the music matches the briefs.

#### Acceptance Criteria

1. THE Music_Generator SHALL render each brief through the MusicProvider interface with a caption built from the brief and lyrics made only of section tags.
2. THE caption SHALL state that the track is instrumental with no vocals, singing or spoken words, and SHALL carry the brief's tempo, mood and instruments; it SHALL NOT carry the title.
3. WHEN rendering succeeds, THE Music_Generator SHALL measure the returned WAV or MP3 and name the file `public/audio/music/<trackId>.<format>`.
4. IF the provider fails, times out, or returns audio that cannot be measured or is shorter than `MUSIC_MIN_MS` or longer than `MUSIC_MAX_MS`, THEN THE Music_Generator SHALL write no file for that track and record the outcome in the report.
5. THE `comfyui` provider SHALL accept only a ComfyUI on this machine (localhost, 127.0.0.0/8, ::1), SHALL check that the MiniMax-Music3 nodes and model files are available before rendering, and SHALL give up on a job after a duration-based timeout.
6. THE `mock` provider SHALL return deterministic audio computed only from the request, so tests and machines without a GPU need no model.

### Requirement 3: Catalog commit

**User Story:** As the station owner, I want generated tracks to be legal, listed and playable automatically, so that the radio plays them without hand edits.

#### Acceptance Criteria

1. FOR every written track, THE Music_Generator SHALL add exactly one licence row (`kind` music, `CC0-1.0`, the CC0 deed as `sourceUrl`, `allowed: true`, `generator` naming provider and model, notes saying it is machine-generated) and exactly one playlist entry in its block with the measured duration.
2. A re-render SHALL replace the earlier render of the same track id; a failed re-render SHALL keep the earlier track; tracks outside the run and hand-added music SHALL stay unchanged.
3. THE Music_Generator SHALL write the Music_Catalog and a generation report, and SHALL change nothing under `public/` or `content/` until every planned track was tried.
4. WHERE `--replace-placeholders` is given, THE Music_Generator SHALL remove placeholder music (rows, playlist entries and files) of every block that has generated music, and never placeholder idents or beds.
5. THE Music_Generator SHALL save the briefs before rendering and keep rendered audio in the Render_Cache, so that running the same command again resumes without rendering finished tracks; `--briefs-only` SHALL stop after saving the briefs; `--new-briefs` SHALL discard saved briefs.

### Requirement 4: Track intros

**User Story:** As a listener, I want the host to introduce the song that is about to play, so that the station feels hosted.

#### Acceptance Criteria

1. WHEN the Music_Catalog lists a track that is an approved Catalog_Track of its block, THE Segment_Plan SHALL contain exactly one Track_Intro for it, from the persona of that block, with Allowed_Mentions equal to the track's title and artist and a `trackFile` link.
2. THE Segment_Plan SHALL append Track_Intros after the generic items, so generic items keep their ids, order and random draws.
3. THE Copy_Prompt of a Track_Intro SHALL include a note with the track's title, artist, mood, tempo and instruments and ask the host to introduce it by name.
4. THE Segment_Generator SHALL write `trackFile` on the manifest row and the script of every Track_Intro; when the copy is rejected, the persona's intro Fallback_Line SHALL be used, which names no track.

### Requirement 5: Pairing in the schedule

**User Story:** As a listener, I want the announced song to be the song that plays, so that the host never names the wrong track.

#### Acceptance Criteria

1. WHEN the scheduler places a Track_Intro, THE scheduler SHALL place its track immediately after it, in the same block, and SHALL mark the DJ item with `introFor` equal to the track file.
2. THE scheduler SHALL never use a Track_Intro as a generic DJ segment and SHALL ignore Track_Intros whose track is not approved music of the segment's block.
3. IF no usable Track_Intro exists, THEN THE scheduler SHALL produce the same schedule as before this spec.

### Requirement 6: Requests keep announced tracks

**User Story:** As a listener, I want my request to air without the host announcing a different song first.

#### Acceptance Criteria

1. THE Request_Selector SHALL never choose, as an Air_Slot, the music item that directly follows a DJ item with `introFor`.

### Requirement 7: Disclosure and licensing

**User Story:** As the station owner, I want listeners told that the music is machine-generated, so that the station is honest and meets the model's terms.

#### Acceptance Criteria

1. WHILE the catalog holds allowed generated music, THE Radio_UI SHALL show visible text saying the music is machine-generated by the station, naming the model, and dedicated CC0.
2. THE licensing steering and the README SHALL state when generated music is allowed and how it is recorded.

### Requirement 8: Testing and safety

#### Acceptance Criteria

1. THE brief, caption, catalog and generation logic SHALL live in `src/lib/music` and be testable without Ollama, ComfyUI, a GPU or the network.
2. Every environment variable this feature reads (`MUSIC_PROVIDER`, `COMFYUI_HOST`) SHALL be listed in `.env.example`, and concrete MusicProviders SHALL be constructed only in the music factory.
