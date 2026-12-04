// station-template tasks 10.7, 10.8 and 13.9: the root .env.example lists what the generation scripts read, and each
// app's own .env.example lists what the running site reads. The guards check the code against these files.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { envExampleNames } from "./hooks/guards.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const read = (file: string) => readFileSync(join(ROOT, file), "utf8");
const RUNTIME = [
  "REQUESTS_HASH_SALT",
  "REQUEST_STORE",
  "KV_REST_API_URL",
  "KV_REST_API_TOKEN",
  "UPSTASH_REDIS_REST_URL",
  "UPSTASH_REDIS_REST_TOKEN",
  "REQUEST_STORE_PREFIX",
  "NEXT_PUBLIC_DEBUG_CLOCK",
];

describe(".env.example", () => {
  it("of the root lists the generation variables and no runtime variable", () => {
    const names = envExampleNames(read(".env.example"));
    expect([...names]).toEqual(expect.arrayContaining(["LLM_PROVIDER", "TTS_PROVIDER", "MUSIC_PROVIDER", "COMFYUI_HOST", "COMFYUI_INSTALL_PATH"]));
    expect(RUNTIME.filter((name) => names.has(name))).toEqual([]);
  });

  it.each(readdirSync(join(ROOT, "apps")))("of %s lists the runtime variables, without a salt and with the debug clock off", (app) => {
    const env = read(`apps/${app}/.env.example`);
    expect([...envExampleNames(env)]).toEqual(expect.arrayContaining(RUNTIME));
    expect(env).toMatch(/^REQUESTS_HASH_SALT=\s*$/m);
    expect(env).toMatch(/^NEXT_PUBLIC_DEBUG_CLOCK=false\s*$/m);
  });
});
