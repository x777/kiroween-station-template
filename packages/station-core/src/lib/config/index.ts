// @station/core/config: the Config_Schema types, defineStation for station.config.ts files, the pure Config_Validator,
// the Block_Grid adapter and createStation (station-template design, "Station_Config" and "Config_Validator").
import { validateStationConfig } from "./validate";

export type * from "./schema";
export { defineStation } from "./define-station";
export { describeValue, fieldPath, isLoopbackUrl, validateStationConfig, type ConfigValidation } from "./validate";
export { blockGridOf, blockThemesOf, normalizedGridOf, type BlockGrid, type GridBlock } from "./block-grid";
export { createStation, type ResolvedSkin, type Station } from "./create-station";
export { personaJson } from "./persona-merge";
export { configError, formatConfigErrors, StationConfigError } from "./errors";
export { parseStationLines, type LinesFileResult } from "./lines-file";

/**
 * The `station:validate` helper: the validator's verdict as printable lines, so a test can assert
 * `expect(stationValidate(config).problems).toEqual([])` and read every Field_Path problem when it fails (Req 18.2).
 */
export function stationValidate(config: unknown): { ok: boolean; problems: string[] } {
  const result = validateStationConfig(config);
  return result.ok ? { ok: true, problems: [] } : { ok: false, problems: result.errors.map((e) => e.message) };
}
