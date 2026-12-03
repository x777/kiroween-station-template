import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ROOT } from "../../test/dj-content";
import { debugClockEnabled } from "./debug-clock";

describe("debug clock flag (Req 13.3, 13.5)", () => {
  it("is enabled only for the exact string true", () => {
    expect(debugClockEnabled("true")).toBe(true);
    for (const v of [undefined, "", "false", "TRUE", "1", " true", "yes"]) expect(debugClockEnabled(v)).toBe(false);
  });

  it(".env.example lists NEXT_PUBLIC_DEBUG_CLOCK=false", () => {
    const env = readFileSync(join(ROOT, ".env.example"), "utf8");
    expect(env).toMatch(/^NEXT_PUBLIC_DEBUG_CLOCK=false\s*$/m);
  });
});
