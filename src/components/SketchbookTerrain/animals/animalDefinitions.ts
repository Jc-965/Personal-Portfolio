import * as THREE from 'three'
import { PART, RIGS, type Rig } from './animalRig.ts'

// Low-poly animals built from boxes, spheres, and cylinders. The x axis points from tail to head, y is up, and the
// feet rest near y = 0. Every part carries a colour and the joint it turns around, which the pose shader reads from
// the `rig` attribute. animalRig.ts describes that attribute.
//
// The props that the animals use are built the same way from parts that never move: a burrow, the stick of a game
// of fetch, and the heart that rises from an animal that enjoys being petted.

/** The species that audio/voices.ts and audio/foley.ts have a voice for. */
export type AnimalType = 'capybara' | 'tasmanianDevil' | 'scotty' | 'deer' | 'bird' | 'rabbit'
/** Every species. audio/creatures.ts voices the ones that are not an AnimalType. */
export type Creature = AnimalType | 'fox' | 'squirrel' | 'goat' | 'penguin' | 'tortoise' | 'heron'
/** Which model of a species to build: an adult, the antlered deer that leads a herd, or a young animal. */
export type Variant = 'adult' | 'leader' | 'young'
/** A prop that is drawn with the animals. */
export type Prop = 'burrow' | 'stick' | 'heart'

export const CREATURES: readonly Creature[] = [
  'deer', 'capybara', 'rabbit', 'tasmanianDevil', 'scotty', 'bird', 'fox', 'squirrel', 'goat', 'penguin', 'tortoise',
  'heron',
]

type Pair = readonly [number, number]
/** The four numbers of the `rig` attribute for one part. */
type Joint = [number, number, number, number]

interface Piece {
  geometry: THREE.BufferGeometry
  tint: string
  joint: Joint
}

/** Marks a neck part whose vertices bend by how far along the neck they sit. */
const ALONG_NECK = -1
const SIDES = [1, -1] as const

function box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number) {
  return new THREE.BoxGeometry(sx, sy, sz).translate(cx, cy, cz)
}

function ball(cx: number, cy: number, cz: number, r: number, segments = 4) {
  return new THREE.SphereGeometry(r, segments, segments).translate(cx, cy, cz)
}

/** A ball with a different radius along each axis. */
function egg(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, segments = 5) {
  return new THREE.SphereGeometry(1, segments, segments).scale(rx, ry, rz).translate(cx, cy, cz)
}

function post(cx: number, cy: number, cz: number, r: number, h: number) {
  return new THREE.CylinderGeometry(r, r, h, 4).translate(cx, cy, cz)
}

function spike(cx: number, cy: number, cz: number, r: number, h: number) {
  return new THREE.ConeGeometry(r, h, 4).translate(cx, cy, cz)
}

/** A box that runs from one point to another in the xy plane. */
function bone(from: Pair, to: Pair, thick: number, width: number, z = 0) {
  const dx = to[0] - from[0], dy = to[1] - from[1]
  return new THREE.BoxGeometry(Math.hypot(dx, dy), thick, width)
    .rotateZ(Math.atan2(dy, dx))
    .translate((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, z)
}

/** Scale a part around a point in the xy plane. A young animal's head is large for its body. */
function grow<T extends THREE.BufferGeometry>(geometry: T, around: Pair, by: number) {
  return geometry.translate(-around[0], -around[1], 0).scale(by, by, by).translate(around[0], around[1], 0)
}

/** Where a point lands when the part it belongs to is grown around another point. */
const grown = (point: Pair, around: Pair, by: number): Pair =>
  [around[0] + (point[0] - around[0]) * by, around[1] + (point[1] - around[1]) * by]

// Constructors for each kind of part. They attach the joint that the pose shader needs.
const torso = (geometry: THREE.BufferGeometry, tint: string): Piece => ({ geometry, tint, joint: [0, 0, 0, PART.torso] })
const neck = (geometry: THREE.BufferGeometry, tint: string): Piece => ({ geometry, tint, joint: [0, 0, ALONG_NECK, PART.neck] })
const head = (geometry: THREE.BufferGeometry, tint: string): Piece => ({ geometry, tint, joint: [0, 0, 2, PART.neck] })
const ear = (geometry: THREE.BufferGeometry, tint: string, base: Pair): Piece =>
  ({ geometry, tint, joint: [base[0], base[1], 0, PART.ear] })
const tail = (geometry: THREE.BufferGeometry, tint: string, base: Pair): Piece =>
  ({ geometry, tint, joint: [base[0], base[1], 0, PART.tail] })
// Legs move in diagonal pairs: the right front leg swings with the left hind leg.
const frontLeg = (geometry: THREE.BufferGeometry, tint: string, shoulder: Pair, side: number): Piece =>
  ({ geometry, tint, joint: [shoulder[0], shoulder[1], side, PART.frontLeg] })
const hindLeg = (geometry: THREE.BufferGeometry, tint: string, hip: Pair, side: number): Piece =>
  ({ geometry, tint, joint: [hip[0], hip[1], -side, PART.hindLeg] })
const wing = (geometry: THREE.BufferGeometry, tint: string, root: readonly [number, number, number]): Piece =>
  ({ geometry, tint, joint: [root[1], root[2], root[0], PART.wing] })

/**
 * Concatenate the parts' triangles into one non-indexed geometry with `position`, `color`, and `rig` attributes.
 * The geometry has no normals, because the animal material lights each face from its screen-space derivatives.
 *
 * An indexed part expands to one vertex per index once it is non-indexed, so the arrays are sized by index count.
 */
function assemble(pieces: Piece[], rig: Rig): THREE.BufferGeometry {
  let total = 0
  for (const { geometry } of pieces) total += geometry.index ? geometry.index.count : geometry.attributes.position.count

  const positions = new Float32Array(total * 3)
  const colours = new Float32Array(total * 3)
  const joints = new Float32Array(total * 4)
  const colour = new THREE.Color()
  const neckX = rig.head[0] - rig.neck[0], neckY = rig.head[1] - rig.neck[1]
  const neckLength = neckX * neckX + neckY * neckY
  let offset = 0
  for (const piece of pieces) {
    const triangles = piece.geometry.toNonIndexed()
    const position = triangles.attributes.position
    colour.set(piece.tint)
    for (let i = 0; i < position.count; i++) {
      const at = offset + i
      const x = position.getX(i), y = position.getY(i)
      positions[at * 3] = x
      positions[at * 3 + 1] = y
      positions[at * 3 + 2] = position.getZ(i)
      colour.toArray(colours, at * 3)
      joints.set(piece.joint, at * 4)
      if (piece.joint[2] === ALONG_NECK) {
        const along = ((x - rig.neck[0]) * neckX + (y - rig.neck[1]) * neckY) / neckLength
        joints[at * 4 + 2] = Math.min(1, Math.max(0, along))
      }
    }
    offset += position.count
    triangles.dispose()
    piece.geometry.dispose()
  }

  const merged = new THREE.BufferGeometry()
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  merged.setAttribute('color', new THREE.BufferAttribute(colours, 3))
  merged.setAttribute('rig', new THREE.BufferAttribute(joints, 4))
  return merged
}

/** The colours of one species in one biome. */
interface Palette {
  coat: string
  /** Belly, muzzle, and throat. */
  under: string
  /** Eyes, nose, hooves, and wing tips. */
  dark: string
  /** Tail flash, rump, and wing bars. */
  light: string
  /** Antlers, inner ears, beak, or scarf. */
  accent: string
}

// One palette per world kind, in the order forest lake, desert mesas, glacier. A kind without an entry of its own
// uses the first. The ground is mid green, tan and rust, or snow, so every coat is much darker or much lighter than
// the ground under it and carries accents of the opposite value.
const PALETTES: Record<Creature, readonly Palette[]> = {
  deer: [
    { coat: '#8f3d17', under: '#f6e2b4', dark: '#2b1a12', light: '#fff8ea', accent: '#ecdcb4' },
    { coat: '#4a2717', under: '#f1d9ac', dark: '#1c110c', light: '#fff8ea', accent: '#f3e6c4' },
    { coat: '#5c3319', under: '#f0dcb6', dark: '#22140d', light: '#fff4dc', accent: '#8a6a45' },
  ],
  capybara: [
    { coat: '#7a4a20', under: '#dbb27c', dark: '#2a190e', light: '#ecd2a4', accent: '#4a2c14' },
    { coat: '#4d2c19', under: '#cb9c6a', dark: '#1f120b', light: '#e8cfa6', accent: '#2f1b10' },
    { coat: '#573220', under: '#cfa676', dark: '#24150d', light: '#ecd9b8', accent: '#341f13' },
  ],
  tasmanianDevil: [
    { coat: '#1c191d', under: '#2b262c', dark: '#0d0b0e', light: '#fff6e8', accent: '#e0778c' },
    { coat: '#1c191d', under: '#2b262c', dark: '#0d0b0e', light: '#fff6e8', accent: '#e0778c' },
    { coat: '#1c191d', under: '#2b262c', dark: '#0d0b0e', light: '#fff6e8', accent: '#e0778c' },
  ],
  scotty: [
    { coat: '#1b1a21', under: '#4a4853', dark: '#0c0b10', light: '#f4efe6', accent: '#d7263d' },
    { coat: '#1b1a21', under: '#4a4853', dark: '#0c0b10', light: '#f4efe6', accent: '#1f6fd6' },
    { coat: '#1b1a21', under: '#4a4853', dark: '#0c0b10', light: '#f4efe6', accent: '#d7263d' },
  ],
  rabbit: [
    { coat: '#fff1d2', under: '#ffffff', dark: '#2d2019', light: '#ffffff', accent: '#f2a0a8' },
    { coat: '#4e433b', under: '#f6ead6', dark: '#1d1612', light: '#ffffff', accent: '#e89aa0' },
    { coat: '#55361f', under: '#f3e4cc', dark: '#20140c', light: '#ffffff', accent: '#e89aa0' },
  ],
  bird: [
    { coat: '#d8291c', under: '#ff8a5c', dark: '#1b1416', light: '#fff4e0', accent: '#ffb21e' },
    { coat: '#1560c9', under: '#f7f3ea', dark: '#0f1d3a', light: '#ffffff', accent: '#ffb21e' },
    { coat: '#d8291c', under: '#ff8a5c', dark: '#1b1416', light: '#fff4e0', accent: '#ffb21e' },
  ],
  // A red fox in the forest, a dark desert fox, and the slate coat of a blue arctic fox on the snow.
  fox: [
    { coat: '#c8551b', under: '#f4e3c8', dark: '#22160f', light: '#fff6e6', accent: '#3a2216' },
    { coat: '#5b3422', under: '#ecd8b6', dark: '#1c120c', light: '#fff6e6', accent: '#2c1a11' },
    { coat: '#535b6b', under: '#b4bcc8', dark: '#171a21', light: '#eef1f5', accent: '#2b303a' },
  ],
  // The fourth entry is the grey squirrel of a campus lawn.
  squirrel: [
    { coat: '#b5541f', under: '#f6e6c8', dark: '#23160e', light: '#f0c79a', accent: '#7a3413' },
    { coat: '#5f3f2a', under: '#ead7b8', dark: '#1f140d', light: '#c9a783', accent: '#3f2a1c' },
    { coat: '#4f4a48', under: '#e8e2d8', dark: '#191614', light: '#b9b2a8', accent: '#2c2927' },
    { coat: '#6e6a66', under: '#f2eee6', dark: '#1c1a19', light: '#d9d4cc', accent: '#45413e' },
  ],
  // A white goat on the green slopes, a brown one on the mesas, and a dark winter coat against the snow.
  goat: [
    { coat: '#efe9dc', under: '#fffdf6', dark: '#221c18', light: '#ffffff', accent: '#2b2622' },
    { coat: '#6e4a30', under: '#e9d6b8', dark: '#1f1510', light: '#f4e6cc', accent: '#3a2a1e' },
    { coat: '#4b4038', under: '#8a7c70', dark: '#16110e', light: '#d8cec2', accent: '#1e1814' },
  ],
  penguin: [
    { coat: '#1d2330', under: '#fbfaf4', dark: '#0c0e14', light: '#f4f1e6', accent: '#f2a12e' },
  ],
  tortoise: [
    { coat: '#55663a', under: '#d9c98a', dark: '#1d1a12', light: '#8c9a55', accent: '#6f6a45' },
    { coat: '#4f3d28', under: '#d8bf8c', dark: '#1b140d', light: '#86693f', accent: '#5e5238' },
    { coat: '#3f4a34', under: '#cfc08a', dark: '#17150f', light: '#6f7c4c', accent: '#59553a' },
  ],
  // A grey heron at the lake, a white egret on the desert river, and a darker bird against the ice.
  heron: [
    { coat: '#5f7896', under: '#e9eef2', dark: '#1b2230', light: '#f7f8f6', accent: '#f0b232' },
    { coat: '#f7f5ee', under: '#ffffff', dark: '#22201c', light: '#ffffff', accent: '#f0b232' },
    { coat: '#3f4f66', under: '#c9d3de', dark: '#141a24', light: '#e6ebf0', accent: '#e8a52e' },
  ],
}

// Deer: long legs, a neck that reaches the ground, a pale rump, and a tail that is white underneath. The herd's
// leader carries antlers. A fawn has a larger head and ears for its body and rows of pale spots along its back.
function deer(c: Palette, variant: Variant) {
  const rig = RIGS.deer
  const young = variant === 'young'
  const size = young ? 1.2 : 1
  const shoulder: Pair = [.25, .57]
  const earBase = grown([.44, 1.31], rig.head, size)
  const tailBase: Pair = [-.37, .88]
  const skull = (geometry: THREE.BufferGeometry, tint: string) => head(grow(geometry, rig.head, size), tint)
  const lug = (geometry: THREE.BufferGeometry, tint: string) => ear(grow(geometry, rig.head, size), tint, earBase)
  return assemble([
    torso(box(0, .73, 0, .74, .33, .3), c.coat),
    torso(box(.24, .7, 0, .26, .36, .31), c.coat),
    torso(box(-.22, .72, 0, .32, .36, .33), c.coat),
    torso(box(0, .565, 0, .56, .05, .25), c.under),
    torso(box(-.378, .76, 0, .03, .24, .27), c.light),
    ...SIDES.flatMap(side => [
      torso(box(-.22, .85, side * .172, .05, .04, .02), c.under),
      torso(box(-.1, .79, side * .172, .05, .04, .02), c.under),
      torso(box(.05, .85, side * .157, .045, .035, .02), c.under),
      ...(young ? [
        torso(box(-.3, .78, side * .172, .045, .04, .02), c.light),
        torso(box(-.16, .86, side * .157, .045, .035, .02), c.light),
        torso(box(-.02, .8, side * .157, .045, .04, .02), c.light),
        torso(box(.14, .8, side * .162, .045, .04, .02), c.light),
        torso(box(.2, .86, side * .162, .04, .035, .02), c.light),
      ] : []),
    ]),
    neck(bone(rig.neck, rig.head, .17, .14), c.coat),
    neck(bone([.37, .85], [.52, 1.13], .05, .1), c.under),
    skull(box(.52, 1.235, 0, .22, .17, .17), c.coat),
    skull(box(.665, 1.2, 0, .14, .11, .115), c.under),
    skull(box(.74, 1.21, 0, .03, .07, .09), c.dark),
    ...SIDES.flatMap(side => [
      skull(ball(.55, 1.265, side * .086, .028, 3), c.dark),
      lug(box(.43, 1.375, side * .125, .05, .14, .08), c.coat),
      lug(box(.447, 1.375, side * .13, .03, .1, .05), c.under),
      frontLeg(post(.25, .42, side * .105, .042, .32), c.coat, shoulder, side),
      frontLeg(post(.25, .15, side * .105, .03, .26), c.dark, shoulder, side),
      frontLeg(box(.26, 0, side * .105, .075, .05, .065), c.dark, shoulder, side),
      hindLeg(box(-.25, .5, side * .115, .13, .2, .08), c.coat, rig.hip, side),
      hindLeg(post(-.25, .42, side * .115, .042, .32), c.coat, rig.hip, side),
      hindLeg(post(-.25, .15, side * .115, .03, .26), c.dark, rig.hip, side),
      hindLeg(box(-.24, 0, side * .115, .075, .05, .065), c.dark, rig.hip, side),
    ]),
    ...(variant === 'leader' ? SIDES.flatMap(side => [
      head(box(.46, 1.47, side * .09, .035, .34, .035), c.accent),
      head(box(.52, 1.43, side * .105, .13, .028, .028), c.accent),
      head(box(.5, 1.56, side * .11, .12, .028, .028), c.accent),
      head(box(.4, 1.52, side * .1, .1, .028, .028), c.accent),
    ]) : []),
    tail(box(-.4, .8, 0, .06, .17, .1), c.light, tailBase),
    tail(box(-.435, .81, 0, .02, .15, .105), c.coat, tailBase),
  ], rig)
}

// Capybara: a barrel body on short legs with a blunt, pale muzzle and small dark ears. It has no visible tail.
function capybara(c: Palette) {
  const rig = RIGS.capybara
  const shoulder: Pair = [.24, .2]
  const earBase: Pair = [.33, .69]
  return assemble([
    torso(box(0, .37, 0, .78, .44, .46), c.coat),
    torso(box(-.05, .6, 0, .56, .08, .38), c.coat),
    torso(box(-.4, .36, 0, .08, .34, .38), c.coat),
    torso(box(0, .165, 0, .66, .06, .4), c.under),
    neck(box(.3, .47, 0, .16, .32, .34), c.coat),
    head(box(.45, .56, 0, .36, .28, .3), c.coat),
    head(box(.64, .52, 0, .14, .22, .26), c.under),
    head(box(.715, .57, 0, .02, .09, .16), c.dark),
    ...SIDES.flatMap(side => [
      head(ball(.5, .66, side * .152, .035, 3), c.dark),
      ear(box(.33, .735, side * .12, .07, .09, .05), c.accent, earBase),
      frontLeg(post(.24, .1, side * .15, .065, .2), c.accent, shoulder, side),
      frontLeg(box(.26, 0, side * .15, .12, .05, .1), c.dark, shoulder, side),
      hindLeg(post(-.24, .1, side * .15, .065, .2), c.accent, rig.hip, side),
      hindLeg(box(-.22, 0, side * .15, .12, .05, .1), c.dark, rig.hip, side),
    ]),
  ], rig)
}

// Tasmanian devil: a stocky black body with a white chest crescent and rump band, round pink ears, and a thick
// tail.
function tasmanianDevil(c: Palette) {
  const rig = RIGS.tasmanianDevil
  const shoulder: Pair = [.18, .2]
  const earBase: Pair = [.36, .55]
  const tailBase: Pair = [-.3, .33]
  return assemble([
    torso(box(0, .31, 0, .6, .36, .4), c.coat),
    torso(box(.16, .34, 0, .26, .4, .42), c.coat),
    torso(box(.285, .29, 0, .03, .12, .38), c.light),
    torso(box(-.24, .495, 0, .09, .02, .36), c.light),
    neck(box(.26, .38, 0, .14, .3, .34), c.coat),
    head(box(.42, .42, 0, .3, .3, .34), c.coat),
    head(box(.61, .38, 0, .16, .15, .17), c.under),
    head(box(.7, .41, 0, .03, .07, .09), c.accent),
    ...SIDES.flatMap(side => [
      torso(box(.2, .36, side * .212, .12, .07, .01), c.light),
      head(ball(.5, .5, side * .165, .03, 3), '#f2b23a'),
      ear(ball(.36, .61, side * .14, .075, 4), c.accent, earBase),
      frontLeg(post(.18, .1, side * .14, .06, .2), c.coat, shoulder, side),
      frontLeg(box(.2, 0, side * .14, .11, .05, .09), c.dark, shoulder, side),
      hindLeg(post(-.18, .1, side * .14, .06, .2), c.coat, rig.hip, side),
      hindLeg(box(-.16, 0, side * .14, .11, .05, .09), c.dark, rig.hip, side),
    ]),
    tail(bone(tailBase, [-.56, .24], .09, .09), c.coat, tailBase),
  ], rig)
}

// Scottish terrier: a long head with a grey beard and brows, pointed ears, an upright tail, short legs, and a
// bright scarf.
function scotty(c: Palette) {
  const rig = RIGS.scotty
  const shoulder: Pair = [.16, .2]
  const earBase: Pair = [.29, .62]
  const tailBase: Pair = [-.36, .47]
  return assemble([
    torso(box(-.02, .33, 0, .72, .32, .32), c.coat),
    torso(box(.16, .31, 0, .26, .36, .33), c.coat),
    torso(box(-.26, .32, 0, .24, .34, .34), c.coat),
    neck(box(.22, .44, 0, .16, .24, .24), c.coat),
    neck(box(.2, .45, 0, .09, .21, .3), c.accent),
    torso(box(.21, .32, .168, .07, .17, .02), c.accent),
    head(box(.36, .52, 0, .26, .22, .22), c.coat),
    head(box(.53, .48, 0, .2, .13, .15), c.coat),
    head(box(.52, .375, 0, .2, .12, .19), c.under),
    head(box(.64, .5, 0, .03, .07, .08), c.dark),
    ...SIDES.flatMap(side => [
      torso(box(-.02, .15, side * .13, .5, .1, .05), c.under),
      head(box(.41, .615, side * .07, .12, .04, .07), c.under),
      head(ball(.47, .565, side * .105, .028, 3), c.light),
      ear(spike(.29, .71, side * .085, .055, .19), c.coat, earBase),
      frontLeg(post(.16, .1, side * .115, .055, .2), c.coat, shoulder, side),
      frontLeg(box(.18, 0, side * .115, .11, .05, .085), c.coat, shoulder, side),
      hindLeg(post(-.24, .1, side * .115, .055, .2), c.coat, rig.hip, side),
      hindLeg(box(-.22, 0, side * .115, .11, .05, .085), c.coat, rig.hip, side),
    ]),
    tail(bone(tailBase, [-.4, .72], .07, .07), c.coat, tailBase),
  ], rig)
}

// Rabbit: a round body, long ears with dark tips, large hind feet, and a white tail. A kit has shorter ears and a
// larger head for its body.
function rabbit(c: Palette, variant: Variant) {
  const rig = RIGS.rabbit
  const young = variant === 'young'
  const size = young ? 1.15 : 1
  const length = young ? .15 : .24
  const shoulder: Pair = [.1, .14]
  const earBase = grown([.14, .47], rig.head, size)
  const tailBase: Pair = [-.2, .2]
  const skull = (geometry: THREE.BufferGeometry, tint: string) => head(grow(geometry, rig.head, size), tint)
  const lug = (geometry: THREE.BufferGeometry, tint: string) => ear(grow(geometry, rig.head, size), tint, earBase)
  return assemble([
    torso(ball(0, .21, 0, .19, 5), c.coat),
    torso(ball(-.07, .17, 0, .17, 5), c.coat),
    torso(ball(.1, .24, 0, .13, 4), c.coat),
    torso(box(.02, .055, 0, .22, .04, .2), c.under),
    skull(ball(.18, .38, 0, .125, 5), c.coat),
    skull(box(.28, .35, 0, .07, .08, .12), c.under),
    skull(box(.32, .37, 0, .02, .035, .045), c.accent),
    ...SIDES.flatMap(side => [
      skull(ball(.21, .41, side * .105, .03, 3), c.dark),
      lug(box(.14, .48 + length / 2, side * .055, .045, length, .06), c.coat),
      lug(box(.157, .48 + length / 2, side * .058, .03, length - .05, .035), c.accent),
      lug(box(.14, .485 + length, side * .055, .046, .04, .061), c.dark),
      frontLeg(post(.1, .07, side * .07, .032, .14), c.coat, shoulder, side),
      frontLeg(box(.12, 0, side * .07, .07, .035, .05), c.under, shoulder, side),
      hindLeg(ball(-.08, .12, side * .11, .075, 4), c.coat, rig.hip, side),
      hindLeg(box(-.04, 0, side * .115, .2, .04, .06), c.under, rig.hip, side),
    ]),
    tail(ball(-.23, .22, 0, .075, 4), c.light, tailBase),
  ], rig)
}

// Bird: a bright body with a dark mask, wings with a pale bar and dark tips, and a long tail. Its origin is the
// centre of the body, so it banks around itself in flight.
function bird(c: Palette) {
  const rig = RIGS.bird
  const tailBase: Pair = [-.1, 0]
  return assemble([
    torso(ball(0, 0, 0, .1, 5), c.coat),
    torso(box(-.02, 0, 0, .2, .12, .13), c.coat),
    torso(box(0, -.055, 0, .18, .03, .11), c.under),
    head(ball(.13, .07, 0, .075, 5), c.coat),
    head(box(.165, .085, 0, .05, .045, .156), c.dark),
    head(bone([.19, .06], [.29, .045], .04, .04), c.accent),
    head(bone([.1, .13], [.04, .2], .05, .03), c.coat),
    ...SIDES.flatMap(side => {
      const root = [0, .035, side * .06] as const
      return [
        wing(box(0, .035, side * .14, .17, .02, .16), c.coat, root),
        wing(box(0, .047, side * .19, .15, .005, .03), c.light, root),
        wing(box(-.01, .035, side * .275, .12, .016, .11), c.dark, root),
        hindLeg(box(0, -.1, side * .03, .015, .08, .015), c.accent, rig.hip, side),
        hindLeg(box(.015, -.14, side * .03, .06, .012, .035), c.accent, rig.hip, side),
      ]
    }),
    tail(box(-.19, .01, 0, .18, .015, .07), c.coat, tailBase),
    tail(box(-.27, .01, 0, .04, .016, .08), c.dark, tailBase),
  ], rig)
}

// Fox: a slim body on dark legs, a narrow muzzle with white cheeks, large pointed ears, and a brush with a white
// tip.
function fox(c: Palette) {
  const rig = RIGS.fox
  const shoulder: Pair = [.2, .36]
  const earBase: Pair = [.33, .7]
  const tailBase: Pair = [-.3, .44]
  return assemble([
    torso(box(0, .45, 0, .62, .2, .2), c.coat),
    torso(box(.17, .44, 0, .22, .24, .22), c.coat),
    torso(box(-.2, .45, 0, .22, .22, .21), c.coat),
    torso(box(.02, .345, 0, .5, .04, .17), c.under),
    torso(box(.285, .4, 0, .03, .14, .16), c.light),
    neck(bone(rig.neck, rig.head, .15, .14), c.coat),
    neck(bone([.27, .41], [.35, .51], .05, .1), c.light),
    head(box(.36, .6, 0, .2, .17, .19), c.coat),
    head(box(.5, .565, 0, .16, .09, .1), c.coat),
    head(box(.5, .525, 0, .16, .04, .1), c.light),
    head(box(.585, .58, 0, .03, .045, .05), c.dark),
    ...SIDES.flatMap(side => [
      head(box(.4, .56, side * .098, .1, .07, .02), c.light),
      head(ball(.43, .63, side * .085, .024, 3), c.dark),
      ear(spike(.32, .78, side * .075, .06, .2), c.coat, earBase),
      ear(spike(.305, .79, side * .075, .04, .15), c.accent, earBase),
      frontLeg(post(.2, .25, side * .075, .035, .26), c.coat, shoulder, side),
      frontLeg(post(.2, .08, side * .075, .028, .16), c.dark, shoulder, side),
      frontLeg(box(.215, 0, side * .075, .07, .04, .055), c.dark, shoulder, side),
      hindLeg(box(-.22, .32, side * .085, .1, .14, .06), c.coat, rig.hip, side),
      hindLeg(post(-.22, .22, side * .085, .035, .26), c.coat, rig.hip, side),
      hindLeg(post(-.22, .08, side * .085, .028, .16), c.dark, rig.hip, side),
      hindLeg(box(-.205, 0, side * .085, .07, .04, .055), c.dark, rig.hip, side),
    ]),
    tail(bone(tailBase, [-.62, .36], .13, .13), c.coat, tailBase),
    tail(bone([-.6, .365], [-.74, .33], .11, .11), c.light, tailBase),
  ], rig)
}

// Squirrel: a small round body, tufted ears, and a thick tail that rises from the rump and curls over the back.
function squirrel(c: Palette) {
  const rig = RIGS.squirrel
  const shoulder: Pair = [.08, .11]
  const earBase: Pair = [.12, .36]
  const tailBase: Pair = [-.15, .14]
  return assemble([
    torso(ball(0, .16, 0, .13, 5), c.coat),
    torso(ball(-.06, .14, 0, .13, 5), c.coat),
    torso(ball(.08, .18, 0, .1, 4), c.coat),
    torso(box(.02, .05, 0, .2, .03, .13), c.under),
    torso(box(.13, .14, 0, .03, .1, .1), c.under),
    head(ball(.15, .28, 0, .095, 5), c.coat),
    head(box(.225, .255, 0, .06, .06, .08), c.under),
    head(box(.26, .27, 0, .015, .025, .03), c.dark),
    ...SIDES.flatMap(side => [
      head(ball(.18, .31, side * .08, .024, 3), c.dark),
      ear(box(.12, .39, side * .055, .04, .07, .04), c.coat, earBase),
      ear(box(.12, .435, side * .055, .02, .03, .02), c.accent, earBase),
      frontLeg(post(.08, .06, side * .06, .025, .11), c.coat, shoulder, side),
      frontLeg(box(.095, 0, side * .06, .05, .025, .04), c.dark, shoulder, side),
      hindLeg(ball(-.06, .09, side * .085, .06, 4), c.coat, rig.hip, side),
      hindLeg(box(-.03, 0, side * .09, .13, .03, .045), c.dark, rig.hip, side),
    ]),
    tail(bone(tailBase, [-.25, .32], .11, .12), c.coat, tailBase),
    tail(bone([-.25, .3], [-.21, .5], .13, .13), c.coat, tailBase),
    tail(bone([-.21, .48], [-.11, .56], .1, .11), c.light, tailBase),
  ], rig)
}

// Goat: a stocky body with a hump at the shoulder, a shaggy fringe under the belly, a beard, and short horns that
// curve back. A kid has neither beard nor horns.
function goat(c: Palette, variant: Variant) {
  const rig = RIGS.goat
  const young = variant === 'young'
  const shoulder: Pair = [.22, .44]
  const earBase: Pair = [.33, .95]
  const tailBase: Pair = [-.34, .66]
  return assemble([
    torso(box(0, .58, 0, .62, .34, .32), c.coat),
    torso(box(.2, .62, 0, .24, .4, .34), c.coat),
    torso(box(-.2, .56, 0, .26, .34, .33), c.coat),
    torso(box(0, .385, 0, .5, .08, .28), c.under),
    neck(bone(rig.neck, rig.head, .2, .18), c.coat),
    head(box(.42, .9, 0, .2, .17, .17), c.coat),
    head(box(.55, .86, 0, .12, .12, .12), c.coat),
    head(box(.61, .87, 0, .025, .06, .08), c.dark),
    ...(young ? [] : [head(box(.5, .755, 0, .06, .12, .06), c.under)]),
    ...SIDES.flatMap(side => [
      torso(box(.2, .42, side * .15, .16, .1, .05), c.under),
      torso(box(-.2, .4, side * .15, .16, .1, .05), c.under),
      head(ball(.46, .93, side * .086, .026, 3), c.dark),
      ear(box(.33, .96, side * .115, .05, .05, .1), c.coat, earBase),
      ...(young ? [] : [
        head(bone([.38, .98], [.34, 1.14], .035, .035, side * .05), c.accent),
        head(bone([.345, 1.13], [.27, 1.2], .03, .03, side * .05), c.accent),
      ]),
      frontLeg(post(.22, .3, side * .11, .05, .3), c.coat, shoulder, side),
      frontLeg(post(.22, .1, side * .11, .036, .16), c.under, shoulder, side),
      frontLeg(box(.23, 0, side * .11, .08, .05, .07), c.dark, shoulder, side),
      hindLeg(box(-.22, .38, side * .12, .14, .16, .08), c.coat, rig.hip, side),
      hindLeg(post(-.22, .3, side * .12, .05, .3), c.coat, rig.hip, side),
      hindLeg(post(-.22, .1, side * .12, .036, .16), c.under, rig.hip, side),
      hindLeg(box(-.21, 0, side * .12, .08, .05, .07), c.dark, rig.hip, side),
    ]),
    tail(box(-.36, .66, 0, .07, .1, .08), c.coat, tailBase),
  ], rig)
}

// Penguin: an upright body with a white front, a bright bill and ear patches, flippers, and feet under the tail.
// The flippers are wings that hang at the sides, and a chick is grey down with no patches.
function penguin(c: Palette, variant: Variant) {
  const rig = RIGS.penguin
  const young = variant === 'young'
  const back = young ? '#868b96' : c.coat
  const front = young ? '#d4d6da' : c.under
  const tailBase: Pair = [-.12, .1]
  return assemble([
    torso(egg(0, .3, 0, .18, .25, .19, 6), back),
    torso(egg(.05, .29, 0, .145, .21, .15, 5), front),
    neck(box(.02, .52, 0, .17, .1, .18), back),
    head(ball(.04, .63, 0, .11, 5), young ? back : c.coat),
    head(box(.12, .6, 0, .07, .05, .12), young ? front : c.light),
    head(bone([.13, .62], [.25, .6], .035, .04), young ? c.dark : c.accent),
    ...SIDES.flatMap(side => {
      const root = [.02, .47, side * .13] as const
      return [
        head(ball(.1, .66, side * .085, .022, 3), c.dark),
        ...(young ? [] : [head(box(.04, .6, side * .106, .1, .08, .012), c.accent)]),
        wing(box(.02, .47, side * .2, .12, .03, .16), back, root),
        wing(box(.015, .47, side * .33, .09, .025, .12), back, root),
        wing(box(.02, .455, side * .26, .1, .006, .22), front, root),
        hindLeg(box(0, .05, side * .07, .05, .08, .05), c.accent, rig.hip, side),
        hindLeg(box(.05, 0, side * .07, .15, .035, .09), c.accent, rig.hip, side),
      ]
    }),
    tail(box(-.17, .09, 0, .1, .03, .1), back, tailBase),
  ], rig)
}

// Tortoise: a domed shell with a paler crown, a flat plate underneath, and a head and four legs that fold into
// the shell.
function tortoise(c: Palette) {
  const rig = RIGS.tortoise
  const shoulder: Pair = [.16, .1]
  const tailBase: Pair = [-.27, .1]
  return assemble([
    torso(egg(0, .22, 0, .3, .16, .25, 6), c.coat),
    torso(egg(0, .255, 0, .21, .14, .17, 5), c.light),
    torso(box(0, .085, 0, .5, .05, .36), c.under),
    neck(bone(rig.neck, rig.head, .07, .08), c.accent),
    head(box(.35, .17, 0, .12, .09, .1), c.accent),
    head(box(.405, .155, 0, .02, .03, .07), c.dark),
    ...SIDES.flatMap(side => [
      torso(box(0, .125, side * .215, .36, .04, .06), c.light),
      head(ball(.37, .195, side * .052, .016, 3), c.dark),
      frontLeg(post(.16, .05, side * .17, .05, .1), c.accent, shoulder, side),
      frontLeg(box(.175, 0, side * .17, .09, .035, .09), c.dark, shoulder, side),
      hindLeg(post(-.17, .05, side * .17, .05, .1), c.accent, rig.hip, side),
      hindLeg(box(-.155, 0, side * .17, .09, .035, .09), c.dark, rig.hip, side),
    ]),
    tail(bone(tailBase, [-.36, .06], .04, .04), c.accent, tailBase),
  ], rig)
}

// Heron: a slim body on long legs, a neck that bends along its length, a dark crown with a plume, a dagger bill,
// and broad wings with dark flight feathers.
function heron(c: Palette) {
  const rig = RIGS.heron
  const tailBase: Pair = [-.24, .58]
  return assemble([
    torso(egg(0, .6, 0, .26, .13, .12, 5), c.coat),
    torso(box(.02, .5, 0, .3, .04, .13), c.under),
    torso(box(.14, .58, 0, .06, .16, .1), c.light),
    neck(bone(rig.neck, rig.head, .06, .06), c.under),
    head(box(.22, 1.07, 0, .13, .08, .08), c.light),
    head(box(.2, 1.115, 0, .14, .02, .085), c.dark),
    head(bone([.17, 1.12], [.05, 1.09], .02, .02), c.dark),
    head(bone([.28, 1.07], [.5, 1.05], .035, .03), c.accent),
    ...SIDES.flatMap(side => {
      const root = [.02, .64, side * .09] as const
      return [
        head(ball(.25, 1.085, side * .042, .016, 3), c.dark),
        wing(box(-.02, .64, side * .22, .3, .03, .26), c.coat, root),
        wing(box(-.06, .64, side * .43, .22, .02, .18), c.dark, root),
        hindLeg(post(-.02, .25, side * .04, .014, .5), c.accent, rig.hip, side),
        hindLeg(box(.03, 0, side * .04, .12, .012, .05), c.accent, rig.hip, side),
      ]
    }),
    tail(box(-.3, .58, 0, .14, .02, .1), c.coat, tailBase),
  ], rig)
}

/**
 * Build the model of a species for a world kind. The caller owns the geometry and disposes it.
 *
 * The deer has all three variants. The rabbit, the goat, and the penguin have a young variant, and every other
 * request builds the adult.
 */
export function createAnimalGeometry(type: Creature, biome: number, variant: Variant = 'adult'): THREE.BufferGeometry {
  const palette = PALETTES[type][biome] ?? PALETTES[type][0]
  switch (type) {
    case 'deer': return deer(palette, variant)
    case 'capybara': return capybara(palette)
    case 'tasmanianDevil': return tasmanianDevil(palette)
    case 'scotty': return scotty(palette)
    case 'rabbit': return rabbit(palette, variant)
    case 'bird': return bird(palette)
    case 'fox': return fox(palette)
    case 'squirrel': return squirrel(palette)
    case 'goat': return goat(palette, variant)
    case 'penguin': return penguin(palette, variant)
    case 'tortoise': return tortoise(palette)
    case 'heron': return heron(palette)
  }
}

// Bare earth around a burrow, per world kind: forest soil, desert sand, and snow.
const EARTH = ['#7a5a3a', '#b9774a', '#e3e9ee']
/** The rig of a prop. None of its parts is a neck, so only the shape of the record matters. */
const STILL: Rig = { neck: [0, 0], head: [0, 1], hip: [0, 0], legLength: 1, halfLength: .3, halfWidth: .3, floatLine: 0, back: .3 }

/**
 * Build a prop. Its parts never move, so the pose shader leaves them where they are. A burrow is a low mound with
 * its hole facing +x. The stick lies along x with its middle at the origin, and the heart stands on its point.
 */
export function createPropGeometry(prop: Prop, biome: number): THREE.BufferGeometry {
  switch (prop) {
    case 'burrow': {
      const earth = EARTH[biome] ?? EARTH[0]
      return assemble([
        torso(egg(-.12, .02, 0, .62, .3, .58, 6), earth),
        torso(egg(.3, .04, 0, .3, .2, .3, 5), earth),
        torso(egg(.46, .1, 0, .17, .14, .19, 5), '#15100c'),
      ], STILL)
    }
    case 'stick':
      return assemble([
        torso(bone([-.42, 0], [.42, .02], .07, .07), '#7a5230'),
        torso(bone([.12, .01], [.3, .15], .045, .045), '#6a4628'),
        torso(box(-.41, 0, 0, .03, .075, .075), '#d9c08f'),
        torso(box(.415, .02, 0, .03, .075, .075), '#d9c08f'),
      ], STILL)
    case 'heart':
      return assemble([
        torso(new THREE.BoxGeometry(.2, .2, .1).rotateZ(Math.PI / 4).translate(0, .15, 0), '#e0486a'),
        torso(ball(-.072, .225, 0, .1, 4), '#e0486a'),
        torso(ball(.072, .225, 0, .1, 4), '#e0486a'),
      ], STILL)
  }
}
