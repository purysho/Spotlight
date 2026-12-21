/**
 * Deterministic 32-bit PRNG used by Spotlight's selection engine.
 *
 * Algorithm: Mulberry32 (Tommy Ettinger's public-domain-style small PRNG).
 * State is a single unsigned 32-bit integer. This is a deterministic tie-break
 * and shuffle generator, NOT a cryptographic generator and not a claim of
 * cryptographic fairness.
 */
export const UINT32_RANGE = 0x1_0000_0000;

export interface RngStep {
  state: number;
  value: number;
}

export function nextUint32(state: number): RngStep {
  const s = (state + 0x6d2b79f5) >>> 0;
  let t = s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return { state: s, value: ((t ^ (t >>> 14)) >>> 0) };
}

/**
 * Unbiased bounded integer in [0, bound). Uses rejection sampling so every
 * value is equally likely even when bound does not divide 2^32.
 */
export function boundedInt(state: number, bound: number): { state: number; value: number } {
  if (!Number.isInteger(bound) || bound <= 0 || bound > UINT32_RANGE) {
    throw new RangeError(`bound must be an integer in 1..2^32, received ${String(bound)}`);
  }
  if (bound === 1) {
    return { state: nextUint32(state).state, value: 0 };
  }
  // Largest multiple of bound that fits in 2^32. Values at or above this
  // threshold are rejected; modulo is therefore exactly uniform.
  const limit = Math.floor(UINT32_RANGE / bound) * bound;
  let current = state >>> 0;
  for (let attempts = 0; attempts < 10_000; attempts += 1) {
    const step = nextUint32(current);
    current = step.state;
    if (step.value < limit) {
      return { state: current, value: step.value % bound };
    }
  }
  // Astronomically unlikely for any practical bound; fail loudly rather than
  // silently introducing modulo bias.
  throw new Error('PRNG rejection sampler exhausted its attempt budget');
}

/** Fisher-Yates shuffle driven only by the supplied PRNG state. */
export function shuffleWithRng<T>(items: readonly T[], state: number): { items: T[]; state: number } {
  const out = items.slice();
  let rngState = state >>> 0;
  for (let i = out.length - 1; i > 0; i -= 1) {
    const step = boundedInt(rngState, i + 1);
    rngState = step.state;
    const j = step.value;
    const a = out[i] as T;
    const b = out[j] as T;
    out[i] = b;
    out[j] = a;
  }
  return { items: out, state: rngState };
}

/** Cryptographically sourced 32-bit seed for real classroom sessions. */
export function randomSeed(): number {
  const buffer = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buffer);
  return buffer[0] as number;
}

/** Seeds used only for deterministic demos and reproducible teacher settings. */
export const EXAMPLE_SEEDS = [1, 42, 2026, 3141592653, 0xffff_ffff] as const;
