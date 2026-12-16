import * as THREE from 'three'
import { PART, RIGS, type Rig } from './animalRig.ts'

// Low-poly animals built from boxes, spheres, and cylinders. The x axis points from tail to head, y is up, and the
// feet rest near y = 0. Every part carries a colour and the joint it turns around, which the pose shader reads from
// the `rig` attribute. animalRig.ts describes that attribute.

export type AnimalType = 'capybara' | 'tasmanianDevil' | 'scotty' | 'deer' | 'bird' | 'rabbit'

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
  merged.computeVertexNormals()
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

// One palette per biome: forest lake, desert mesas, glacier. The ground is mid green, tan and rust, or snow, so
// every coat is much darker or much lighter than the ground under it and carries accents of the opposite value.
const PALETTES: Record<AnimalType, readonly [Palette, Palette, Palette]> = {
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
}

// Deer: long legs, a neck that reaches the ground, a pale rump, and a tail that is white underneath. The herd's
// leader carries antlers.
function deer(c: Palette, antlers: boolean) {
  const rig = RIGS.deer
  const shoulder: Pair = [.25, .57]
  const earBase: Pair = [.44, 1.31]
  const tailBase: Pair = [-.37, .88]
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
    ]),
    neck(bone(rig.neck, rig.head, .17, .14), c.coat),
    neck(bone([.37, .85], [.52, 1.13], .05, .1), c.under),
    head(box(.52, 1.235, 0, .22, .17, .17), c.coat),
    head(box(.665, 1.2, 0, .14, .11, .115), c.under),
    head(box(.74, 1.21, 0, .03, .07, .09), c.dark),
    ...SIDES.flatMap(side => [
      head(ball(.55, 1.265, side * .086, .028, 3), c.dark),
      ear(box(.43, 1.375, side * .125, .05, .14, .08), c.coat, earBase),
      ear(box(.447, 1.375, side * .13, .03, .1, .05), c.under, earBase),
      frontLeg(post(.25, .42, side * .105, .042, .32), c.coat, shoulder, side),
      frontLeg(post(.25, .15, side * .105, .03, .26), c.dark, shoulder, side),
      frontLeg(box(.26, 0, side * .105, .075, .05, .065), c.dark, shoulder, side),
      hindLeg(box(-.25, .5, side * .115, .13, .2, .08), c.coat, rig.hip, side),
      hindLeg(post(-.25, .42, side * .115, .042, .32), c.coat, rig.hip, side),
      hindLeg(post(-.25, .15, side * .115, .03, .26), c.dark, rig.hip, side),
      hindLeg(box(-.24, 0, side * .115, .075, .05, .065), c.dark, rig.hip, side),
    ]),
    ...(antlers ? SIDES.flatMap(side => [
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

// Rabbit: a round body, long ears with dark tips, large hind feet, and a white tail.
function rabbit(c: Palette) {
  const rig = RIGS.rabbit
  const shoulder: Pair = [.1, .14]
  const earBase: Pair = [.14, .47]
  const tailBase: Pair = [-.2, .2]
  return assemble([
    torso(ball(0, .21, 0, .19, 5), c.coat),
    torso(ball(-.07, .17, 0, .17, 5), c.coat),
    torso(ball(.1, .24, 0, .13, 4), c.coat),
    torso(box(.02, .055, 0, .22, .04, .2), c.under),
    head(ball(.18, .38, 0, .125, 5), c.coat),
    head(box(.28, .35, 0, .07, .08, .12), c.under),
    head(box(.32, .37, 0, .02, .035, .045), c.accent),
    ...SIDES.flatMap(side => [
      head(ball(.21, .41, side * .105, .03, 3), c.dark),
      ear(box(.14, .6, side * .055, .045, .24, .06), c.coat, earBase),
      ear(box(.157, .6, side * .058, .03, .19, .035), c.accent, earBase),
      ear(box(.14, .725, side * .055, .046, .04, .061), c.dark, earBase),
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

/**
 * Build the model of a species for a biome. `leader` gives the deer its antlers and has no effect on the others.
 * The caller owns the geometry and disposes it.
 */
export function createAnimalGeometry(type: AnimalType, biome: number, leader = false): THREE.BufferGeometry {
  const palette = PALETTES[type][biome] ?? PALETTES[type][0]
  switch (type) {
    case 'deer': return deer(palette, leader)
    case 'capybara': return capybara(palette)
    case 'tasmanianDevil': return tasmanianDevil(palette)
    case 'scotty': return scotty(palette)
    case 'rabbit': return rabbit(palette)
    case 'bird': return bird(palette)
  }
}
