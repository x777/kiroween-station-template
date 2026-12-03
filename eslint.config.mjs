import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import { defineConfig, globalIgnores } from "eslint/config";

// Shared code lives in the core package and each station in apps/<app>/. An app's own src/ follows the same rules as the
// core's, so code keeps them wherever it sits.
const CORE = "packages/station-core/";
/** @param {string[]} globs globs under a src/ folder's package */
const appsAndCore = (...globs) => globs.flatMap((glob) => [`apps/*/${glob}`, `${CORE}${glob}`]);
const SOURCE = "{ts,tsx,mts,js,mjs}";

const PURE_PATHS = [
  { name: "react", message: "src/lib must stay pure: no React." },
  { name: "react-dom", message: "src/lib must stay pure: no React." },
  { name: "next", message: "src/lib must stay pure: no Next.js." },
];
const PURE_PATTERNS = [{ group: ["next/*", "react/*", "react-dom/*"], message: "src/lib must stay pure." }];

// The request blocks: lib/requests bans all of these, lib/requests/server all but the crypto paths.
const REQUEST_CRYPTO_PATHS = ["node:crypto", "crypto"].map((name) => ({
  name,
  message: "src/lib/requests must not use crypto directly; inject a CryptoPort (only lib/requests/server may hash).",
}));
const REQUEST_FS_PATHS = ["node:fs", "fs", "node:fs/promises", "fs/promises"].map((name) => ({
  name,
  message: "src/lib/requests must not touch files; the route handlers load content.",
}));
const REQUEST_PATTERNS = [
  ...PURE_PATTERNS,
  {
    // Any path to the providers folder: the app alias (@/lib/providers/...), a path through lib/
    // (@station/core/lib/providers/...) or a relative path inside the core (../providers/...).
    group: ["**/providers", "**/providers/*"],
    message: "No LLM/TTS provider while serving a request (listener-requests Req 10.6).",
  },
];

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores(["**/.next/**", "**/out/**", "coverage/**", "**/next-env.d.ts", "kiro-logs/**"]),
  { settings: { next: { rootDir: ["apps/*/"] } } },
  {
    // Broadcast logic stays pure: no React, Next.js or browser globals (Req 10.1, 10.2).
    files: appsAndCore(`src/lib/**/*.${SOURCE}`),
    rules: {
      "no-restricted-imports": ["error", { paths: PURE_PATHS, patterns: PURE_PATTERNS }],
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
    files: appsAndCore(`src/lib/dj/**/*.${SOURCE}`, `src/lib/music/**/*.${SOURCE}`, "src/lib/providers/**/types.ts"),
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            ...PURE_PATHS,
            ...["node:fs", "fs", "node:fs/promises", "fs/promises", "node:child_process", "child_process"].map((name) => ({
              name,
              message: "src/lib/dj and provider interfaces must not touch files or processes; inject ports instead.",
            })),
          ],
          patterns: PURE_PATTERNS,
        },
      ],
    },
  },
  {
    // Request logic stays pure: no crypto, files, providers, React or Next.js (listener-requests Req 10.6, 10.7).
    // Hashing and ids come through an injected CryptoPort, and env values are passed in. The server context
    // (lib/requests/server, next block) is the one exception for crypto and env.
    files: appsAndCore(`src/lib/requests/**/*.${SOURCE}`),
    rules: {
      "no-restricted-imports": ["error", { paths: [...PURE_PATHS, ...REQUEST_CRYPTO_PATHS, ...REQUEST_FS_PATHS], patterns: REQUEST_PATTERNS }],
      "no-restricted-properties": [
        "error",
        { object: "process", property: "env", message: "src/lib/requests must not read process.env; lib/requests/server passes env values in." },
      ],
    },
  },
  {
    // lib/requests/server is the Request_API's server context: it alone may hash with node:crypto and read
    // process.env (station-template task 4.3, Req 8.4). Files, providers, React and Next.js stay banned there.
    files: appsAndCore(`src/lib/requests/server/**/*.${SOURCE}`),
    rules: {
      "no-restricted-imports": ["error", { paths: [...PURE_PATHS, ...REQUEST_FS_PATHS], patterns: REQUEST_PATTERNS }],
      "no-restricted-properties": "off",
    },
  },
  {
    // UI never constructs or calls LLM/TTS providers (ai-dj-tts Req 12.4).
    files: [`apps/*/app/**/*.${SOURCE}`, ...appsAndCore(`src/components/**/*.${SOURCE}`)],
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
  {
    // The core reaches its own modules through relative paths, never an app's @/* alias, which would resolve
    // against the importing app's src/ (station-template Req 1.5). A separate rule from the purity blocks'
    // no-restricted-imports: ESLint replaces a rule's options per matching block, so one rule could not hold both.
    files: [`${CORE}**/*.${SOURCE}`],
    rules: {
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/*"],
              message: "packages/station-core must not use the app alias @/*; import core modules through a relative path.",
            },
          ],
        },
      ],
    },
  },
]);
