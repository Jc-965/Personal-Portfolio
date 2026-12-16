import type { World } from './worlds.ts'
import { CAMPUS, campusSunAzimuth } from './campus/season.ts'

/** The hour a world is drawn at. It sets the sun, the sky, the haze, and which creatures and sounds are out. */
export type Mood = 'golden' | 'morning' | 'dusk'
/** The weather a world is drawn in. It sets the cloud, the haze, the wind, and how hard the light is. */
export type Weather = 'clear' | 'hazy' | 'overcast' | 'windy'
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
  weather: Weather
  /** How much of the sky the cloud layer covers, 0 to 1. */
  clouds: number
  /** Steady strength of the wind, 0 to 1. Gusts add to it. */
  wind: number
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
// Each biome leans the shared palette toward its own air: lake green, desert rust, glacier blue, and the pale blue
// of a city sky over the campus.
const BIOME_AIR = ['#8fc0c4', '#f0b98a', '#9bbcf0', '#a9c4dc']

/** Half of all worlds open at golden hour. The rest split between a misty morning and dusk. */
export function moodFor(world: World): Mood {
  const roll = hash(world.seed * .37 + world.kind * 7.1)
  return roll < .5 ? 'golden' : roll < .76 ? 'morning' : 'dusk'
}

// How each kind of weather changes the hour's palette: the cloud cover and the wind as a lowest value and a
// range, the gain on the direct sun and on the sky light, how far the sky and the sun turn grey, and the gain
// and offset of the mist.
const SKIES: Record<Weather, { clouds: [number, number]; wind: [number, number]; sun: number; sky: number; grey: number
  mist: [number, number]; stars: number }> = {
  clear: { clouds: [.12, .2], wind: [.24, .12], sun: 1, sky: 1, grey: 0, mist: [.7, 0], stars: 1 },
  hazy: { clouds: [.3, .2], wind: [.12, .1], sun: .9, sky: 1.04, grey: .16, mist: [1, .32], stars: .7 },
  overcast: { clouds: [.82, .13], wind: [.3, .14], sun: .62, sky: 1.17, grey: .5, mist: [1.15, .08], stars: .25 },
  windy: { clouds: [.5, .18], wind: [.56, .16], sun: 1.03, sky: .96, grey: .05, mist: [.45, 0], stars: 1 },
}
const GREY: Rgb = [.72, .74, .78]

/** Two worlds in five are clear. The rest split between haze, an overcast sky, and a windy day of broken cloud. */
export function weatherFor(world: World): Weather {
  const roll = hash(world.seed * .731 + world.kind * 3.3 + 11)
  return roll < .4 ? 'clear' : roll < .62 ? 'hazy' : roll < .82 ? 'overcast' : 'windy'
}

/** The light and air of a world. The same world always gets the same answer. */
export function atmosphereFor(world: World): Atmosphere {
  const mood = moodFor(world)
  const hour = HOURS[mood]
  const weather = weatherFor(world)
  const sky = SKIES[weather]
  const vary = hash(world.seed * 3.17 + 21)
  const dim = (colour: Rgb, gain: number, grey: number): Rgb => mix(colour, GREY, grey).map(channel => Math.min(1, channel * gain)) as Rgb
  // The sun stays in the quadrant between +x and -z, so it never sits behind the opening camera. The campus has a
  // true north, so its sun rises in the east and sets in the west.
  const azimuth = (world.kind === CAMPUS ? campusSunAzimuth(world.seed, mood === 'morning')
    : 40 + (hash(world.seed * 1.13 + 3) - .5) * 70) * Math.PI / 180
  const elevation = (hour.elevation + (hash(world.seed * 2.71 + 9) - .5) * 6) * Math.PI / 180
  const air = hex(BIOME_AIR[world.kind] ?? BIOME_AIR[0])
  return {
    mood,
    sun: [Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), -Math.cos(azimuth) * Math.cos(elevation)],
    sunLight: dim(hex(hour.sunLight), sky.sun, sky.grey * .7),
    skyLight: dim(mix(hex(hour.skyLight), air, .22), sky.sky, sky.grey * .5),
    zenith: dim(mix(hex(hour.zenith), air, .25), 1, sky.grey),
    horizon: dim(mix(hex(hour.horizon), air, .12), 1, sky.grey * .8),
    glow: dim(hex(hour.glow), 1 - sky.grey * .5, sky.grey * .6),
    haze: dim(mix(hex(hour.haze), air, .3), 1, sky.grey * .7),
    mist: Math.min(1, hour.mist * sky.mist[0] + sky.mist[1]),
    stars: hour.stars * sky.stars,
    weather,
    clouds: sky.clouds[0] + vary * sky.clouds[1],
    wind: sky.wind[0] + hash(world.seed * 5.3 + 2) * sky.wind[1],
  }
}
