import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { GROUND_GLSL, groundLookup } from './groundLookup.ts'
import { LOOK_GLSL, look } from './look.ts'
import { groundHeight } from './terrainCache.ts'
import type { TerrainDeformation } from './useTerrainDeformation'
import { flower, grassTuft } from './vegetation.ts'
import { keepOut } from './region.ts'
import { campusFor } from './campus/gate.ts'

/** Side of the square of ground that the cover fills when the camera is near the ground, in world units. */
const NEAR_SIDE = 46
/** Side of the square when the camera looks down on the land from above. */
const WIDE_SIDE = 132
/** The most landmark pieces that the cover keeps clear of. */
const KEEP_OUT = 32

// Petal colours per kind of world.
const PETALS = [
  ['#fff4dc', '#ffd24a', '#f39ac0', '#b99cf2'],
  ['#ff9a3d', '#ffd24a', '#e9609e', '#fff0d0'],
  ['#ffffff', '#a9d0ff', '#c4a9f5', '#ffe58a'],
]
// Per kind of world: the height where plants stop, how thickly the grass grows, and how much of the ground the
// flower drifts leave bare.
const RULES = [
  { line: 15, grass: 1, drift: 0 },
  { line: 15, grass: .55, drift: .08 },
  { line: 3.6, grass: 1, drift: 0 },
  // The campus: mown lawns, with fewer flowers than a meadow.
  { line: 15, grass: .5, drift: .1 },
]

const vertexShader = /* glsl */ `
attribute vec3 seed;
attribute vec3 tone;
attribute float leaf;
attribute float sway;
// Centre of the covered square on the ground plane, its side, and how much of the cover is shown.
uniform vec4 uCover;
// Height where plants stop, density, extra bare ground between flower drifts, and how much a far plant grows.
uniform vec4 uRule;
uniform vec3 uKeepOut[${KEEP_OUT}];
#ifdef BARE
// A map of the ground where nothing grows, over a square of side uBareSide centred on the origin. The campus
// supplies it, for its buildings and paving.
uniform sampler2D uBare;
uniform float uBareSide;
#endif
uniform vec3 uPetals[4];
uniform vec3 uFloor;
uniform vec3 uGrass;
uniform vec3 uMeadow;
// Snow line, rock line, and rock strata per unit of height, as the terrain paints them.
uniform vec3 uLines;
uniform float uSway;
uniform float uPart;
varying vec3 vWorldPosition;
varying vec3 vTint;
varying float vSun;
varying float vLeaf;
${LOOK_GLSL}
${GROUND_GLSL}

void main() {
  // Every plant has a fixed place in a tile of ground that repeats across the world. The camera sees the copy
  // nearest to it, so a plant stays where it stands while the visitor walks past it.
  float side = uCover.z;
  vec2 p = uCover.xy + (fract(seed.xy - uCover.xy / side) - .5) * side;
  vec2 grad;
  float sun;
  vec4 field = groundField(p, grad, sun);
  float h = field.x + sculpted(p);

  // The same reading of the ground that places the trees and the rocks.
  float steepness = length(grad);
  float slope = clamp(steepness * .94, 0., 1.);
  float soaked = clamp((1. - smoothstep(-2.2, .9, h)) * smoothstep(.28, .64, field.y + field.z * .28), 0., 1.);
  float meadow = field.w * (1. - soaked * .8);
  float rocky = clamp(slope * 1.16 + smoothstep(5.5, 15.8, h) * .42 - field.y * .24 - soaked * .26, 0., 1.);
  float forest = clamp(.58 + field.y * .5 - meadow * .34 - rocky * .58 - smoothstep(11., 16., h) * .32 - soaked * 1.02, 0., 1.);
  float roll = fract(seed.z * 57.31 + seed.x * 13.7);
#ifdef FLOWER
  float grow = step(.2, meadow) * step(slope, .45) * max(0., flowerDrift(p) - uRule.z);
#else
  // Grass is thick in a meadow and thin under trees, and some of it grows on any soil. It climbs a hillside for
  // as long as the land is painted as soil, and stops where the terrain shows bare rock.
  float grow = max((meadow * 1.1 + field.y * .35 - forest * .25) * 1.5, .3) * uRule.y
    * (1. - smoothstep(.5, .8, steepness)) * (1. - smoothstep(uLines.y - 1., uLines.y + 3., h));
#endif
  float size = step(roll, grow) * step(WATER_LEVEL + .35, h) * step(h, uRule.x);
  for (int i = 0; i < ${KEEP_OUT}; i++) size *= step(uKeepOut[i].z, distance(p, uKeepOut[i].xy));
#ifdef BARE
  size *= .38 * (1. - smoothstep(.2, .55, texture2D(uBare, p / uBareSide + .5).r));
#endif
  // Plants shrink to nothing toward the rim of the covered ground, so none appears or vanishes at full size. They
  // also shrink right under the lens, and grow with distance by up to uRule.w so that far ground still reads as
  // covered.
  float rim = length(p - uCover.xy) / (side * .5);
  float range = distance(vec3(p.x, h, p.y), cameraPosition);
  size *= (1. - smoothstep(.68, 1., rim)) * uCover.w * (.8 + .5 * seed.z)
    * smoothstep(.5, 2.4, range) * mix(1., uRule.w, smoothstep(10., 48., range));

  float turn = seed.z * 43.98;
  vec2 spin = vec2(cos(turn), sin(turn));
#ifdef FLOWER
  size *= 1.3;
#else
  size *= 1.15;
#endif
  vec3 local = vec3(position.x * spin.x - position.z * spin.y, position.y * (.9 + field.y * .5),
    position.x * spin.y + position.z * spin.x) * size;
  vec3 world = vec3(p.x, h, p.y) + local;

  // A lean that follows the gusts, a faster flutter, and a deep bow as a gust front passes.
  float front = gustFront(p);
  float phase = dot(p, vec2(.31, .23));
  float gust = uWind.z + uWind.w * (.55 + .45 * sin(uTime * .9 - phase * .4)) + front * 1.5;
  float bend = sway * uSway * size * gust * (.62 + .38 * sin(uTime * 1.9 + phase + world.y * .6));
  world.xz += uWind.xy * bend;
  world.y -= bend * .35;
  // Low plants lean away from the walker's feet.
  vec2 away = world.xz - cameraPosition.xz;
  float close = (1. - smoothstep(.25, 1.7, length(away))) * step(abs(cameraPosition.y - h - 2.4), 2.4);
  world.xz += normalize(away + 1e-4) * close * sway * uPart;

#ifdef FLOWER
  vec3 tint = uPetals[int(mod(seed.z * 91. + floor(abs(p.x) * .12), 4.))];
#else
  // A tuft takes the colour of the ground under it, a little lighter, and its tips flash pale in a gust.
  float wet = min(1., field.y * .8 + field.z * .54);
  vec3 tint = mix(uFloor, uGrass, smoothstep(.1, .46, meadow + (1. - wet) * .24));
  tint = mix(tint, uMeadow, smoothstep(.48, .8, meadow)) * (1.07 + .1 * fract(seed.z * 7.3) + .3 * front * sway);
#endif
  vWorldPosition = world;
  vTint = tone * mix(vec3(1.), tint, leaf);
  vSun = sun * cloudShade(world.xz);
  vLeaf = leaf;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.);
}
`

const fragmentShader = /* glsl */ `
varying vec3 vWorldPosition;
varying vec3 vTint;
varying float vSun;
varying float vLeaf;
${LOOK_GLSL}
void main() {
  // A blade is lit mostly as the ground under it is, so the cover reads as the texture of that ground.
  vec3 n = normalize(cross(dFdx(vWorldPosition), dFdy(vWorldPosition)));
  if (!gl_FrontFacing) n = -n;
  n = normalize(n + vec3(0., 1.3, 0.));
  vec3 colour = sunlit(vTint, n, vSun);
  colour += vTint * uSunLight * (vLeaf * vSun * .6 * max(0., -dot(n, uSun)));
  gl_FragColor = vec4(aerial(colour + firelight(vTint, vWorldPosition), vWorldPosition), 1.);
}
`

// Seeds in 0..1 that set where each plant stands in the repeating tile and how it is turned and sized.
function instanced(model: THREE.BufferGeometry, count: number, salt: number) {
  const geometry = new THREE.InstancedBufferGeometry()
  for (const name of ['position', 'tone', 'leaf', 'sway']) geometry.setAttribute(name, model.attributes[name])
  const seeds = new Float32Array(count * 3)
  let s = salt
  for (let i = 0; i < seeds.length; i++) seeds[i] = ((s = Math.imul(s, 1664525) + 1013904223 | 0) >>> 8) / 16777216
  geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 3))
  geometry.instanceCount = count
  return geometry
}

interface GroundCoverProps {
  isMobile: boolean
  deformation: TerrainDeformation
}

/**
 * Grass and flowers on the ground around the camera. A fixed number of plants fills a square of ground that
 * follows the view, and the vertex stage seats each one on the land, so the near ground is covered wherever the
 * visitor goes for the same cost. From high above, the same plants spread over a wider square at a larger size.
 */
export default function GroundCover({ isMobile, deformation }: GroundCoverProps) {
  const parts = useMemo(() => {
    const { world, uniforms } = look()
    const rule = RULES[world.kind] ?? RULES[0]
    const bare = campusFor(world)?.bareGround()
    const shared = {
      ...uniforms,
      ...(bare ? { uBare: { value: bare.texture }, uBareSide: { value: bare.side } } : {}),
      ...groundLookup().uniforms,
      uDeformationMap: { value: deformation.getTexture() },
      uCover: { value: new THREE.Vector4(0, 0, NEAR_SIDE, 0) },
      uKeepOut: { value: Array.from({ length: KEEP_OUT }, () => new THREE.Vector3(0, 0, -1)) },
      uPetals: { value: (PETALS[world.kind] ?? PETALS[0]).map(colour => new THREE.Color(colour)) },
    }
    keepOut().slice(0, KEEP_OUT).forEach(({ x, z, radius }, i) => shared.uKeepOut.value[i].set(x, z, radius + .4))
    const material = (flowers: boolean) => {
      const made = new THREE.ShaderMaterial({
        defines: { ...(flowers ? { FLOWER: '' } : {}), ...(bare ? { BARE: '' } : {}) },
        uniforms: {
          ...shared,
          uRule: { value: new THREE.Vector4(rule.line, rule.grass, rule.drift, 1.5) },
          uSway: { value: flowers ? .12 : .16 },
          uPart: { value: flowers ? .28 : .3 },
        },
        vertexShader,
        fragmentShader,
        side: THREE.DoubleSide,
      })
      // Small plants leave the depth buffer alone, so the ink pass does not outline every blade.
      made.depthWrite = false
      return made
    }
    const grassCount = Math.round((bare ? 820 : world.kind === 1 ? 1000 : 1900) * (isMobile ? .237 : 1))
    const flowerCount = Math.round((bare ? 240 : 560) * (isMobile ? .237 : 1))
    return {
      cover: shared.uCover.value,
      grass: { geometry: instanced(grassTuft(), grassCount, 33333), material: material(false) },
      flowers: { geometry: instanced(flower(), flowerCount, 51177), material: material(true) },
    }
  }, [isMobile, deformation])
  useEffect(() => () => {
    for (const part of [parts.grass, parts.flowers]) {
      part.geometry.dispose()
      part.material.dispose()
    }
  }, [parts])

  // `wide` is the spread in use and `shown` is how much of the cover is visible. A change of spread moves every
  // plant, so the cover fades out, changes, and fades back in.
  const state = useRef({ wide: false, shown: 0 })
  const forward = useMemo(() => new THREE.Vector3(), [])
  useFrame(({ camera }, delta) => {
    const step = Math.min(delta, .1)
    const above = camera.position.y - groundHeight(camera.position.x, camera.position.z)
    const wide = state.current.wide ? above > 7.5 : above > 11
    if (wide !== state.current.wide) {
      state.current.shown -= step / .16
      if (state.current.shown <= 0) {
        state.current.shown = 0
        state.current.wide = wide
      }
    } else if (state.current.shown < 1) state.current.shown = Math.min(1, state.current.shown + step / .3)
    // The square is centred ahead of the camera, where the view meets the ground.
    camera.getWorldDirection(forward)
    const flat = Math.hypot(forward.x, forward.z) || 1
    const reach = state.current.wide ? Math.min(70, above * 2.2 + 12) : 13
    parts.cover.set(
      camera.position.x + forward.x / flat * reach,
      camera.position.z + forward.z / flat * reach,
      state.current.wide ? WIDE_SIDE : NEAR_SIDE,
      state.current.shown,
    )
    parts.grass.material.uniforms.uRule.value.w = parts.flowers.material.uniforms.uRule.value.w = state.current.wide ? 2.6 : 1.5
  })

  return (
    <>
      <mesh geometry={parts.grass.geometry} material={parts.grass.material} frustumCulled={false} renderOrder={101} />
      <mesh geometry={parts.flowers.geometry} material={parts.flowers.material} frustumCulled={false} renderOrder={101} />
    </>
  )
}
