// Feature: station-template, Property 2: Invalid config names the mutated field
// For all valid configs and every mutation from the catalogue of single-field invalid mutations (dial out of band or
// off-step, bad HH:MM, duplicate start, unknown persona id, unknown theme name, undeclared segment kind, low-contrast
// colour pair, non-positive request limit, non-loopback ComfyUI url, over-long notice or guide copy),
// validateStationConfig fails with at least one ConfigError whose path equals the mutated Field_Path and whose
// message is non-empty. Validates: Requirements 4.2, 5.2, 18.2.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { NUM_RUNS } from "../scheduler/testing/helpers";
import { arbInvalidCase } from "./testing/arbitraries";
import { validateStationConfig } from "./validate";

describe("validateStationConfig", () => {
  it("Property 2: a config with one broken field fails with an error at that field's Field_Path", () => {
    fc.assert(
      fc.property(arbInvalidCase, ({ name, config, path }) => {
        const result = validateStationConfig(config);
        expect(result.ok, name).toBe(false);
        if (result.ok) return;
        const atPath = result.errors.filter((e) => e.path === path);
        expect(atPath.length, `${name}: no error at ${path}; got ${result.errors.map((e) => e.message).join(" | ")}`).toBeGreaterThan(0);
        for (const e of atPath) expect(e.message.slice(path.length + 2).trim()).not.toBe("");
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
