# Design Document: Local Ollama DJ copy

## Overview

```
npm run dj:generate / npm run ollama:setup
  └─ scripts/ollama-probe.ts       (I/O: node:os, nvidia-smi, GET /api/tags, ollama pull)
       └─ resolveOllamaEnv()        src/lib/providers/llm/ollama-select.ts (pure, ports injected)
            └─ selectOllamaModel()  Hardware_Profile + Installed_Models + Model_Catalog -> selection
  └─ createLlmProvider(env)        factory: LLM_PROVIDER=ollama -> OllamaLlmProvider (loopback only)
       └─ runGeneration()           unchanged; network=false so no rate limit
```

The factory stays synchronous and does no I/O. Auto-selection is an async pre-step that rewrites `OLLAMA_MODEL` in a copy of the env before the factory runs. When the pre-step cannot pick an installed model it blanks `OLLAMA_MODEL`, and the factory then falls back to the mock with its single warning (ai-dj-tts Property 3 stays true).

## Modules

### `src/lib/providers/llm/ollama-select.ts` (pure)

- `parseOllamaHost(raw)`: `{ ok: true, url } | { ok: false, reason }`. Empty means `http://127.0.0.1:11434`. No scheme means `http://`. No port means `11434`. `0.0.0.0` and `::` map to the loopback address of the same family. Only `http:`/`https:` and Loopback_Hosts are accepted. Paths are dropped.
- `memoryBudget(hw)`: implements Req 2.2 with these constants: `VRAM_USABLE_FRACTION = 0.85`, `VRAM_RESERVE_BYTES = 512 MiB`, `UNIFIED_GPU_FRACTION = 0.6`, `CPU_RAM_FRACTION = 0.5`, `RAM_RESERVE_BYTES = 1 GiB`, `CPU_MAX_MODEL_BYTES = 6 GiB`. Negative budgets clamp to 0. Taking the maximum of both budgets makes the budget monotonic in RAM and VRAM.
- `eligibility(model)`: `"ok" | "remote" | "not-text" | "unsafe-variant" | "bad-size"`.
- `selectOllamaModel(hw, installed, catalog = OLLAMA_CATALOG)`: sorts eligible models by size descending then name ascending, takes the first that fits; else the best catalog entry; else `{ ok: false }`. Adds `upgrade` when the best fitting catalog entry is more than 1.5x the chosen installed size.
- `resolveOllamaEnv(env, log, ports)`: Req 2.1, 2.8 to 2.10. Ports: `listModels(hostUrl) => Promise<InstalledModel[] | undefined>` and `hardware() => Promise<HardwareProfile>`. Returns a new env object, never mutates the input.

`OLLAMA_CATALOG` is the Qwen3 ladder from the Ollama library (Apache-2.0): `qwen3:0.6b` 523 MB, `qwen3:1.7b` 1.4 GB, `qwen3:4b` 2.5 GB, `qwen3:8b` 5.2 GB, `qwen3:14b` 9.3 GB, `qwen3:32b` 20 GB.

### `src/lib/providers/llm/ollama.ts`

`OllamaLlmProvider` (`name = "ollama"`, `network = false`) uses the shared `postWithTimeout`. Body: `{ model, messages: [system, user], stream: false, think: false, keep_alive: "10m", options: { temperature: 0.7, num_predict: maxTokens(prompt) } }`. `stripThinking` removes closed `<think>` blocks and, for an unclosed opening tag, everything after it.

### `scripts/ollama-probe.ts` (I/O)

- `probeHardware()`: `os.totalmem()`, `os.cpus().length`; on `darwin`/`arm64` unified memory with no discrete GPU; otherwise `nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits` with a 5 s timeout, parsed by the pure `parseNvidiaSmi`. Any failure means no GPU (CPU budget only).
- `listOllamaModels(hostUrl)`: `GET /api/tags` with a 3 s timeout, parsed by the pure `parseTags`; `undefined` when unreachable.
- `scripts/ollama-setup.ts`: Req 3, using the same functions.

## Correctness properties

Each property is a fast-check test, 100 runs.

1. **Fits the budget.** For any Hardware_Profile and Installed_Models, an `ok` selection's size is at most `memoryBudget(hw).bytes`. (Req 2.3)
2. **Never an excluded model; installed first.** The chosen model is never remote, non-text or an unsafe variant; when any Eligible_Model fits, the choice is installed and no Eligible_Model that fits is larger. (Req 2.4, 2.5)
3. **Order-independent.** Shuffling Installed_Models gives the same selection. (Req 2.7)
4. **Monotonic in memory.** Adding RAM or VRAM never makes the chosen size smaller and never turns `ok` into not ok. (Req 2.7)
5. **Loopback only.** `parseOllamaHost` accepts a host if and only if it resolves to a Loopback_Host, and an accepted URL always has an explicit port and no path. (Req 1.1, 1.2)

## Error handling

| Situation | Result |
| --- | --- |
| Ollama not running | one warning (`start it with "ollama serve"`), mock LLM |
| Auto_Mode, nothing installed fits | one warning naming `npm run ollama:setup -- --pull`, mock LLM |
| Explicit `OLLAMA_MODEL` not installed | one warning naming `ollama pull <model>`, mock LLM |
| Non-loopback `OLLAMA_HOST` | factory warning, mock LLM |
| Chat request fails or times out | `llm-error` / `llm-timeout`, existing fallback copy (ai-dj-tts) |
