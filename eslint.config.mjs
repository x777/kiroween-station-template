import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import { defineConfig, globalIgnores } from "eslint/config";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([".next/**", "out/**", "coverage/**", "next-env.d.ts", "kiro-logs/**"]),
  {
    // Broadcast logic stays pure: no React, Next.js or browser globals (Req 10.1, 10.2).
    files: ["src/lib/**/*.{ts,tsx,mts,js,mjs}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "react", message: "src/lib must stay pure: no React." },
            { name: "react-dom", message: "src/lib must stay pure: no React." },
            { name: "next", message: "src/lib must stay pure: no Next.js." },
          ],
          patterns: [
            { group: ["next/*", "react/*", "react-dom/*"], message: "src/lib must stay pure." },
          ],
        },
      ],
      "no-restricted-globals": [
        "error",
        ...["window", "document", "navigator", "localStorage", "sessionStorage", "speechSynthesis", "Audio"].map(
          (name) => ({ name, message: "src/lib must not use browser globals; inject them instead." }),
        ),
      ],
    },
  },
  {
    // DJ logic and provider interfaces also stay free of file and process access (ai-dj-tts Req 10.6, 12.5).
    files: ["src/lib/dj/**/*.{ts,tsx,mts,js,mjs}", "src/lib/music/**/*.{ts,tsx,mts,js,mjs}", "src/lib/providers/**/types.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "react", message: "src/lib must stay pure: no React." },
            { name: "react-dom", message: "src/lib must stay pure: no React." },
            { name: "next", message: "src/lib must stay pure: no Next.js." },
            ...["node:fs", "fs", "node:fs/promises", "fs/promises", "node:child_process", "child_process"].map((name) => ({
              name,
              message: "src/lib/dj and provider interfaces must not touch files or processes; inject ports instead.",
            })),
          ],
          patterns: [
            { group: ["next/*", "react/*", "react-dom/*"], message: "src/lib must stay pure." },
          ],
        },
      ],
    },
  },
  {
    // Request logic stays pure: no crypto, files, providers, React or Next.js (listener-requests Req 10.6, 10.7).
    // Hashing and ids come through an injected CryptoPort.
    files: ["src/lib/requests/**/*.{ts,tsx,mts,js,mjs}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "react", message: "src/lib must stay pure: no React." },
            { name: "react-dom", message: "src/lib must stay pure: no React." },
            { name: "next", message: "src/lib must stay pure: no Next.js." },
            ...["node:crypto", "crypto"].map((name) => ({
              name,
              message: "src/lib/requests must not use crypto directly; inject a CryptoPort.",
            })),
            ...["node:fs", "fs", "node:fs/promises", "fs/promises"].map((name) => ({
              name,
              message: "src/lib/requests must not touch files; the route handlers load content.",
            })),
          ],
          patterns: [
            { group: ["next/*", "react/*", "react-dom/*"], message: "src/lib must stay pure." },
            {
              group: ["@/lib/providers", "@/lib/providers/*", "**/lib/providers", "**/lib/providers/*"],
              message: "No LLM/TTS provider while serving a request (listener-requests Req 10.6).",
            },
          ],
        },
      ],
    },
  },
  {
    // UI never constructs or calls LLM/TTS providers (ai-dj-tts Req 12.4).
    files: ["app/**/*.{ts,tsx,mts,js,mjs}", "src/components/**/*.{ts,tsx,mts,js,mjs}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/lib/providers", "@/lib/providers/*", "**/lib/providers", "**/lib/providers/*"],
              message: "UI must not import LLM/TTS providers (no provider calls while serving listeners).",
            },
          ],
        },
      ],
    },
  },
]);
