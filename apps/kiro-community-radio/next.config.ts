import type { NextConfig } from "next";
import { fileURLToPath } from "node:url";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // @station/core ships TypeScript source (packages/station-core), so Next compiles it with the app.
  transpilePackages: ["@station/core"],
  // The workspace root, where npm installs the shared dependencies and links the core.
  turbopack: { root: fileURLToPath(new URL("../../", import.meta.url)) },
};

export default nextConfig;
