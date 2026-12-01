# Requirements Document

## Introduction

This spec adds a fully local way to write DJ copy: an `ollama` LlmProvider that talks only to an Ollama server on the same machine, plus automatic model selection that looks at the PC (RAM, GPU memory, Apple unified memory) and at the models already installed in Ollama, and picks one that fits.

It builds on the implemented `ai-dj-tts` spec and does not redefine it. The `LlmProvider` interface, `createLlmProvider`, `runGeneration`, Copy_Validator, fallback copy and the Segment_Manifest stay as they are; this spec adds one provider name (`ollama`) and a pre-step in `npm run dj:generate`. LLM calls still happen only at build/pre-generation time, never per listener request. Speech stays with the existing TTS providers (local Piper or the mock); Ollama does not do TTS.

Nothing here needs a key, a paid service or a network connection beyond the local machine. Tests never need Ollama to be running.

## Glossary

- **Ollama_Server**: A local Ollama HTTP server (default `http://127.0.0.1:11434`).
- **Ollama_Host**: The base URL taken from `OLLAMA_HOST`, normalized as Ollama itself does (`0.0.0.0` means this machine, missing scheme means `http`, missing port means `11434`).
- **Loopback_Host**: `localhost`, any `127.0.0.0/8` address, or `::1`.
- **Hardware_Profile**: Total RAM in bytes, CPU core count, the GPUs with their VRAM in bytes, and whether memory is unified (Apple Silicon).
- **Installed_Model**: A row from the Ollama_Server's `GET /api/tags`: name, size in bytes, optional capabilities, optional remote marker.
- **Model_Catalog**: A fixed, ordered list of pullable Apache-2.0 models with approximate sizes, used when nothing installed fits.
- **Memory_Budget**: The largest model size, in bytes, the selector allows on this Hardware_Profile, and where it runs (`gpu` or `cpu`).
- **Eligible_Model**: An Installed_Model that can generate text, runs locally, and is not an uncensored or abliterated variant.
- **Model_Selector**: The pure function that maps a Hardware_Profile, Installed_Models and the Model_Catalog to a selection.
- **Auto_Mode**: `OLLAMA_MODEL` empty or `auto`.

## Requirements

### Requirement 1: Local-only Ollama provider

**User Story:** As the station owner, I want DJ copy written by a model on my own machine, so that no text leaves it and no key is needed.

#### Acceptance Criteria

1. WHEN `LLM_PROVIDER` is `ollama` (case-insensitive, trimmed) and `OLLAMA_MODEL` names a model and Ollama_Host is a Loopback_Host, THE LLM_Factory SHALL return an LlmProvider named `ollama`.
2. IF Ollama_Host is not a Loopback_Host or cannot be parsed, THEN THE LLM_Factory SHALL return the Mock_LlmProvider and log exactly one warning that names the reason and contains no secret.
3. IF `LLM_PROVIDER` is `ollama` and `OLLAMA_MODEL` is in Auto_Mode when the factory runs (no pre-step resolved it), THEN THE LLM_Factory SHALL return the Mock_LlmProvider and log exactly one warning naming `OLLAMA_MODEL`.
4. THE ollama provider SHALL send `POST <Ollama_Host>/api/chat` with the rendered system and user prompt, `stream: false`, `think: false`, a temperature and a token limit derived from the prompt's `maxWords`.
5. THE ollama provider SHALL remove any `<think>...</think>` block from the reply and SHALL treat an empty remainder as `llm-error`.
6. THE ollama provider SHALL report `network: false`, so the network rate limit (ai-dj-tts Req 2.8) does not apply, and SHALL use a timeout of `OLLAMA_TIMEOUT_MS = 120000` to allow model loading.
7. WHEN the Ollama_Server answers with an HTTP error, an unparsable body, or not at all within the timeout, THE ollama provider SHALL return `llm-error` or `llm-timeout`, so the existing fallback copy path applies.
8. THE Segment_Manifest codec SHALL accept `ollama` as an `llm` value.

### Requirement 2: Hardware-aware automatic model selection

**User Story:** As the station owner, I want the right model picked for my PC when generation starts, so that I do not have to know how much VRAM a model needs.

#### Acceptance Criteria

1. WHEN `npm run dj:generate` starts with `LLM_PROVIDER=ollama` and Auto_Mode, THE generator SHALL read the Hardware_Profile and the Installed_Models before constructing the LlmProvider, select a model with the Model_Selector, and pass it to the factory.
2. THE Model_Selector SHALL compute the Memory_Budget as the larger of a GPU budget (85% of the largest GPU's VRAM minus 512 MiB, or 60% of RAM minus 1 GiB on unified memory) and a CPU budget (half of RAM minus 1 GiB, capped at 6 GiB), with placement `gpu` when the GPU budget is the larger one.
3. THE Model_Selector SHALL choose only a model whose size is at most the Memory_Budget.
4. THE Model_Selector SHALL never choose a remote (`:cloud` or `remote_host`) model, a model without the `completion` capability (or, when capabilities are not reported, an embedding model by name), or a model whose name marks it as abliterated, heretic, uncensored, NSFW or jailbreak.
5. WHEN at least one Eligible_Model fits, THE Model_Selector SHALL choose the largest one, breaking ties by name, so no download is needed.
6. WHEN no Eligible_Model fits, THE Model_Selector SHALL recommend the largest Model_Catalog entry that fits, marked as needing a pull; IF none fits, THEN it SHALL return no selection with a reason.
7. THE Model_Selector SHALL be deterministic and independent of the order of Installed_Models, and SHALL never choose a smaller model when RAM or VRAM grows and everything else stays the same.
8. WHEN the chosen installed model is much smaller (less than two thirds) than the best fitting Model_Catalog entry, THE generator SHALL log a one-line upgrade hint.
9. IF the Ollama_Server is not reachable, or the selection needs a pull, THEN THE generator SHALL log one warning that says what to do and continue on the Mock_LlmProvider.
10. WHEN `OLLAMA_MODEL` names a model, THE generator SHALL use it as given if it is installed (a missing `:latest` tag matches), and otherwise SHALL warn and continue on the Mock_LlmProvider.

### Requirement 3: Setup command

**User Story:** As the station owner, I want one command that shows what my PC can run and fetches the model, so that the first run works.

#### Acceptance Criteria

1. THE command `npm run ollama:setup` SHALL print the Hardware_Profile, the Memory_Budget, the Installed_Models with eligibility, and the selection with its reason.
2. WHEN run with `--pull` and the selection needs a pull, THE command SHALL run `ollama pull <model>`; without `--pull` it SHALL only print the command to run.
3. THE command SHALL exit with code 0 when a model is selected and available, and 1 otherwise.

### Requirement 4: Safety and testing

1. THE Model_Selector, host parsing and provider SHALL be testable without Ollama, a GPU or the network; hardware and server access go through injected ports.
2. Hardware probing (`node:os`, `nvidia-smi`, `child_process`) SHALL live in `scripts/`, not in `src/lib`.
3. Every environment variable this feature reads (`OLLAMA_HOST`, `OLLAMA_MODEL`) SHALL be listed in `.env.example`.
4. Concrete `OllamaLlmProvider` instances SHALL be constructed only in the LLM_Factory (the provider-construction guard covers it).
