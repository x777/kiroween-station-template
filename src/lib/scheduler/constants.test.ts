import { describe, expect, it } from "vitest";
import {
  DEAD_AIR_BOUND_MS,
  DJ_SEGMENT_MAX_MS,
  DJ_SEGMENT_MIN_MS,
  LATE_NIGHT_OVERRUN_MS,
} from "./constants";

describe("broadcast constants", () => {
  it("has the documented values", () => {
    expect(DEAD_AIR_BOUND_MS).toBe(2000);
    expect(LATE_NIGHT_OVERRUN_MS).toBe(600000);
    expect(DJ_SEGMENT_MIN_MS).toBe(8000);
    expect(DJ_SEGMENT_MAX_MS).toBe(45000);
  });
});
