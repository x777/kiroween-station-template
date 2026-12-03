// Config error helpers shared by the validator and the loader, so an author sees one error style for a broken config
// and for a broken content file (station-template design, "Cross-file checks"; Req 4.2, 4.3).
import type { ConfigError } from "./schema";

/** A ConfigError whose message starts with its Field_Path, as every validator and loader error does. */
export function configError(path: string, problem: string): ConfigError {
  return { path, message: `${path}: ${problem}` };
}

/** The errors as printable lines, one problem per line. */
export function formatConfigErrors(errors: readonly ConfigError[]): string {
  return errors.map((e) => `- ${e.message}`).join("\n");
}

/** Thrown by createStation: an invalid config or broken content stops the dev server, the build and the scripts. */
export class StationConfigError extends Error {
  readonly errors: readonly ConfigError[];

  constructor(errors: readonly ConfigError[], subject = "The station config") {
    super(`${subject} has ${errors.length} problem${errors.length === 1 ? "" : "s"}:\n${formatConfigErrors(errors)}`);
    this.name = "StationConfigError";
    this.errors = errors;
  }
}
