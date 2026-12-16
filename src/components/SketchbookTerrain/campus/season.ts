// What a campus seed decides about the calendar: the season, and where the sun stands. This module imports
// nothing, so the bake worker and the shared atmosphere can read it without loading the campus dataset.

/** The kind of the campus world in WORLDS. */
export const CAMPUS = 3

export type Season = 'spring' | 'summer' | 'autumn' | 'winter'
const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter']

const hash = (n: number) => {
  const s = Math.sin(n * 78.233 + 2.17) * 24634.6345
  return s - Math.floor(s)
}

/** The season that a campus seed is drawn in. The four seasons are equally likely. */
export const seasonOf = (seed: number): Season => SEASONS[Math.floor(hash(seed * .731 + 11) * 4) % 4]

/** Whether a world is the campus under snow. */
export const snowbound = (world: { kind: number; seed: number }) => world.kind === CAMPUS && seasonOf(world.seed) === 'winter'

/**
 * Where the sun stands over the campus, in degrees clockwise from north. North is -z there, so the morning sun
 * is in the east and the evening sun in the west, farther south in winter and farther north in summer.
 */
export function campusSunAzimuth(seed: number, morning: boolean) {
  const swing = { spring: 0, summer: 24, autumn: -4, winter: -27 }[seasonOf(seed)]
  return (morning ? 95 - swing : 265 + swing) + (hash(seed * 1.93 + 5) - .5) * 16
}
