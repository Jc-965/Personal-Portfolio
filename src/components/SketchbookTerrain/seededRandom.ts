/** Deterministic random numbers in [0, 1) from a 32-bit linear congruential generator. */
export function seededRandom(seed: number) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 0x100000000
  }
}
