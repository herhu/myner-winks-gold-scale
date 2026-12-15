/**
 * Deterministic 32-bit PRNG (Mulberry32) so every game round and Monte Carlo
 * economy simulation can be replayed bit-for-bit from a seed.
 */
export interface SeededRng {
  next: () => number;
  range: (min: number, max: number) => number;
  pick: <T>(items: readonly T[]) => T;
}

export function hashSeed(input: string | number): number {
  if (typeof input === 'number' && Number.isFinite(input)) {
    return (input >>> 0) || 1;
  }
  const str = String(input);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) || 1;
}

export function createRng(seed: string | number): SeededRng {
  let state = hashSeed(seed);
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  return {
    next,
    range: (min: number, max: number) => min + (max - min) * next(),
    pick: <T>(items: readonly T[]): T => {
      const idx = Math.min(items.length - 1, Math.floor(next() * items.length));
      return items[idx];
    },
  };
}

export function generateFreshSeed(): number {
  return Math.floor(100000 + Math.random() * 899999);
}
