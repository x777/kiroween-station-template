// TTS_Factory (Req 6.1 to 6.3): the only place that constructs a concrete TtsProvider.
import type { FetchLike } from "../http";
import { safeValue, type Env } from "../llm/factory";
import { CloudflareTtsProvider } from "./cloudflare";
import { KokoroTtsProvider } from "./kokoro";
import { MockTtsProvider } from "./mock";
import { PiperTtsProvider, type SpawnLike } from "./piper";
import type { TtsProvider } from "./types";

export const TTS_REQUIRED_ENV = {
  cloudflare: ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN", "CLOUDFLARE_TTS_MODEL"],
  piper: ["PIPER_BIN", "PIPER_VOICE_MODEL"],
  kokoro: ["KOKORO_PYTHON", "KOKORO_MODEL", "KOKORO_VOICES"],
} as const;

/** Piper variables that must point to an existing file. */
const PIPER_FILES = ["PIPER_BIN", "PIPER_VOICE_MODEL"] as const;
/** Kokoro variables that must point to an existing file. */
const KOKORO_FILES = ["KOKORO_PYTHON", "KOKORO_MODEL", "KOKORO_VOICES"] as const;

const present = (v: string | undefined): v is string => typeof v === "string" && v.trim() !== "";

export function createTtsProvider(
  env: Env,
  log: (msg: string) => void,
  probe: { fileExists(path: string): boolean },
  deps: { fetch?: FetchLike; spawn?: SpawnLike } = {},
): TtsProvider {
  const raw = env.TTS_PROVIDER;
  const name = (raw ?? "").trim().toLowerCase();
  if (name === "mock") {
    log("TTS: using the mock (text-only segments, TTS_PROVIDER=mock).");
    return new MockTtsProvider();
  }
  if (name !== "cloudflare" && name !== "piper" && name !== "kokoro") {
    log(
      raw === undefined || raw.trim() === ""
        ? "Warning: TTS_PROVIDER is unset; using the mock TTS."
        : `Warning: TTS_PROVIDER=${safeValue(raw, env)} is not one of cloudflare, piper, kokoro, mock; using the mock TTS.`,
    );
    return new MockTtsProvider();
  }
  const missing = TTS_REQUIRED_ENV[name].find((k) => !present(env[k]));
  if (missing) {
    log(`Warning: TTS_PROVIDER=${name} needs ${missing}, which is not set; using the mock TTS.`);
    return new MockTtsProvider();
  }
  if (name === "piper") {
    const absent = PIPER_FILES.find((k) => !probe.fileExists(env[k]!.trim()));
    if (absent) {
      log(`Warning: TTS_PROVIDER=piper but the file in ${absent} does not exist; using the mock TTS.`);
      return new MockTtsProvider();
    }
    log("TTS: using piper.");
    return new PiperTtsProvider({ bin: env.PIPER_BIN!.trim(), model: env.PIPER_VOICE_MODEL!.trim() }, deps.spawn ? { spawn: deps.spawn } : {});
  }
  if (name === "kokoro") {
    const absent = KOKORO_FILES.find((k) => !probe.fileExists(env[k]!.trim()));
    if (absent) {
      log(`Warning: TTS_PROVIDER=kokoro but the file in ${absent} does not exist; using the mock TTS.`);
      return new MockTtsProvider();
    }
    log("TTS: using kokoro.");
    return new KokoroTtsProvider(
      { python: env.KOKORO_PYTHON!.trim(), model: env.KOKORO_MODEL!.trim(), voices: env.KOKORO_VOICES!.trim() },
      deps.spawn ? { spawn: deps.spawn } : {},
    );
  }
  log("TTS: using cloudflare.");
  return new CloudflareTtsProvider(
    { accountId: env.CLOUDFLARE_ACCOUNT_ID!.trim(), apiToken: env.CLOUDFLARE_API_TOKEN!.trim(), model: env.CLOUDFLARE_TTS_MODEL!.trim() },
    deps.fetch ? { fetch: deps.fetch } : {},
  );
}
