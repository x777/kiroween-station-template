// defineStation (station-template design, "defineStation / createStation"). A station's station.config.ts exports
// `defineStation({...})` so the author gets types, completion and comments; it checks nothing at runtime. Every
// consumer still runs validateStationConfig (createStation and the generation scripts do), because types cannot check
// grid coverage, references, contrast or copy lengths.
import type { StationConfig } from "./schema";

/** Returns its argument unchanged; types only. */
export function defineStation(config: StationConfig): StationConfig {
  return config;
}
