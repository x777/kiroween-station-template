// npm run station:literals: writes apps/<app>/station.literals.json for every station app, from its station.config.ts. The
// neutrality guard (scripts/hooks/run-guards.mjs) reads those files; each app has a test that fails when its file is stale.
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { stationLiterals } from "../packages/station-core/src/lib/config/literals";
import type { StationConfig } from "../packages/station-core/src/lib/config/schema";

const apps = fileURLToPath(new URL("../apps/", import.meta.url));

async function main() {
  for (const app of readdirSync(apps)) {
    const config = `${apps}${app}/station.config.ts`;
    if (!existsSync(config)) continue;
    const { default: station } = (await import(pathToFileURL(config).href)) as { default: StationConfig };
    const file = `${apps}${app}/station.literals.json`;
    writeFileSync(file, `${JSON.stringify(stationLiterals(station), null, 2)}\n`);
    console.log(`apps/${app}/station.literals.json`);
  }
}

void main();
