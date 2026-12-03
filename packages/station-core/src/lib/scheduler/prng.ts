// Seeded, dependency-free PRNG. Never reads Date.now, Math.random, env, network or files (Req 3.2, 3.8).

/** FNV-1a 32-bit string hash. */
export function hashSeed(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export interface Rng {
  /** Uniform float in [0, 1). */
  nextFloat(): number;
  /** Uniform integer in [0, n). Returns 0 when n <= 0. */
  pickIndex(n: number): number;
  /** Weighted pick; non-positive or non-finite weights count as 0. Undefined for an empty list. */
  weightedPick<T>(items: readonly T[], weight: (item: T) => number): T | undefined;
}

/** mulberry32 seeded from `${scheduleDate}:${seed}`. */
export function createRng(scheduleDate: string, seed: string | number): Rng {
  let state = hashSeed(`${scheduleDate}:${String(seed)}`);
  const nextFloat = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pickIndex = (n: number) => (n > 0 ? Math.floor(nextFloat() * n) : 0);
  return {
    nextFloat,
    pickIndex,
    weightedPick(items, weight) {
      if (items.length === 0) return undefined;
      const weights = items.map((it) => {
        const w = weight(it);
        return Number.isFinite(w) && w > 0 ? w : 0;
      });
      const total = weights.reduce((a, b) => a + b, 0);
      if (total <= 0) return items[pickIndex(items.length)];
      let r = nextFloat() * total;
      for (let i = 0; i < items.length; i++) {
        r -= weights[i]!;
        if (r < 0) return items[i];
      }
      return items[items.length - 1];
    },
  };
}
