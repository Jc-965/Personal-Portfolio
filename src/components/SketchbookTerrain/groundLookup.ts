// The ground as a shader reads it. The baked fields of the square and of the walkable band around it are uploaded
// as float textures, and GROUND_GLSL looks up the height, the surface masks, and the sunlight at any point a
// visitor can reach. Things that follow the camera use it to stand on ground that no placement list describes.
import * as THREE from 'three'
import { activeWorld, outerTerrain, terrainGrid, terrainShade } from './terrainCache.ts'
import { DEFORM_WORLD_STRENGTH } from './terrainDeformation.ts'
import { BAND_RINGS, RING_STEP, TERRAIN_HALF_SIZE, TERRAIN_SEGMENTS, TERRAIN_WORLD_SIZE } from './terrainField.ts'
import { WATER_LEVEL, type World } from './worlds.ts'

export interface GroundLookup {
  world: World
  /** The field textures. Spread them into a material next to the uniforms of the look. */
  uniforms: Record<string, THREE.IUniform>
}

let current: (GroundLookup & { textures: THREE.DataTexture[] }) | undefined

const texture = (data: Float32Array, width: number, height: number, format: THREE.PixelFormat) => {
  const made = new THREE.DataTexture(data, width, height, format, THREE.FloatType)
  made.needsUpdate = true
  return made
}

/** The field textures of the active world. They are rebuilt when the world changes. */
export function groundLookup(): GroundLookup {
  const world = activeWorld()
  if (current?.world === world) return current
  current?.textures.forEach(made => made.dispose())
  const size = TERRAIN_SEGMENTS + 1
  const grid = terrainGrid()
  const outer = outerTerrain()
  const shade = terrainShade()
  // Until a world is prepared, one texel of level ground stands in for each texture.
  const field = grid ? texture(grid, size, size, THREE.RGBAFormat) : texture(new Float32Array(4), 1, 1, THREE.RGBAFormat)
  // The first rings of the outer land carry the walkable band. Their fields are stored ring by ring, which is
  // already the row order of a texture that is one ring wide.
  const rows = BAND_RINGS + 1
  const band = outer
    ? texture(outer.field.subarray(0, outer.ringSize * rows * 4), outer.ringSize, rows, THREE.RGBAFormat)
    : texture(new Float32Array(4), 1, 1, THREE.RGBAFormat)
  const sunlight = shade ? texture(shade, size, size, THREE.RedFormat) : texture(new Float32Array([1]), 1, 1, THREE.RedFormat)
  current = {
    world,
    textures: [field, band, sunlight],
    uniforms: {
      uField: { value: field },
      uOuterField: { value: band },
      uShade: { value: sunlight },
      uDeformStrength: { value: DEFORM_WORLD_STRENGTH },
    },
  }
  return current
}

const float = (value: number) => value.toFixed(3)

/**
 * Declarations and lookups for the ground. Include it after LOOK_GLSL, and give the material the uniforms of
 * `groundLookup` and a `uDeformationMap` with the sculpted layer.
 */
export const GROUND_GLSL = /* glsl */ `
uniform sampler2D uField;
uniform sampler2D uOuterField;
uniform sampler2D uShade;
uniform sampler2D uDeformationMap;
uniform float uDeformStrength;

const float GROUND_HALF = ${float(TERRAIN_HALF_SIZE)};
const float GROUND_CELL = ${float(TERRAIN_WORLD_SIZE / TERRAIN_SEGMENTS)};
const float GROUND_CELLS = ${float(TERRAIN_SEGMENTS)};
const float RING_STEP = ${float(RING_STEP)};
const float BAND_RINGS = ${float(BAND_RINGS)};
const float WATER_LEVEL = ${float(WATER_LEVEL)};

// A cell of the land is drawn as two triangles that meet along the diagonal from b to c. Interpolating each
// triangle by itself puts the result on the drawn surface.
vec4 cellMix(vec4 a, vec4 b, vec4 c, vec4 d, vec2 w) {
  return w.x + w.y <= 1. ? a + (b - a) * w.x + (c - a) * w.y : d + (c - d) * (1. - w.x) + (b - d) * (1. - w.y);
}

// Height, moisture, drainage, and meadow of the baked ground at a point. grad receives the slope of the cell as
// rise over run, and sun the baked sunlight. Beyond the walkable band the height is -100, which no plant accepts.
vec4 groundField(vec2 p, out vec2 grad, out float sun) {
  vec2 a = abs(p);
  float reach = max(a.x, a.y);
  if (reach <= GROUND_HALF) {
    vec2 g = (p + GROUND_HALF) / GROUND_CELL;
    ivec2 c = ivec2(min(floor(g), GROUND_CELLS - 1.));
    vec2 w = g - vec2(c);
    vec4 f00 = texelFetch(uField, c, 0), f10 = texelFetch(uField, c + ivec2(1, 0), 0);
    vec4 f01 = texelFetch(uField, c + ivec2(0, 1), 0), f11 = texelFetch(uField, c + 1, 0);
    grad = (w.x + w.y <= 1. ? vec2(f10.x - f00.x, f01.x - f00.x) : vec2(f11.x - f01.x, f11.x - f10.x)) / GROUND_CELL;
    sun = texelFetch(uShade, ivec2(g + .5), 0).r;
    return cellMix(f00, f10, f01, f11, w);
  }
  // Outside the square the land is a fan of rings. A point is found by its place along the edge of the square
  // and by its distance out along the line from the origin.
  vec2 q = p * (GROUND_HALF / reach);
  float along = a.y >= a.x
    ? (p.y < 0. ? (q.x + GROUND_HALF) / GROUND_CELL : 2. * GROUND_CELLS + (GROUND_HALF - q.x) / GROUND_CELL)
    : (p.x > 0. ? GROUND_CELLS + (q.y + GROUND_HALF) / GROUND_CELL : 3. * GROUND_CELLS + (GROUND_HALF - q.y) / GROUND_CELL);
  float ring = length(q) * (reach / GROUND_HALF - 1.) / RING_STEP;
  sun = 1.;
  if (ring >= BAND_RINGS) {
    grad = vec2(0.);
    return vec4(-100., 0., 1., 0.);
  }
  int count = int(4. * GROUND_CELLS);
  int column = int(along) % count;
  int next = (column + 1) % count;
  int row = int(ring);
  vec2 w = vec2(fract(along), ring - float(row));
  vec4 f00 = texelFetch(uOuterField, ivec2(column, row), 0), f10 = texelFetch(uOuterField, ivec2(next, row), 0);
  vec4 f01 = texelFetch(uOuterField, ivec2(column, row + 1), 0), f11 = texelFetch(uOuterField, ivec2(next, row + 1), 0);
  grad = (w.x + w.y <= 1. ? vec2(f10.x - f00.x, f01.x - f00.x) : vec2(f11.x - f01.x, f11.x - f10.x))
    / vec2(GROUND_CELL * reach / GROUND_HALF, RING_STEP);
  return cellMix(f00, f10, f01, f11, w);
}

// What the visitor has sculpted at a point, in world units of height. It matches the terrain's own vertex stage:
// a bilinear read of the brush layer that fades out over the last strip before the edge of the square.
float sculpted(vec2 p) {
  float reach = max(abs(p.x), abs(p.y));
  if (reach >= GROUND_HALF) return 0.;
  ivec2 last = textureSize(uDeformationMap, 0) - 1;
  vec2 uv = vec2(p.x + GROUND_HALF, GROUND_HALF - p.y) / (2. * GROUND_HALF);
  vec2 pixel = clamp(uv * vec2(last + 1) - .5, vec2(0.), vec2(last));
  ivec2 a = min(ivec2(pixel), last - 1);
  vec2 w = pixel - vec2(a);
  float offset = mix(
    mix(texelFetch(uDeformationMap, a, 0).r, texelFetch(uDeformationMap, a + ivec2(1, 0), 0).r, w.x),
    mix(texelFetch(uDeformationMap, a + ivec2(0, 1), 0).r, texelFetch(uDeformationMap, a + 1, 0).r, w.x), w.y);
  return uDeformStrength * offset * (1. - smoothstep(GROUND_HALF - 6., GROUND_HALF, reach));
}

// Flowers gather in drifts. Returns 1 inside a drift and 0 between them.
float flowerDrift(vec2 p) {
  vec4 n = texture2D(uNoise, p * .0105 + .37);
  return smoothstep(.54, .66, n.g * .62 + n.b * .38);
}
`
