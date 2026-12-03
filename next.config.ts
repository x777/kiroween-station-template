import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // @station/core ships TypeScript source (packages/station-core), so Next compiles it with the app.
  transpilePackages: ["@station/core"],
};

export default nextConfig;
