// The words and numbers that belong to one station (station-template Req 2.2): no core source file may hold them. The
// neutrality guard reads them from each app's station.literals.json, which `npm run station:literals` writes, because the
// guard runs with plain Node and cannot load a station.config.ts. Pure.
import type { StationConfig } from "./schema";

export interface StationLiterals {
  strings: string[];
  numbers: number[];
}

export function stationLiterals(config: StationConfig): StationLiterals {
  const { name, callSign } = config.identity;
  return {
    strings: [...new Set([name, callSign, ...config.personas.map((p) => p.id), ...config.personas.map((p) => p.displayName)])],
    numbers: [config.dial.station],
  };
}
