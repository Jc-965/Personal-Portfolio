import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { GROUND_GLSL, groundLookup } from './groundLookup.ts'
import { LOOK_GLSL, look } from './look.ts'
import { population } from './population.ts'
import { groundHeight, worldLayout } from './terrainCache.ts'
import { TERRAIN_HALF_SIZE, WALK_HALF_SIZE } from './terrainField.ts'
import type { TerrainDeformation } from './useTerrainDeformation'
import { WATER_LEVEL } from './worlds.ts'

// The kinds of creature. The number is the `part` of its vertices and the kind of its instances.
const FISH = 0, DUCK = 1, BUTTERFLY = 2, DRAGONFLY = 3
/** Side of the square of air around the camera that holds the butterflies, in world units. */
const BOX = 34

interface Shape { points: number[]; tone: string; flap?: number[] }

// One geometry holds all four creatures. An instance draws the triangles of its own kind and collapses the rest.
// Models face +z with y up. `flap` is 0 on a body and grows along a wing or a tail, with the sign of its side.
function creatures() {
  const position: number[] = [], part: number[] = [], flap: number[] = [], tone: number[] = []
  const colour = new THREE.Color()
  const add = (kind: number, shapes: Shape[]) => {
    for (const shape of shapes) {
      colour.set(shape.tone)
      for (let i = 0; i < shape.points.length / 3; i++) {
        position.push(shape.points[i * 3], shape.points[i * 3 + 1], shape.points[i * 3 + 2])
        part.push(kind)
        flap.push(shape.flap?.[i] ?? 0)
        tone.push(colour.r, colour.g, colour.b)
      }
    }
  }
  const solid = (geometry: THREE.BufferGeometry, hue: string): Shape => {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry
    return { points: [...(flat.attributes.position.array as Float32Array)], tone: hue }
  }
  // A fish is a flat body seen from above, an upright profile for the moment it jumps, and a tail that beats.
  add(FISH, [
    { points: [0, 0, .45, -.12, 0, .05, .12, 0, .05, -.12, 0, .05, 0, 0, -.3, .12, 0, .05], tone: '#16303a' },
    { points: [0, 0, .45, 0, .11, .05, 0, -.08, .05, 0, .11, .05, 0, 0, -.3, 0, -.08, .05], tone: '#2c5260' },
    { points: [0, 0, -.28, -.15, 0, -.52, .15, 0, -.52], tone: '#16303a', flap: [.2, 1, 1] },
  ])
  // A duck: body, tail, neck and head, and a bill.
  const body = new THREE.OctahedronGeometry(.3, 0)
  body.scale(.78, .62, 1.25)
  body.translate(0, .1, 0)
  const head = new THREE.OctahedronGeometry(.13, 0)
  head.translate(0, .42, .3)
  add(DUCK, [
    solid(body, '#a8a08f'),
    solid(head, '#2f6b4f'),
    { points: [-.07, .22, .2, .07, .22, .2, 0, .4, .3], tone: '#e8e4d8' },
    { points: [-.05, .4, .4, .05, .4, .4, 0, .38, .54], tone: '#e9a23b' },
    { points: [-.12, .16, -.3, .12, .16, -.3, 0, .34, -.48], tone: '#6d5c4c' },
  ])
  // A butterfly: two pairs of wings that fold up about the body.
  add(BUTTERFLY, [
    { points: [0, 0, .08, -.2, 0, .14, -.16, 0, -.02, 0, 0, .08, .16, 0, -.02, .2, 0, .14], tone: '#ffffff', flap: [0, -1, -1, 0, 1, 1] },
    { points: [0, 0, 0, -.15, 0, -.04, -.11, 0, -.15, 0, 0, 0, .11, 0, -.15, .15, 0, -.04], tone: '#e9e9e9', flap: [0, -1, -1, 0, 1, 1] },
    { points: [-.012, 0, -.09, .012, 0, -.09, 0, 0, .12], tone: '#33302c' },
  ])
  // A dragonfly: a long body and four narrow wings that shimmer.
  add(DRAGONFLY, [
    { points: [-.018, 0, -.3, .018, 0, -.3, 0, 0, .16, -.03, .02, .16, .03, .02, .16, 0, .02, .24], tone: '#2f8f9a' },
    { points: [0, .01, .08, -.34, .01, .12, -.3, .01, .03, 0, .01, .08, .3, .01, .03, .34, .01, .12], tone: '#e3f1f4', flap: [0, -1, -1, 0, 1, 1] },
    { points: [0, .01, 0, -.3, .01, -.02, -.27, .01, -.1, 0, .01, 0, .27, .01, -.1, .3, .01, -.02], tone: '#d3e6ea', flap: [0, -1, -1, 0, 1, 1] },
  ])
  const geometry = new THREE.InstancedBufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  geometry.setAttribute('part', new THREE.Float32BufferAttribute(part, 1))
  geometry.setAttribute('flap', new THREE.Float32BufferAttribute(flap, 1))
  geometry.setAttribute('tone', new THREE.Float32BufferAttribute(tone, 3))
  body.dispose()
  head.dispose()
  return geometry
}

/**
 * Discs of open water in the active world, each with the largest radius that stays clear of the bed. `near` holds
 * the discs of the valley and `far` the discs of the land around it.
 */
function openWater() {
  const deep = (x: number, z: number) => groundHeight(x, z) < WATER_LEVEL - .55
  const found: { x: number; z: number; radius: number }[] = []
  const measure = (x: number, z: number) => {
    if (!deep(x, z) || found.some(disc => Math.hypot(disc.x - x, disc.z - z) < 7)) return
    let radius = 0
    for (const r of [2, 3.5, 5, 7, 9]) {
      let open = true
      for (let k = 0; k < 8 && open; k++) open = deep(x + Math.cos(k * Math.PI / 4) * r, z + Math.sin(k * Math.PI / 4) * r)
      if (!open) break
      radius = r
    }
    if (radius) found.push({ x, z, radius })
  }
  // The water in front of a landmark on a shore comes first, so a visitor on a jetty or a bench sees life there.
  const { sites, water } = worldLayout()
  for (const site of sites) {
    const heading = site.heading * Math.PI / 180
    for (const out of [6, 10]) measure(site.x + Math.sin(heading) * out, site.z - Math.cos(heading) * out)
  }
  if (water) measure(water.x, water.z)
  const reach = TERRAIN_HALF_SIZE - 6
  for (let z = -reach; z <= reach; z += 9) for (let x = -reach; x <= reach; x += 9) measure(x, z)
  // The ponds of the land around the valley come last, on a wider lattice.
  const valley = found.length
  const far = WALK_HALF_SIZE - 10
  for (let z = -far; z <= far; z += 12) {
    for (let x = -far; x <= far; x += 12) if (Math.max(Math.abs(x), Math.abs(z)) > reach) measure(x, z)
  }
  return { near: found.slice(0, valley), far: found.slice(valley) }
}

const vertexShader = /* glsl */ `
attribute float part;
attribute float flap;
attribute vec3 tone;
// A fish, a duck, or a dragonfly: the centre of its water on the ground plane, the radius it keeps to, and a
// phase from 0 to 1. A butterfly: its place in the square of air around the camera, and a phase.
attribute vec4 home;
// Colour and kind of the creature.
attribute vec4 tint;
// 1 by day and 0 at dusk, when the butterflies are gone.
uniform float uDay;
varying vec3 vWorldPosition;
varying vec3 vTint;
${LOOK_GLSL}
${GROUND_GLSL}

vec2 scatter(float n) { return vec2(fract(sin(n * 12.9898) * 43758.5453), fract(sin(n * 78.233) * 12543.123)); }

void main() {
  float kind = tint.w;
  float phase = home.w;
  float t = uTime;
  float shown = 1. - step(.5, abs(part - kind));
  vec3 local = position * (.8 + .5 * fract(phase * 3.7));
  vec3 centre;
  vec2 dir;
  float pitch = 0.;
  if (kind < .5) {
    // A fish circles its school under the surface and beats its tail.
    float way = fract(phase * 7.3) < .5 ? 1. : -1.;
    float a = way * t * (.3 + .25 * fract(phase * 3.1)) + phase * 6.283;
    float r = home.z * (.5 + .32 * sin(t * .17 + phase * 20.));
    centre = vec3(home.x + cos(a) * r, WATER_LEVEL - .15, home.y + sin(a) * r);
    local *= .8;
    dir = way * vec2(-sin(a), cos(a));
    local.x += flap * .11 * sin(t * 7. + phase * 30.);
    // About one fish in three jumps: a short arc out of the water, nose up and then down.
    float cycle = fract(t * .019 + phase) / .028;
    float leap = step(fract(phase * 5.7), .34) * step(cycle, 1.);
    centre.y += sin(cycle * 3.1416) * leap * .75;
    pitch = cos(cycle * 3.1416) * leap * 1.1;
  } else if (kind < 1.5) {
    // Ducks paddle a slow loop in a line, and bob.
    float a = t * .1 + phase * 6.283;
    float r = home.z * (.7 + .2 * sin(a * 2. + 1.3));
    centre = vec3(home.x + cos(a) * r, WATER_LEVEL + .02 + .015 * sin(t * 1.7 + phase * 60.), home.y + sin(a) * r * .8);
    dir = normalize(vec2(-sin(a), cos(a) * .8));
    local *= 1.15;
  } else if (kind < 2.5) {
    // A butterfly wanders over a drift of flowers near the camera and folds its wings up as it beats them.
    vec2 anchor = cameraPosition.xz + (fract((home.xy - cameraPosition.xz) / ${BOX.toFixed(1)}) - .5) * ${BOX.toFixed(1)};
    vec2 swing = vec2(t * .43 + phase * 6., t * .37 + phase * 9.);
    vec2 flit = vec2(t * 1.3 + phase * 4., t * 1.1 + phase);
    vec2 p = anchor + vec2(sin(swing.x), cos(swing.y)) * 1.8 + vec2(sin(flit.x), cos(flit.y)) * .5;
    dir = normalize(vec2(cos(swing.x) * .774 + cos(flit.x) * .65, -sin(swing.y) * .666 - sin(flit.y) * .55) + 1e-4);
    vec2 grad;
    float sun;
    vec4 field = groundField(p, grad, sun);
    float rim = length(anchor - cameraPosition.xz) / ${(BOX / 2).toFixed(1)};
    shown *= step(.5, flowerDrift(anchor)) * uDay * step(WATER_LEVEL + .3, field.x) * (1. - step(.94, rim));
    centre = vec3(p.x, field.x + sculpted(p) + .6 + .32 * sin(t * 2.3 + phase * 12.), p.y);
    float beat = .2 + 1.05 * abs(sin(t * 9. + phase * 40.));
    local = vec3(local.x * cos(beat), local.y + abs(local.x) * sin(beat) * abs(flap), local.z);
  } else {
    // A dragonfly hangs over the reeds, darts to a new spot, and hangs again.
    float hop = t * .5 + phase * 10.;
    vec2 from = scatter(floor(hop) + phase * 50.), to = scatter(floor(hop) + 1. + phase * 50.);
    vec2 offset = (mix(from, to, smoothstep(.74, 1., fract(hop))) - .5) * 2. * home.z;
    centre = vec3(home.x + offset.x, WATER_LEVEL + .5 + .5 * fract(phase * 9.1) + .04 * sin(t * 5. + phase * 9.), home.y + offset.y);
    dir = normalize(to - from + 1e-4);
    local.y += abs(flap) * .045 * sin(t * 70. + phase * 9.);
  }
  // Turn the model to its heading, with its nose raised by the pitch.
  vec3 ahead = vec3(dir.x * cos(pitch), sin(pitch), dir.y * cos(pitch));
  vec3 right = vec3(-dir.y, 0., dir.x);
  vec3 up = cross(right, ahead);
  vec3 world = centre + right * local.x + up * local.y + ahead * local.z;
  vWorldPosition = world;
  vTint = tone * tint.rgb;
  gl_Position = shown > .5 ? projectionMatrix * viewMatrix * vec4(world, 1.) : vec4(0., 0., 2., 1.);
}
`

const fragmentShader = /* glsl */ `
varying vec3 vWorldPosition;
varying vec3 vTint;
${LOOK_GLSL}
void main() {
  vec3 n = normalize(cross(dFdx(vWorldPosition), dFdy(vWorldPosition)));
  gl_FragColor = vec4(aerial(sunlit(vTint, n, cloudShade(vWorldPosition.xz)), vWorldPosition), 1.);
}
`

const WINGS = ['#fff6dc', '#ffd24a', '#f29a4a', '#9fc3f5', '#f39ac0']

interface AmbientLifeProps {
  isMobile: boolean
  deformation: TerrainDeformation
}

/**
 * Small life that needs no thought: fish under the water and the odd one that jumps, ducks in a line, butterflies
 * over the flowers by day, and dragonflies at the reeds. All of it is one instanced mesh, and each creature's
 * path is a function of time in the vertex stage.
 */
export default function AmbientLife({ isMobile, deformation }: AmbientLifeProps) {
  const { geometry, material } = useMemo(() => {
    const { uniforms, atmosphere } = look()
    const home: number[] = [], tint: number[] = []
    const colour = new THREE.Color()
    let s = 9173
    const random = () => ((s = Math.imul(s, 1664525) + 1013904223 | 0) >>> 8) / 16777216
    const add = (kind: number, x: number, z: number, radius: number, phase: number, hue = '#ffffff') => {
      home.push(x, z, radius, phase)
      colour.set(hue)
      tint.push(colour.r, colour.g, colour.b, kind)
    }
    // Schools of fish in the open water nearest the landmarks and in two ponds outside the valley, and ducks on
    // the widest water of the valley.
    const { near, far } = openWater()
    const water = isMobile ? near : [...near.slice(0, 5), ...far.slice(0, 2), ...near.slice(5)]
    for (const disc of water.slice(0, isMobile ? 3 : 7)) {
      for (let k = 0; k < (isMobile ? 3 : 4); k++) add(FISH, disc.x, disc.z, Math.min(disc.radius, 4.5), random())
    }
    const wide = [...near].sort((a, b) => b.radius - a.radius)
    const raft = wide[0]
    if (raft && raft.radius >= 3.5) {
      const start = random()
      for (let k = 0; k < (isMobile ? 3 : 5); k++) add(DUCK, raft.x, raft.z, Math.min(raft.radius, 8) * .8, start - k * .034)
    }
    const pair = raft && wide.find(disc => disc !== raft && disc.radius >= 3.5 && Math.hypot(disc.x - raft.x, disc.z - raft.z) > 30)
    if (pair && !isMobile) for (let k = 0; k < 2; k++) add(DUCK, pair.x, pair.z, Math.min(pair.radius, 6) * .8, .4 - k * .05)
    for (let k = 0; k < (isMobile ? 8 : 22); k++) add(BUTTERFLY, random() * BOX, random() * BOX, 0, random(), WINGS[k % WINGS.length])
    // Dragonflies take every few reeds, spread along the banks.
    const reeds = population(isMobile).reeds
    const takes = Math.min(isMobile ? 4 : 10, reeds.length)
    for (let k = 0; k < takes; k++) {
      const reed = reeds[Math.floor((k + .5) * reeds.length / takes)]
      add(DRAGONFLY, reed.position.x, reed.position.z, 2.2, random(), k % 2 ? '#ffffff' : '#ffd0b0')
    }
    const geometry = creatures()
    geometry.setAttribute('home', new THREE.InstancedBufferAttribute(new Float32Array(home), 4))
    geometry.setAttribute('tint', new THREE.InstancedBufferAttribute(new Float32Array(tint), 4))
    geometry.instanceCount = home.length / 4
    const material = new THREE.ShaderMaterial({
      uniforms: {
        ...uniforms,
        ...groundLookup().uniforms,
        uDeformationMap: { value: deformation.getTexture() },
        uDay: { value: atmosphere.mood === 'dusk' ? 0 : 1 },
      },
      vertexShader,
      fragmentShader,
      side: THREE.DoubleSide,
    })
    return { geometry, material }
  }, [isMobile, deformation])
  useEffect(() => () => {
    geometry.dispose()
    material.dispose()
  }, [geometry, material])
  return <mesh geometry={geometry} material={material} frustumCulled={false} />
}
