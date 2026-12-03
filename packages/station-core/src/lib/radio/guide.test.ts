import { describe, expect, it } from "vitest";
import { GUIDE_STEP_MAX } from "./constants";
import { GUIDE_ORDER } from "./guide";
import { GUIDE_TEXT } from "../../test/legacy-station";

describe("guide text (Req 9.6)", () => {
  it.each(GUIDE_ORDER)("%s is non-empty and at most 140 characters", (step) => {
    expect(GUIDE_TEXT[step].trim()).not.toBe("");
    expect(GUIDE_TEXT[step].length).toBeLessThanOrEqual(GUIDE_STEP_MAX);
  });
});
