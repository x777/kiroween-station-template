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
]);
