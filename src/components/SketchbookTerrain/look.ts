// The shared look of a world: one set of uniforms for the sun, the sky, the air, and the wind, plus the GLSL that
// every surface uses to light itself and fade into the distance. Land, plants, water, and sky read the same values,
// so a ridge 300 units away takes the colour of the sky behind it and the scene reads as one space.
import * as THREE from 'three'
import { atmosphereFor, type Atmosphere, type Rgb } from './atmosphere.ts'
import { activeWorld } from './terrainCache.ts'
import { WATER_LEVEL, type World } from './worlds.ts'
import { campusFor } from './campus/gate.ts'

/** Ground colours of one biome, as sRGB hex. */
interface Ground {
  shore: string
  grass: string
  meadow: string
  floor: string
  dry: string
  rock: string
  rockAlt: string
  snow: string
  marsh: string
  shallows: string
  deep: string
  /** Height where snow starts, height where bare rock starts, and how many rock strata per unit of height. */
  lines: [number, number, number]
}

const GROUND: Ground[] = [
  { shore: '#dcc892', grass: '#7dab49', meadow: '#b3c655', floor: '#40693f', dry: '#c7b566', rock: '#7c8792',
    rockAlt: '#66717e', snow: '#f5f7f9', marsh: '#5f9050', shallows: '#74c6b6', deep: '#256f7c', lines: [17, 11.5, 0] },
  { shore: '#e6c58e', grass: '#b5a257', meadow: '#d2bb62', floor: '#96824a', dry: '#dea468', rock: '#b9603c',
    rockAlt: '#e3aa78', snow: '#f7f1e6', marsh: '#7c9c4c', shallows: '#8fd3ae', deep: '#2f8474', lines: [999, 6.5, .42] },
  { shore: '#aeb9b6', grass: '#819f86', meadow: '#aabb90', floor: '#517166', dry: '#bcc6b3', rock: '#5f6d88',
    rockAlt: '#4a5772', snow: '#f4f8fc', marsh: '#70958c', shallows: '#a3d9e2', deep: '#366f9c', lines: [4.2, 9, 0] },
]

const hash = (n: number) => {
  const s = Math.sin(n * 91.3458 + 1.7) * 47453.5453
  return s - Math.floor(s)
}
const linear = (rgb: Rgb) => new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace)

export interface Look {
  world: World
  atmosphere: Atmosphere
  /** Shared uniform objects. Spread them into a material so every material reads the same values. */
  uniforms: Record<string, THREE.IUniform>
  /** Tileable noise for clouds: four octaves in the four channels. */
  noise: THREE.DataTexture
}

let current: Look | undefined

// Smooth value noise that wraps at the tile edge, one octave per channel.
function noiseTexture() {
  const size = 128
  const data = new Uint8Array(size * size * 4)
  const lattice = (cells: number, seed: number) => {
    const values = new Float32Array(cells * cells)
    let s = seed
    for (let i = 0; i < values.length; i++) values[i] = (s = Math.imul(s, 1664525) + 1013904223 | 0) / 4294967296 + .5
    return (x: number, y: number) => {
      const fx = x * cells / size, fy = y * cells / size
      const ix = Math.floor(fx), iy = Math.floor(fy)
      const tx = fx - ix, ty = fy - iy
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty)
      const at = (a: number, b: number) => values[(b % cells) * cells + a % cells]
      const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * sx
      const bottom = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * sx
      return top + (bottom - top) * sy
    }
  }
  const octaves = [lattice(4, 11), lattice(8, 23), lattice(16, 37), lattice(32, 51)]
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      for (let c = 0; c < 4; c++) data[(y * size + x) * 4 + c] = octaves[c](x, y) * 255
    }
  }
  const texture = new THREE.DataTexture(data, size, size)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.minFilter = texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return texture
}

/** The look of the active world. It is rebuilt when the world changes. */
export function look(): Look {
  const world = activeWorld()
  if (current?.world === world) return current
  current?.noise.dispose()
  const atmosphere = atmosphereFor(world)
  // The campus has a palette for each season, which its own chunk keeps.
  const ground = campusFor(world)?.ground(world.seed) ?? GROUND[world.kind] ?? GROUND[0]
  // Every seed shifts the hues a little, so two valleys of the same biome are not the same colours.
  const hue = (hash(world.seed) - .5) * .05
  const rich = (hash(world.seed + 5) - .5) * .12
  const paint = (value: string, sway = 1) => {
    const colour = new THREE.Color(value)
    return colour.offsetHSL(hue * sway, rich * sway, 0)
  }
  const wind = Math.atan2(atmosphere.sun[2], atmosphere.sun[0]) + 1.9 + hash(world.seed + 9) * 1.4
  const noise = noiseTexture()
  current = {
    world,
    atmosphere,
    noise,
    uniforms: {
      uSun: { value: new THREE.Vector3(...atmosphere.sun) },
      uSunLight: { value: linear(atmosphere.sunLight) },
      uSkyLight: { value: linear(atmosphere.skyLight) },
      uZenith: { value: linear(atmosphere.zenith) },
      uHorizon: { value: linear(atmosphere.horizon) },
      uGlow: { value: linear(atmosphere.glow) },
      uAirDensity: { value: world.kind === 3 ? .0033 : .0046 },
      uHaze: { value: linear(atmosphere.haze) },
      uMist: { value: atmosphere.mist },
      uStars: { value: atmosphere.stars },
      // How much of the sky the cloud layer covers, 0 to 1.
      uClouds: { value: atmosphere.clouds },
      uTime: { value: 0 },
      // Direction on the ground plane, steady strength, and the current gust.
      uWind: { value: new THREE.Vector4(Math.cos(wind), Math.sin(wind), atmosphere.wind, 0) },
      // The campfire's position and brightness. Zero brightness until a campsite is placed.
      uFire: { value: new THREE.Vector4() },
      uShore: { value: paint(ground.shore, .4) },
      uGrass: { value: paint(ground.grass) },
      uMeadow: { value: paint(ground.meadow) },
      uFloor: { value: paint(ground.floor) },
      uDry: { value: paint(ground.dry) },
      uRock: { value: paint(ground.rock, .6) },
      uRockAlt: { value: paint(ground.rockAlt, .6) },
      uSnow: { value: paint(ground.snow, 0) },
      uMarsh: { value: paint(ground.marsh) },
      uShallows: { value: paint(ground.shallows, .5) },
      uDeep: { value: paint(ground.deep, .5) },
      uLines: { value: new THREE.Vector3(...ground.lines) },
      uNoise: { value: noise },
    },
  }
  return current
}

const WATER = WATER_LEVEL.toFixed(2)

/** Uniform declarations and the lighting, sky, and distance functions. Include it once per shader stage. */
export const LOOK_GLSL = /* glsl */ `
uniform vec3 uSun;
uniform vec3 uSunLight;
uniform vec3 uSkyLight;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uGlow;
uniform float uAirDensity;
uniform vec3 uHaze;
uniform float uMist;
uniform float uTime;
uniform vec4 uWind;
uniform vec4 uFire;
uniform sampler2D uNoise;

// The sky without its clouds or the solar disc.
vec3 skyGradient(vec3 dir) {
  float up = max(dir.y, 0.);
  vec3 sky = mix(uHorizon, uZenith, 1. - exp(-up * 3.4));
  float toSun = max(0., dot(dir, uSun));
  float low = exp(-up * 5.);
  sky = mix(sky, uGlow, .62 * pow(toSun, 9.) + .3 * toSun * toSun * low);
  return sky;
}

// Slow cloud shadows that drift with the wind. Evaluated per vertex.
float cloudShade(vec2 p) {
  vec2 q = p * .019 + uWind.xy * uTime * .028;
  float c = sin(q.x * 1.7 + sin(q.y * 1.3 + 1.7)) + sin(q.y * 2.1 - q.x * .6 + sin(q.x * .9 + .4));
  return 1. - .3 * smoothstep(.5, 1.6, c);
}

// A gust front is a band of stronger wind that sweeps downwind across the land, bowed by the ground it crosses.
// Returns 0 in calm air and up to 1 on the crest. The time is a parameter, so a leaf in the air can ask what
// the wind did at the moment it left its tree.
float gustAt(vec2 p, float time) {
  float along = dot(p, uWind.xy) - time * 11.;
  float across = dot(p, vec2(-uWind.y, uWind.x));
  float bow = 14. * sin(across * .021 + time * .05) + 5. * sin(across * .063 - time * .13);
  return smoothstep(.62, 1., sin((along + bow) * .048)) * (.45 + .55 * uWind.w);
}
float gustFront(vec2 p) { return gustAt(p, uTime); }

// Sky light on every face, and direct sun on the faces that see it.
vec3 sunlit(vec3 albedo, vec3 n, float sunVisible) {
  float facing = dot(n, uSun);
  float lit = smoothstep(-.04, .3, facing) * sunVisible;
  vec3 fill = uSkyLight * (.54 + .46 * n.y);
  vec3 bounce = uSunLight * .1 * (1. - n.y);
  vec3 key = uSunLight * lit * (.86 + .34 * max(facing, 0.));
  return albedo * (fill + bounce + key * 1.22);
}

// Warm light from the campfire on whatever stands near it.
vec3 firelight(vec3 albedo, vec3 point) {
  vec3 away = point - uFire.xyz;
  float d2 = dot(away, away);
  if (uFire.w <= 0. || d2 > 500.) return vec3(0.);
  float flicker = .84 + .16 * sin(uTime * 11. + 2. * sin(uTime * 7.3));
  return albedo * vec3(1., .5, .16) * (uFire.w * flicker / (1. + d2 * .14));
}

// Distance takes a colour toward the sky behind it. Mist adds to that in low ground. The exponent keeps the
// valley around the camera clear and lets the haze gather on the far slopes.
vec3 aerial(vec3 colour, vec3 point) {
  vec3 ray = point - cameraPosition;
  float range = length(ray);
  vec3 dir = ray / max(range, .001);
  float air = 1. - exp(-pow(range * uAirDensity, 1.3));
  float low = exp(-max(0., point.y - (${WATER})) * .15);
  air = clamp(air * (.85 + .35 * uMist * low) + uMist * low * smoothstep(25., 140., range) * .1, 0., 1.);
  // The sky is brightest around the sun, and that much glow would wash out dark trees in front of it. Hold the
  // haze back there for nearby ground so backlit trees keep their own colour. The far slopes still fade into it.
  float toSun = max(0., dot(dir, uSun));
  air *= 1. - .5 * toSun * toSun * (1. - smoothstep(110., 300., range));
  vec3 veil = mix(skyGradient(normalize(vec3(dir.x, .03 + max(dir.y, 0.) * .3, dir.z))), uHaze, .4);
  return mix(colour, veil, air);
}
`
