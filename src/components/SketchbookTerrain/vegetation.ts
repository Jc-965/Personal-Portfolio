// Plant and rock models, the material that lights them like the land, and the shadows they cast on it.
//
// A model is one merged geometry with three extra vertex attributes: `tone` multiplies the colour, `leaf` says
// whether the instance tint applies (1 on foliage, 0 on bark and snow), and `sway` is how far the vertex moves in
// the wind (0 at the base, 1 at the top). One instanced mesh then draws every plant of a species in one call.
import * as THREE from 'three'
import { LOOK_GLSL, look } from './look.ts'
import type { PlacedObject } from './placement.ts'
import { TERRAIN_HALF_SIZE, TERRAIN_WORLD_SIZE } from './terrainField.ts'

interface Part {
  geometry: THREE.BufferGeometry
  tone: THREE.ColorRepresentation
  leaf?: boolean
  /** The part ignores the wind. */
  still?: boolean
}

function merge(parts: Part[], height: number) {
  let count = 0
  const flat = parts.map(part => {
    const geometry = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry
    if (geometry !== part.geometry) part.geometry.dispose()
    count += geometry.attributes.position.count
    return { ...part, geometry }
  })
  const position = new Float32Array(count * 3)
  const tone = new Float32Array(count * 3)
  const leaf = new Float32Array(count)
  const sway = new Float32Array(count)
  let offset = 0
  for (const part of flat) {
    const source = part.geometry.attributes.position
    const colour = new THREE.Color(part.tone)
    for (let i = 0; i < source.count; i++) {
      const y = source.getY(i)
      position.set([source.getX(i), y, source.getZ(i)], (offset + i) * 3)
      colour.toArray(tone, (offset + i) * 3)
      leaf[offset + i] = part.leaf ? 1 : 0
      sway[offset + i] = part.still ? 0 : Math.min(1, Math.max(0, y / height)) ** 1.6
    }
    offset += source.count
    part.geometry.dispose()
  }
  const merged = new THREE.BufferGeometry()
  merged.setAttribute('position', new THREE.BufferAttribute(position, 3))
  merged.setAttribute('tone', new THREE.BufferAttribute(tone, 3))
  merged.setAttribute('leaf', new THREE.BufferAttribute(leaf, 1))
  merged.setAttribute('sway', new THREE.BufferAttribute(sway, 1))
  return merged
}

// A cone whose rim folds in and down at every other vertex, which reads as drooping boughs.
function skirt(radius: number, height: number, base: number, sides: number) {
  const geometry = new THREE.ConeGeometry(radius, height, sides, 1, true)
  const vertices = geometry.attributes.position
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i), z = vertices.getZ(i)
    if (x * x + z * z > radius * radius * .5 && Math.round(Math.atan2(x, z) * sides / (2 * Math.PI)) % 2) {
      vertices.setXYZ(i, x * .7, vertices.getY(i) - height * .14, z * .7)
    }
  }
  geometry.translate(0, base + height / 2, 0)
  return geometry
}

// A rounded mass of foliage. A detail of 0 has 20 faces and suits a small or distant plant, and 1 has 80.
const blob = (radius: number, x: number, y: number, z: number, squash = 1, detail = 1) => {
  const geometry = new THREE.IcosahedronGeometry(radius, detail)
  geometry.scale(1, squash, 1)
  geometry.translate(x, y, z)
  return geometry
}
const post = (bottom: number, top: number, height: number, sides = 6, y = 0) => {
  const geometry = new THREE.CylinderGeometry(top, bottom, height, sides, 1, true)
  geometry.translate(0, y + height / 2, 0)
  return geometry
}

/** A conifer about 5.6 units tall. With `snow`, each tier carries a white cap. */
export function pine(snow = false, sides = 10) {
  const tiers: [number, number, number, string][] = [
    [1.1, 1.55, 2.5, '#b9c9ac'], [2.45, 1.16, 2.1, '#d2dfc0'], [3.6, .76, 2, '#eef4d6'],
  ]
  const parts: Part[] = [{ geometry: post(.13, .07, 1.5, 5), tone: '#6b4a34' }]
  for (const [base, radius, height, tone] of tiers) {
    parts.push({ geometry: skirt(radius, height, base, sides), tone, leaf: true })
    if (snow) {
      const cap = new THREE.ConeGeometry(radius * .7, height * .62, sides, 1, true)
      cap.translate(0, base + height * .72, 0)
      parts.push({ geometry: cap, tone: '#f4f8fc' })
    }
  }
  return merge(parts, 5.6)
}

/** A two-tier conifer for the forest on the slopes outside the valley, with a short trunk for a visitor among them. */
export function farPine(snow = false) {
  const parts: Part[] = [
    { geometry: post(.13, .09, .8, 4), tone: '#6b4a34' },
    { geometry: skirt(1.5, 3, .5, 6), tone: '#b9c9ac', leaf: true },
    { geometry: skirt(.95, 2.6, 2.6, 6), tone: '#e2ecc9', leaf: true },
  ]
  if (snow) {
    const cap = new THREE.ConeGeometry(.7, 1.7, 6, 1, true)
    cap.translate(0, 4.2, 0)
    parts.push({ geometry: cap, tone: '#f4f8fc' })
  }
  return merge(parts, 5.2)
}

/** A round-crowned tree about 4.6 units tall. */
export function broadleaf() {
  return merge([
    { geometry: post(.15, .09, 2.3, 5), tone: '#7a5a41' },
    { geometry: blob(1.45, 0, 3.1, 0, .86), tone: '#c9d6b4', leaf: true },
    { geometry: blob(1.02, .85, 3.75, .3, .9), tone: '#e9f0cd', leaf: true },
    { geometry: blob(.9, -.75, 2.75, -.45, .85), tone: '#a9b99a', leaf: true },
  ], 4.6)
}

/** The maples on campus. Sink the root flare into the slope and fork the trunk inside the crown. */
export function campusTree(distant = false) {
  const bark = '#674733'
  const parts: Part[] = [
    { geometry: post(.24, .105, 3.35, distant ? 4 : 6, -.6), tone: bark },
    { geometry: blob(1.49, 0, 3.24, 0, .94, distant ? 0 : 1), tone: '#c9d6b4', leaf: true },
  ]
  if (!distant) {
    parts.push(
      { geometry: post(.39, .19, .63, 6, -.19), tone: '#573e32' },
      { geometry: blob(1.02, .86, 3.78, .3, .91, 0), tone: '#e9f0cd', leaf: true },
      { geometry: blob(.96, -.82, 2.88, -.43, .85, 0), tone: '#a9b99a', leaf: true },
    )
    for (let i = 0; i < 3; i++) {
      const limb = post(.12, .06, 1.55, 4).rotateZ(.71).rotateY(2.1 * i - .4).translate(0, 1.22 + .24 * i, 0)
      parts.push({ geometry: limb, tone: bark })
    }
  }
  return merge(parts, 4.7)
}

/** A flat-topped desert tree about 3.4 units tall. */
export function acacia() {
  return merge([
    { geometry: post(.14, .08, 2.1, 5), tone: '#6f4e3a' },
    { geometry: blob(1.7, 0, 2.6, 0, .34), tone: '#dfe6c0', leaf: true },
    { geometry: blob(1.1, 1, 2.95, .5, .36), tone: '#f1f4d2', leaf: true },
    { geometry: blob(1.05, -.9, 2.3, -.5, .36), tone: '#b7c29c', leaf: true },
  ], 3.4)
}

/** The same tree with a quarter of the faces and no trunk taper, for the scrub on the far tablelands. */
export function farAcacia() {
  return merge([
    { geometry: post(.14, .1, 2.1, 4), tone: '#6f4e3a' },
    { geometry: blob(1.7, 0, 2.6, 0, .34, 0), tone: '#dfe6c0', leaf: true },
    { geometry: blob(1.1, 1, 2.95, .5, .36, 0), tone: '#f1f4d2', leaf: true },
    { geometry: blob(1.05, -.9, 2.3, -.5, .36, 0), tone: '#b7c29c', leaf: true },
  ], 3.4)
}

/** A column cactus with two arms, about 3.6 units tall. It does not sway. */
export function cactus() {
  const arm = (side: number, y: number, reach: number, rise: number) => {
    const across = new THREE.CylinderGeometry(.14, .14, reach, 6)
    across.rotateZ(Math.PI / 2)
    across.translate(side * reach / 2, y, 0)
    const up = new THREE.CylinderGeometry(.13, .14, rise, 6)
    up.translate(side * reach, y + rise / 2, 0)
    return [across, up, blob(.13, side * reach, y + rise, 0)]
  }
  const parts: Part[] = [
    { geometry: post(.25, .23, 3.2, 7), tone: '#c5d6ab', leaf: true },
    { geometry: blob(.23, 0, 3.2, 0), tone: '#dfecc0', leaf: true },
    ...[...arm(1, 1.5, .62, 1.05), ...arm(-1, 2, .55, .8)].map(geometry => ({ geometry, tone: '#b5c89d', leaf: true })),
  ]
  const model = merge(parts, 3.6)
  const sway = model.attributes.sway.array as Float32Array
  sway.fill(0)
  return model
}

/** A tuft of five blades about 0.45 units tall. */
export function grassTuft() {
  const blades: number[] = []
  for (let i = 0; i < 5; i++) {
    const a = i * 2.4 + .3, lean = .1 + .05 * (i % 3), tall = .3 + .08 * ((i * 7) % 4)
    const x = Math.cos(a) * .09, z = Math.sin(a) * .09
    const wx = Math.cos(a + 1.57) * .035, wz = Math.sin(a + 1.57) * .035
    blades.push(x - wx, 0, z - wz, x + wx, 0, z + wz, x + Math.cos(a) * lean, tall, z + Math.sin(a) * lean)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(blades, 3))
  return merge([{ geometry, tone: '#ffffff', leaf: true }], .42)
}

/** A flower on a stem about 0.4 units tall. The instance tint colours the petals. */
export function flower() {
  const stem = new THREE.BufferGeometry()
  stem.setAttribute('position', new THREE.Float32BufferAttribute([-.016, 0, 0, .016, 0, 0, 0, .34, 0], 3))
  const head = new THREE.OctahedronGeometry(.085, 0)
  head.scale(1, .55, 1)
  head.translate(0, .36, 0)
  return merge([{ geometry: stem, tone: '#5d8a48' }, { geometry: head, tone: '#ffffff', leaf: true }], .4)
}

/** A reed with a seed head, about 1.3 units tall. */
export function reed() {
  const stalk = new THREE.BufferGeometry()
  stalk.setAttribute('position', new THREE.Float32BufferAttribute([
    -.022, 0, 0, .022, 0, 0, .03, 1.2, 0,
    .1, 0, .05, .14, 0, .05, .26, .8, .1,
    -.12, 0, -.04, -.08, 0, -.04, -.2, .65, -.1,
  ], 3))
  const head = new THREE.CylinderGeometry(.034, .034, .24, 5)
  head.translate(.03, 1.08, 0)
  return merge([{ geometry: stalk, tone: '#a9bd74', leaf: true }, { geometry: head, tone: '#6b4a34' }], 1.3)
}

export const boulder = () => merge([{ geometry: new THREE.DodecahedronGeometry(.55, 0), tone: '#ffffff', leaf: true }], 99)
// A bush is two rounded masses of 32 faces each, which keeps a valley of them cheap.
const bush = (radius: number, x: number, y: number, z: number) => {
  const geometry = new THREE.OctahedronGeometry(radius, 1)
  geometry.scale(1, .8, 1)
  geometry.translate(x, y, z)
  return geometry
}
export const shrub = () => merge([
  { geometry: bush(.55, 0, .3, 0), tone: '#cfdbb5', leaf: true },
  { geometry: bush(.4, .4, .28, .2), tone: '#edf3d0', leaf: true },
], 1)
export function log() {
  const geometry = new THREE.CylinderGeometry(.1, .13, 1, 6)
  geometry.rotateZ(Math.PI / 2)
  return merge([{ geometry, tone: '#7b5c41' }], 99)
}

const triangles = (points: number[]) => {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  return geometry
}
const slab = (w: number, h: number, d: number, x: number, y: number, z: number, tilt = 0) => {
  const geometry = new THREE.BoxGeometry(w, h, d)
  geometry.rotateX(tilt)
  geometry.translate(x, y, z)
  return geometry
}
const leg = (length: number, leanX: number, leanZ: number, x: number, z: number) => {
  const geometry = new THREE.CylinderGeometry(.03, .035, length, 5)
  geometry.translate(0, length / 2, 0)
  geometry.rotateZ(leanX)
  geometry.rotateX(leanZ)
  geometry.translate(x, 0, z)
  return geometry
}

/** A small ridge tent with its door facing +z. */
export function tent() {
  const w = 1.25, h = 1.5, d = 1.45
  return merge([
    { geometry: triangles([-w, 0, -d, -w, 0, d, 0, h, d, -w, 0, -d, 0, h, d, 0, h, -d]), tone: '#f1dfae', still: true },
    { geometry: triangles([w, 0, -d, 0, h, -d, 0, h, d, w, 0, -d, 0, h, d, w, 0, d]), tone: '#d8b97c', still: true },
    { geometry: triangles([-w, 0, -d, 0, h, -d, w, 0, -d]), tone: '#c9a66b', still: true },
    { geometry: triangles([-w, 0, d, w, 0, d, 0, h, d]), tone: '#e5cf98', still: true },
    { geometry: triangles([-.42, 0, d + .01, .42, 0, d + .01, 0, h * .78, d + .01]), tone: '#4a3a30', still: true },
  ], 99)
}

/** A field easel with a small painting of the valley on it, facing +z. */
export function easel() {
  return merge([
    { geometry: leg(1.9, .16, -.12, -.42, .1), tone: '#8a6a47', still: true },
    { geometry: leg(1.9, -.16, -.12, .42, .1), tone: '#8a6a47', still: true },
    { geometry: leg(1.85, 0, .36, 0, -.55), tone: '#7a5c3e', still: true },
    { geometry: slab(1.1, .05, .1, 0, .82, .1), tone: '#7a5c3e', still: true },
    { geometry: slab(1.02, .78, .04, 0, 1.26, .06, -.12), tone: '#fbf4dc', still: true },
    { geometry: slab(.9, .3, .02, 0, 1.42, .1, -.12), tone: '#8fc3d4', still: true },
    { geometry: slab(.9, .16, .025, 0, 1.2, .12, -.12), tone: '#e9b06a', still: true },
    { geometry: slab(.9, .2, .03, 0, 1.03, .14, -.12), tone: '#5f9457', still: true },
  ], 99)
}

/** A cairn of four stones with a pennant on a stick. Only the pennant moves in the wind. */
export function cairn() {
  const stone = (radius: number, y: number, turn: number) => {
    const geometry = new THREE.DodecahedronGeometry(radius, 0)
    geometry.scale(1, .58, 1)
    geometry.rotateY(turn)
    geometry.translate(0, y, 0)
    return geometry
  }
  const model = merge([
    { geometry: stone(.62, .3, 0), tone: '#9a9da3', still: true },
    { geometry: stone(.48, .78, 1.1), tone: '#b3b5ba', still: true },
    { geometry: stone(.36, 1.16, 2.3), tone: '#8d9097', still: true },
    { geometry: stone(.24, 1.45, .6), tone: '#c2c4c8', still: true },
    { geometry: post(.03, .025, 1.5, 5, 1.5), tone: '#6b4a34', still: true },
    { geometry: triangles([0, 3, 0, 0, 2.62, 0, .78, 2.8, 0]), tone: '#d8523c', still: true },
  ], 3)
  // The pennant is the last triangle. Its edge on the stick stays put and its tip flaps.
  const sway = model.attributes.sway.array as Float32Array
  sway[sway.length - 1] = 1
  return model
}

/** Three logs leaning together inside a ring of stones. */
export function firewood() {
  const parts: Part[] = []
  for (let i = 0; i < 3; i++) {
    const geometry = new THREE.CylinderGeometry(.06, .08, .7, 5)
    geometry.translate(0, .3, 0)
    geometry.rotateZ(.75)
    geometry.rotateY(i * 2.1)
    parts.push({ geometry, tone: '#4a3527', still: true })
  }
  for (let i = 0; i < 7; i++) {
    const geometry = new THREE.DodecahedronGeometry(.13 + .04 * (i % 3), 0)
    geometry.translate(Math.cos(i * .9) * .52, .06, Math.sin(i * .9) * .52)
    parts.push({ geometry, tone: i % 2 ? '#8f9299' : '#a9abb0', still: true })
  }
  return merge(parts, 99)
}

/** A trail post with two arrow boards, about 2.4 units tall. The boards face +z. */
export function signpost() {
  // An arrow board: a plank with a pointed end, as two triangles and a tip.
  const board = (y: number, way: number, length: number, tone: string): Part => {
    const from = -.18 * way, to = length * way, tip = (length + .24) * way
    const turned = triangles([
      from, y - .13, .07, to, y - .13, .07, to, y + .13, .07,
      from, y - .13, .07, to, y + .13, .07, from, y + .13, .07,
      to, y - .13, .07, tip, y, .07, to, y + .13, .07,
    ])
    turned.rotateY(way * .22)
    return { geometry: turned, tone, still: true }
  }
  return merge([
    { geometry: post(.07, .055, 2.4, 6), tone: '#7a5c3e', still: true },
    { geometry: slab(.2, .06, .2, 0, 2.42, 0), tone: '#5d4530', still: true },
    board(2.02, 1, .95, '#f1e2b8'),
    board(1.66, -1, .8, '#e2c98f'),
    board(1.3, 1, .7, '#f1e2b8'),
  ], 99)
}

/** A plank jetty that runs 7.4 units along +z from its origin on the shore, with its deck half a unit up. */
export function jetty() {
  const parts: Part[] = []
  for (let i = 0; i < 9; i++) {
    parts.push({ geometry: slab(1.5, .09, .76, 0, .5, -.3 + i * .82), tone: i % 2 ? '#b08d63' : '#9b7a55', still: true })
  }
  for (const z of [.4, 3.3, 6.4]) {
    for (const x of [-.72, .72]) {
      const pile = post(.09, .08, z > 6 ? 3 : 2.5, 5, -1.9)
      pile.translate(x, 0, z)
      parts.push({ geometry: pile, tone: '#6b5038', still: true })
    }
  }
  return merge(parts, 99)
}

/** A rowing boat 2.7 units long with its bow toward +z. The origin is on the keel. */
export function boat() {
  const bow = [0, .5, 1.45], keelFore = [0, 0, .85], keelAft = [0, 0, -1.05]
  const left = [-.56, .42, .15], right = [.56, .42, .15], sternLeft = [-.42, .44, -1.25], sternRight = [.42, .44, -1.25]
  return merge([
    { geometry: triangles([...bow, ...keelFore, ...left, ...left, ...keelFore, ...keelAft, ...left, ...keelAft, ...sternLeft]),
      tone: '#c9573d', still: true },
    { geometry: triangles([...bow, ...right, ...keelFore, ...right, ...keelAft, ...keelFore, ...right, ...sternRight, ...keelAft]),
      tone: '#b54a34', still: true },
    { geometry: triangles([...sternLeft, ...keelAft, ...sternRight]), tone: '#a8432f', still: true },
    { geometry: slab(.98, .05, .26, 0, .3, -.25), tone: '#f1e2b8', still: true },
    { geometry: slab(.76, .05, .24, 0, .32, .62), tone: '#e2c98f', still: true },
  ], 99)
}

/** A plank bench 1.9 units wide. Whoever sits on it looks toward +z. */
export function bench() {
  return merge([
    { geometry: slab(1.9, .08, .5, 0, .56, 0), tone: '#b08d63', still: true },
    { geometry: slab(1.9, .36, .07, 0, 1.02, -.27, -.14), tone: '#9b7a55', still: true },
    ...[-.8, .8].flatMap(x => [
      { geometry: slab(.09, .56, .09, x, .26, .18), tone: '#6b5038', still: true },
      { geometry: slab(.09, 1.2, .09, x, .58, -.24, -.1), tone: '#6b5038', still: true },
    ]),
  ], 99)
}

/** Where the two small stones of `standingStones` stand, as x and z from the tall one. */
export const STONE_RING = [[-2, .3], [1.8, .6]] as const

/** A standing stone 3 units tall with two smaller stones beside it. */
export function standingStones() {
  const stone = (height: number, width: number, x: number, z: number, lean: number, turn: number) => {
    const geometry = new THREE.CylinderGeometry(width * .62, width, height, 5, 1)
    geometry.translate(0, height / 2 - .25, 0)
    geometry.rotateZ(lean)
    geometry.rotateY(turn)
    geometry.translate(x, 0, z)
    return geometry
  }
  return merge([
    { geometry: stone(3.2, .5, 0, 0, .05, .4), tone: '#a3a6ab', still: true },
    { geometry: stone(1.7, .42, STONE_RING[0][0], STONE_RING[0][1], -.1, 1.3), tone: '#8d9097', still: true },
    { geometry: stone(1.15, .4, STONE_RING[1][0], STONE_RING[1][1], .16, 2.2), tone: '#b9bbc0', still: true },
  ], 99)
}

// Walls, roof, and door per biome: a timber cabin, an adobe house, and a refuge with snow on its roof.
const HUTS = [
  { wall: '#a8825a', gable: '#96724e', roof: ['#6f4a3a', '#80574a'], door: '#4a3a30' },
  { wall: '#dcaa7c', gable: '#cf9a6c', roof: ['#b5714c', '#c47f58'], door: '#6b4330' },
  { wall: '#8f7760', gable: '#806a56', roof: ['#eef3f8', '#dfe8f0'], door: '#3f3a3a' },
]

/** A one-room hut 3.2 units wide and 3.1 tall, with its door on the +z wall. It stands on a stone footing. */
export function hut(kind: number) {
  const look = HUTS[kind] ?? HUTS[0]
  const eave = 1.82, ridge = 3.1, reach = 1.78, half = 1.86
  return merge([
    { geometry: slab(3.44, .7, 3.04, 0, -.2, 0), tone: '#8d9097', still: true },
    { geometry: slab(3.2, 1.9, 2.8, 0, .95, 0), tone: look.wall, still: true },
    { geometry: triangles([-1.6, 1.9, -1.4, -1.6, 1.9, 1.4, -1.6, ridge - .05, 0, 1.6, 1.9, 1.4, 1.6, 1.9, -1.4, 1.6, ridge - .05, 0]),
      tone: look.gable, still: true },
    { geometry: triangles([-half, ridge, 0, -half, eave, reach, half, eave, reach, -half, ridge, 0, half, eave, reach, half, ridge, 0]),
      tone: look.roof[0], still: true },
    { geometry: triangles([-half, ridge, 0, half, eave, -reach, -half, eave, -reach, -half, ridge, 0, half, ridge, 0, half, eave, -reach]),
      tone: look.roof[1], still: true },
    { geometry: slab(.72, 1.34, .05, .38, .82, 1.41), tone: look.door, still: true },
    { geometry: slab(.62, .5, .05, -.82, 1.16, 1.41), tone: '#f6dc8e', still: true },
    { geometry: slab(.36, 1, .36, -.9, 2.85, -.55), tone: '#77797f', still: true },
  ], 99)
}

/**
 * The material for every plant and rock. It lights a face from the shared sun and sky, lets sunlight through
 * foliage, fades the result with distance like the land, and bends the model with the wind in proportion to each
 * vertex's `sway`. `partAmount` is how far, in
 * world units, the top of a low plant leans away from the walker.
 */
export function plantMaterial(swayAmount: number, doubleSided = false, partAmount = 0) {
  return new THREE.ShaderMaterial({
    uniforms: { ...look().uniforms, uSway: { value: swayAmount }, uPart: { value: partAmount } },
    side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    vertexShader: /* glsl */ `
      attribute vec3 tone;
      attribute float leaf;
      attribute float sway;
      attribute float lit;
      uniform float uSway;
      uniform float uPart;
      varying vec3 vWorldPosition;
      varying vec3 vTint;
      varying float vSun;
      varying float vLeaf;
      ${LOOK_GLSL}
      void main() {
        mat4 model = modelMatrix;
        vec3 tint = vec3(1.);
        float sunVisible = 1.;
      #ifdef USE_INSTANCING
        model = model * instanceMatrix;
        sunVisible = lit;
      #endif
      #ifdef USE_INSTANCING_COLOR
        tint = instanceColor;
      #endif
        vec4 world = model * vec4(position, 1.);
        // A lean that follows the gusts, a faster flutter that travels across the valley, and a deeper bow as a
        // gust front passes the plant.
        float phase = dot(model[3].xz, vec2(.31, .23));
        float gust = uWind.z + uWind.w * (.55 + .45 * sin(uTime * .9 - phase * .4)) + gustFront(model[3].xz) * .9;
        float bend = sway * uSway * gust * (.62 + .38 * sin(uTime * 1.9 + phase + world.y * .6));
        world.xz += uWind.xy * bend;
        // Low plants lean away from the walker's feet.
        vec2 away = world.xz - cameraPosition.xz;
        float close = (1. - smoothstep(.25, 1.7, length(away))) * step(abs(cameraPosition.y - model[3].y - 2.4), 2.4);
        world.xz += normalize(away + 1e-4) * close * sway * uPart;
        vWorldPosition = world.xyz;
        vTint = tone * mix(vec3(1.), tint, leaf);
        vSun = sunVisible * cloudShade(world.xz);
        vLeaf = leaf;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vWorldPosition;
      varying vec3 vTint;
      varying float vSun;
      varying float vLeaf;
      ${LOOK_GLSL}
      void main() {
        vec3 n = normalize(cross(dFdx(vWorldPosition), dFdy(vWorldPosition)));
        if (!gl_FrontFacing) n = -n;
        vec3 colour = sunlit(vTint, n, vSun);
        // Sunlight passes through foliage, so the side of a crown that faces away from the sun glows with it.
        colour += vTint * uSunLight * (vLeaf * vSun * .6 * max(0., -dot(n, uSun)));
        gl_FragColor = vec4(aerial(colour + firelight(vTint, vWorldPosition), vWorldPosition), 1.);
      }
    `,
  })
}

/** Which tree stands at a placement. Each biome mixes two species. */
export type Species = 'pine' | 'broadleaf' | 'acacia' | 'cactus'
export function speciesOf(tree: PlacedObject, kind: number): Species {
  // The yaw is uniform in 0 to 2 pi, which makes it a free random number per tree.
  const roll = tree.rotation / (Math.PI * 2)
  if (kind === 1) return roll < .42 || tree.sample.moisture < .3 ? 'cactus' : 'acacia'
  if (kind === 2) return 'pine'
  // Every tree of the campus is a broadleaf.
  if (kind === 3) return 'broadleaf'
  return roll < .24 && tree.sample.height < 6 && tree.sample.moisture > .35 ? 'broadleaf' : 'pine'
}
const HEIGHTS: Record<Species, [number, number]> = { pine: [5.6, 1.5], broadleaf: [4.6, 1.5], acacia: [3.4, 1.7], cactus: [3.6, .5] }
/** The uniform scale a placed tree is drawn at. */
export const treeSize = (tree: PlacedObject) => .62 + .28 * tree.scale

/**
 * Paints the shadows that trees and rocks cast, seen from above, into a texture that covers the valley. Shadow
 * amount is in the red channel, with +x to the right and +z down the image. Each shadow runs away from the sun
 * and is as long as the low sun makes it.
 */
export function castShadows(trees: PlacedObject[], kind: number, rocks: PlacedObject[], sun: readonly [number, number, number]) {
  // About six texels per world unit, which keeps the edge of a trunk's shadow sharp.
  const size = 1280
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, size, size)
  const flat = Math.hypot(sun[0], sun[2]) || 1
  const stretch = Math.min(7, flat / Math.max(.05, sun[1]))
  const angle = Math.atan2(-sun[2], -sun[0])
  const scale = size / TERRAIN_WORLD_SIZE
  ctx.fillStyle = '#f00'
  // Browsers without canvas filters paint the same shapes with hard edges.
  ctx.filter = 'blur(2px)'
  const begin = (x: number, z: number) => {
    ctx.setTransform(scale, 0, 0, scale, (x + TERRAIN_HALF_SIZE) * scale, (z + TERRAIN_HALF_SIZE) * scale)
    ctx.rotate(angle)
    ctx.beginPath()
  }
  for (const tree of trees) {
    const species = speciesOf(tree, kind)
    const [height, crown] = HEIGHTS[species]
    const length = height * treeSize(tree) * stretch
    const width = crown * treeSize(tree)
    begin(tree.position.x, tree.position.z)
    if (species === 'pine') {
      // Three stacked tiers, each narrower, ending in a point.
      ctx.moveTo(0, -.12)
      for (const [at, wide] of [[.2, .16], [.24, 1], [.5, .46], [.52, .74], [.72, .3], [.74, .5], [1, 0]]) ctx.lineTo(length * at, -width * wide)
      for (const [at, wide] of [[.74, .5], [.72, .3], [.52, .74], [.5, .46], [.24, 1], [.2, .16]]) ctx.lineTo(length * at, width * wide)
      ctx.lineTo(0, .12)
    } else {
      ctx.rect(0, -.14, length * (species === 'cactus' ? 1 : .6), .28)
      if (species !== 'cactus') ctx.ellipse(length * .72, 0, length * .3, width, 0, 0, Math.PI * 2)
    }
    ctx.fill()
  }
  if (kind === 3) {
    // Contact shade at the root and a continuous narrow shadow out to the crown.
    ctx.filter = 'none'
    ctx.fillStyle = '#c00'
    for (const tree of trees) {
      const size = treeSize(tree)
      begin(tree.position.x, tree.position.z)
      ctx.ellipse(0, 0, .47 * size, .39 * size, 0, 0, Math.PI * 2)
      ctx.rect(0, -.11, 2.85 * size * stretch, .22)
      ctx.fill()
    }
  }
  for (const rock of rocks) {
    begin(rock.position.x, rock.position.z)
    ctx.ellipse(.35 * rock.scale * stretch, 0, .5 * rock.scale * stretch, .42 * rock.scale, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.flipY = false
  texture.colorSpace = THREE.NoColorSpace
  texture.generateMipmaps = false
  texture.minFilter = texture.magFilter = THREE.LinearFilter
  return texture
}
