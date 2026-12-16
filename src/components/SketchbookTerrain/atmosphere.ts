import type { World } from './worlds.ts'

/** The hour a world is drawn at. It sets the sun, the sky, the haze, and which creatures and sounds are out. */
export type Mood = 'golden' | 'morning' | 'dusk'
/** An sRGB colour with each channel in 0..1. */
export type Rgb = [number, number, number]

export interface Atmosphere {
  mood: Mood
  /** Unit vector from the ground toward the sun. x and z span the ground and y is up. */
  sun: [number, number, number]
  /** Direct sunlight on a lit face. */
  sunLight: Rgb
  /** Light on a face that the sun does not reach, which comes from the sky. */
  skyLight: Rgb
  zenith: Rgb
  horizon: Rgb
  /** The warm band and halo around the sun. */
  glow: Rgb
  /** The colour that distant land fades toward. */
  haze: Rgb
  /** How much mist sits in the valleys, 0 to 1. */
  mist: number
  /** How visible the stars are, 0 to 1. */
  stars: number
}

const hash = (n: number) => {
  const s = Math.sin(n * 12.9898 + 4.1414) * 43758.5453
  return s - Math.floor(s)
}
const hex = (value: string): Rgb => [1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16) / 255) as Rgb
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map(i => a[i] + (b[i] - a[i]) * t) as Rgb

// Sun elevation in degrees and the palette of each hour.
const HOURS: Record<Mood, { elevation: number; sunLight: string; skyLight: string; zenith: string; horizon: string
  glow: string; haze: string; mist: number; stars: number }> = {
  golden: { elevation: 19, sunLight: '#ffd29a', skyLight: '#7f97c4', zenith: '#5f9cc4', horizon: '#ffd9a0',
    glow: '#ffb060', haze: '#e8c9a4', mist: .35, stars: 0 },
  morning: { elevation: 33, sunLight: '#fff0cf', skyLight: '#8fb1d6', zenith: '#6fb1dd', horizon: '#e6f0e6',
    glow: '#fff1c4', haze: '#cfe0e2', mist: .8, stars: 0 },
  dusk: { elevation: 8, sunLight: '#ff9c6b', skyLight: '#6d6fb0', zenith: '#3d4f8f', horizon: '#ffae8a',
    glow: '#ff7a59', haze: '#c7a0b4', mist: .5, stars: .8 },
}
// Each biome leans the shared palette toward its own air: lake green, desert rust, glacier blue.
const BIOME_AIR = ['#8fc0c4', '#f0b98a', '#9bbcf0']

/** Half of all worlds open at golden hour. The rest split between a misty morning and dusk. */
export function moodFor(world: World): Mood {
  const roll = hash(world.seed * .37 + world.kind * 7.1)
  return roll < .5 ? 'golden' : roll < .76 ? 'morning' : 'dusk'
}

/** The light and air of a world. The same world always gets the same answer. */
export function atmosphereFor(world: World): Atmosphere {
  const mood = moodFor(world)
  const hour = HOURS[mood]
  // The sun stays in the quadrant between +x and -z, so it never sits behind the opening camera.
  const azimuth = (40 + (hash(world.seed * 1.13 + 3) - .5) * 70) * Math.PI / 180
  const elevation = (hour.elevation + (hash(world.seed * 2.71 + 9) - .5) * 6) * Math.PI / 180
  const air = hex(BIOME_AIR[world.kind] ?? BIOME_AIR[0])
  return {
    mood,
    sun: [Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), -Math.cos(azimuth) * Math.cos(elevation)],
    sunLight: hex(hour.sunLight),
    skyLight: mix(hex(hour.skyLight), air, .22),
    zenith: mix(hex(hour.zenith), air, .25),
    horizon: mix(hex(hour.horizon), air, .12),
    glow: hex(hour.glow),
    haze: mix(hex(hour.haze), air, .3),
    mist: hour.mist,
    stars: hour.stars,
  }
}
