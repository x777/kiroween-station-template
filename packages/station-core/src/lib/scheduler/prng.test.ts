import { describe, expect, it } from "vitest";
import { createRng } from "./prng";

const draw = (date: string, seed: string | number, n = 20) => {
  const rng = createRng(date, seed);
  return Array.from({ length: n }, () => rng.nextFloat());
};

describe("seeded PRNG", () => {
  it("gives the same sequence for the same date and seed", () => {
    expect(draw("2026-11-26", "air")).toEqual(draw("2026-11-26", "air"));
  });

  it("diverges for a different seed or date", () => {
    expect(draw("2026-11-26", "air")).not.toEqual(draw("2026-11-26", "air2"));
    expect(draw("2026-11-26", "air")).not.toEqual(draw("2026-11-27", "air"));
  });

  it("stays in [0, 1) and picks valid indices", () => {
    const rng = createRng("2026-11-26", 7);
    for (let i = 0; i < 1000; i++) {
      const x = rng.nextFloat();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
      const k = rng.pickIndex(5);
      expect(k).toBeGreaterThanOrEqual(0);
      expect(k).toBeLessThan(5);
    }
  });

  it("weightedPick never picks a zero-weight item when others exist", () => {
    const rng = createRng("2026-11-26", 1);
    for (let i = 0; i < 200; i++) {
      expect(rng.weightedPick(["a", "b"], (x) => (x === "a" ? 0 : 1))).toBe("b");
    }
    expect(rng.weightedPick([], () => 1)).toBeUndefined();
  });
});
