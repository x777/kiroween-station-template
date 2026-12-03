// Feature: station-template, Property 1: Validator totality
// For all inputs (arbitrary JSON-like values, valid configs and single-field mutations of a valid config),
// validateStationConfig returns exactly one of a typed validated config or a non-empty list of ConfigError, never
// both and never neither, and never throws. Validates: Requirements 4.1, 4.2, 4.4, 4.5.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { NUM_RUNS } from "../scheduler/testing/helpers";
import { arbFieldReplacement, arbInvalidCase, arbStationConfig } from "./testing/arbitraries";
import { validateStationConfig, type ConfigValidation } from "./validate";

type Input = { kind: "valid" | "invalid" | "any"; value: unknown };

const arbInput: fc.Arbitrary<Input> = fc.oneof(
  fc.anything().map((value): Input => ({ kind: "any", value })),
  fc.jsonValue().map((value): Input => ({ kind: "any", value })),
  arbStationConfig.map((value): Input => ({ kind: "valid", value })),
  arbInvalidCase.map(({ config }): Input => ({ kind: "invalid", value: config })),
  arbFieldReplacement.map((value): Input => ({ kind: "any", value })),
);

describe("validateStationConfig", () => {
  it("Property 1: returns exactly one of a typed config or a non-empty Field_Path error list, and never throws", () => {
    fc.assert(
      fc.property(arbInput, ({ kind, value }) => {
        let result: ConfigValidation | undefined;
        expect(() => (result = validateStationConfig(value))).not.toThrow();
        const r = result!;
        if (r.ok) {
          expect(Object.keys(r).sort()).toEqual(["config", "ok"]);
          expect(r.config).toBe(value);
        } else {
          expect(Object.keys(r).sort()).toEqual(["errors", "ok"]);
          expect(r.errors.length).toBeGreaterThan(0);
          for (const e of r.errors) {
            expect(Object.keys(e).sort()).toEqual(["message", "path"]);
            expect(e.path).not.toBe("");
            expect(e.message.startsWith(`${e.path}: `), e.message).toBe(true);
            expect(e.message.length).toBeGreaterThan(e.path.length + 2);
          }
        }
        // A valid config is accepted (Req 4.1); a recorded single-field break is rejected (Req 4.2).
        if (kind === "valid") expect(r.ok ? [] : r.errors.map((e) => e.message)).toEqual([]);
        if (kind === "invalid") expect(r.ok).toBe(false);
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
