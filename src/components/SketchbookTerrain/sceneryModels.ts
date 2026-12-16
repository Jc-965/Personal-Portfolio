// Models for the ground litter and the story places. A model is a list of parts, each one geometry with a colour.
// Scenery.tsx bakes every placed model of a world into one mesh, so a kind of thing costs no draw call of its own.
//
// Models are in world units with y up. A model stands on its origin and its front faces +z.
import * as THREE from 'three'
import type { LitterKind } from './population.ts'
import type { FeatureKind } from './worldFeatures.ts'

export interface ModelPart {
  geometry: THREE.BufferGeometry
  tone: THREE.ColorRepresentation
  /** The part takes the tint of its placement, as foliage and loose rock do. */
  leaf?: boolean
  /** How far the top of the part moves in a full gust, in world units. Zero or absent for a part that stands still. */
  sway?: number
  /** LAMP for the glass of a lantern, which glows at dusk, and FLOW for falling water. */
  special?: number
}
export type Model = ModelPart[]

export const LAMP = 1
export const FLOW = 2

const box = (w: number, h: number, d: number, x: number, y: number, z: number, turn = 0, lean = 0) => {
  const geometry = new THREE.BoxGeometry(w, h, d)
  if (lean) geometry.rotateZ(lean)
  if (turn) geometry.rotateY(turn)
  geometry.translate(x, y, z)
  return geometry
}
/** An upright tube that stands on (x, y, z). `open` leaves out the two end caps. */
const tube = (bottom: number, top: number, height: number, sides: number, x = 0, y = 0, z = 0, open = false) => {
  const geometry = new THREE.CylinderGeometry(top, bottom, height, sides, 1, open)
  geometry.translate(x, y + height / 2, z)
  return geometry
}
const cone = (radius: number, height: number, sides: number, x: number, y: number, z: number) => {
  const geometry = new THREE.ConeGeometry(radius, height, sides, 1, true)
  geometry.translate(x, y + height / 2, z)
  return geometry
}
/** A faceted stone. `squash` flattens it and `turn` keeps two stones from looking alike. */
const lump = (radius: number, x: number, y: number, z: number, squash = 1, turn = 0, stretch = 1) => {
  const geometry = new THREE.DodecahedronGeometry(radius, 0)
  geometry.rotateY(turn)
  geometry.rotateX(turn * .7)
  geometry.scale(stretch, squash, 1)
  geometry.translate(x, y, z)
  return geometry
}
const tris = (points: number[]) => {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  return geometry
}

function fern(): Model {
  const points: number[] = []
  for (let i = 0; i < 6; i++) {
    const a = i * 1.05 + .2, reach = .55 + .12 * (i % 3), rise = .32 + .08 * (i % 2)
    const cx = Math.cos(a), cz = Math.sin(a), wx = -cz * .14, wz = cx * .14
    const mx = cx * reach * .55, mz = cz * reach * .55
    // A frond is a kite: it widens from the crown to its middle and narrows to a drooping tip.
    points.push(0, .02, 0, mx + wx, rise, mz + wz, mx - wx, rise, mz - wz)
    points.push(mx + wx, rise, mz + wz, cx * reach, rise * .5, cz * reach, mx - wx, rise, mz - wz)
  }
  return [{ geometry: tris(points), tone: '#ffffff', leaf: true, sway: .07 }]
}

// Red caps on pale stems. `spots` lists x, z, cap radius, and stem height per mushroom.
function caps(spots: number[][], red = '#c8452f'): Model {
  return spots.flatMap(([x, z, radius, height]) => [
    { geometry: tube(radius * .26, radius * .2, height, 5, x, 0, z, true), tone: '#f2ead8' },
    { geometry: cone(radius, radius * .62, 7, x, height - radius * .08, z), tone: red },
  ])
}
const mushrooms = () => caps([[0, 0, .15, .26], [.22, .12, .1, .17], [-.15, .2, .08, .13]])

function stump(): Model {
  const top = new THREE.CircleGeometry(.26, 7)
  top.rotateX(-Math.PI / 2)
  top.translate(0, .46, 0)
  return [
    { geometry: tube(.33, .26, .46, 7, 0, 0, 0, true), tone: '#6b4a34' },
    { geometry: top, tone: '#c9a877' },
    { geometry: lump(.16, .3, .05, .1, .5, 1), tone: '#5d4530' },
  ]
}

function lilypad(): Model {
  const pad = new THREE.CircleGeometry(.34, 7, .3, 5.7)
  pad.rotateX(-Math.PI / 2)
  return [{ geometry: pad, tone: '#5f9a52' }]
}

function agave(): Model {
  const points: number[] = []
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4, reach = .5 + .14 * (i % 3), rise = .28 + .2 * ((i * 5) % 4) / 3
    const cx = Math.cos(a), cz = Math.sin(a), wx = -cz * .1, wz = cx * .1
    points.push(wx, 0, wz, cx * reach, rise, cz * reach, -wx, 0, -wz)
    points.push(wx, 0, wz, cx * reach * .4, rise * .75, cz * reach * .4, cx * reach, rise, cz * reach)
  }
  return [{ geometry: tris(points), tone: '#9fb89a' }]
}

function tumbleweed(): Model {
  const ball = new THREE.IcosahedronGeometry(.4, 0)
  ball.scale(1, .85, 1)
  ball.translate(0, .36, 0)
  return [{ geometry: ball, tone: '#b89b6a', sway: .1 }]
}

function bones(): Model {
  const parts: Model = [
    { geometry: box(.07, .07, 1.5, 0, .08, 0), tone: '#e9e0cb' },
    { geometry: lump(.2, 0, .16, .95, .8, .6, .8), tone: '#f1e9d6' },
  ]
  for (let i = 0; i < 4; i++) {
    const rib = new THREE.TorusGeometry(.36 - i * .03, .028, 4, 6, Math.PI)
    rib.translate(0, .04, -.5 + i * .3)
    parts.push({ geometry: rib, tone: '#f1e9d6' })
  }
  return parts
}

function ice(): Model {
  const block = new THREE.OctahedronGeometry(.5, 0)
  block.rotateY(.6)
  block.scale(1.25, .7, .9)
  block.translate(0, .14, 0)
  return [
    { geometry: block, tone: '#e4f3f8' },
    { geometry: lump(.24, .42, .1, .2, .7, 2), tone: '#c6e4ee' },
  ]
}

function cotton(): Model {
  const stems: number[] = []
  const parts: Model = []
  for (const [x, z, height] of [[0, 0, .46], [.1, .06, .36], [-.08, .09, .4]]) {
    stems.push(x - .012, 0, z, x + .012, 0, z, x + .03, height, z)
    const tuft = new THREE.OctahedronGeometry(.055, 0)
    tuft.translate(x + .03, height + .03, z)
    parts.push({ geometry: tuft, tone: '#fbfbf6', sway: .12 })
  }
  return [{ geometry: tris(stems), tone: '#8fa88a', sway: .12 }, ...parts]
}

function driftwood(): Model {
  const trunk = new THREE.CylinderGeometry(.09, .13, 1.7, 6)
  trunk.rotateZ(Math.PI / 2)
  trunk.translate(0, .1, 0)
  const branch = new THREE.CylinderGeometry(.03, .06, .7, 5)
  branch.rotateZ(.9)
  branch.translate(.2, .34, .05)
  return [{ geometry: trunk, tone: '#b9b2a4' }, { geometry: branch, tone: '#a8a092' }]
}

const boulder = (): Model => [{ geometry: lump(.55, 0, .28, 0, .8, .4), tone: '#ffffff', leaf: true }]

/** The model of each kind of litter. */
export const LITTER_MODELS: Record<LitterKind, () => Model> = {
  fern, mushrooms, stump, lilypad, agave, tumbleweed, bones, ice, erratic: boulder, cotton, driftwood,
}

// Stone, a second stone, a roof or cloth colour, and timber, per kind of world: grey fieldstone at the lake,
// adobe in the desert, and dark slate at the glacier.
const BUILT = [
  { stone: '#9a9da3', other: '#b3b5ba', cloth: '#b0563c', timber: '#7a5c3e' },
  { stone: '#d3a074', other: '#c48d62', cloth: '#3f8f9a', timber: '#8a6a47' },
  { stone: '#7f8794', other: '#959daa', cloth: '#c9573d', timber: '#6b5038' },
]
const built = (kind: number) => BUILT[kind] ?? BUILT[0]

/** The walls of a small chapel, 4.4 units wide and 4.6 long, with its tall end wall at the back. */
function ruin(kind: number): Model {
  const { stone, other } = built(kind)
  const walls: [number, number, number, number, number, number][] = [
    // The end wall: two piers and the gable they carry, with a tall opening between them.
    [1.5, 3, .5, -1.45, 1.5, -2.3], [1.5, 3, .5, 1.45, 1.5, -2.3],
    // The long walls step down toward the front, where they have fallen.
    [.5, 2.6, 1.5, -2.2, 1.3, -1.4], [.5, 1.8, 1.4, -2.2, .9, 0], [.5, .9, 1.3, -2.2, .45, 1.3],
    [.5, 2.2, 1.5, 2.2, 1.1, -1.4], [.5, 1.1, 1.3, 2.2, .55, -.1],
    [1.2, .7, .5, -1.6, .35, 2.2], [.9, .4, .5, 1.5, .2, 2.2],
  ]
  const parts: Model = walls.map(([w, h, d, x, y, z], i) => ({ geometry: box(w, h, d, x, y, z), tone: i % 2 ? other : stone }))
  parts.push({ geometry: tris([-2.2, 3, -2.05, 2.2, 3, -2.05, 0, 4.5, -2.05, -2.2, 3, -2.55, 0, 4.5, -2.55, 2.2, 3, -2.55]), tone: other })
  for (const [x, z, size, turn] of [[.6, .9, .34, .4], [1.4, 1.2, .26, 1.3], [-.7, 2.9, .3, 2.1], [2.9, .8, .28, .9], [.2, -.4, .22, 1.8]]) {
    parts.push({ geometry: box(size * 1.5, size, size, x, size * .4, z, turn, .2), tone: stone })
  }
  return parts
}

/**
 * A stone bridge that runs `length` units along z, centred on its origin, with the water level at y = 0. The
 * generator raises a causeway under it, so the body is solid and the arches are dark shapes on its two faces.
 */
function bridge(kind: number, length: number): Model {
  const { stone, other } = built(kind)
  const parts: Model = [
    { geometry: box(3, 1.55, length, 0, .43, 0), tone: stone },
    { geometry: box(.28, .5, length, -1.5, 1.42, 0), tone: other },
    { geometry: box(.28, .5, length, 1.5, 1.42, 0), tone: other },
  ]
  for (const x of [-1.5, 1.5]) for (const z of [-length / 2, length / 2]) parts.push({ geometry: box(.44, .8, .44, x, 1.55, z), tone: stone })
  const arches = length > 7 ? 2 : 1
  const radius = Math.min(1.05, length / arches * .3)
  for (let k = 0; k < arches; k++) {
    for (const side of [-1, 1]) {
      const arch = new THREE.CircleGeometry(radius, 8, 0, Math.PI)
      arch.rotateY(side * Math.PI / 2)
      arch.translate(side * 1.515, -.12, (k + .5) / arches * length * .8 - length * .4)
      parts.push({ geometry: arch, tone: '#252836' })
    }
  }
  return parts
}

/** The hull of a wooden ship, 7 units long, lying over on one side with its ribs open to the sky. */
function wreck(): Model {
  const parts: Model = [{ geometry: box(.3, .3, 7, 0, .15, 0), tone: '#6d5c4c' }]
  for (let i = 0; i < 7; i++) {
    const z = -2.7 + i * .9
    const wide = 1 - Math.abs(i - 3) * .12
    for (const side of [-1, 1]) {
      const rib = box(.13, 1.7 * wide, .13, side * .75 * wide, .8 * wide, z, 0, -side * .62)
      parts.push({ geometry: rib, tone: i % 2 ? '#7b6a58' : '#8d7a66' })
    }
  }
  // Three strakes of planking are left on the low side.
  for (let k = 0; k < 3; k++) parts.push({ geometry: box(.07, .3, 5.2 - k * .7, -.45 - k * .28, .35 + k * .34, -.1, 0, .62), tone: '#8d7a66' })
  parts.push({ geometry: box(.24, 2.3, .24, 0, 1.1, 3.4, 0, 0), tone: '#6d5c4c' })
  const mast = tube(.13, .09, 3.6, 6, 0, 0, 0, true)
  mast.rotateZ(.42)
  mast.translate(.1, .2, .3)
  parts.push({ geometry: mast, tone: '#7b6a58' })
  parts.push({ geometry: tris([-1.1, 2.9, .3, -.35, 1.6, .3, -1.5, 1.5, .5]), tone: '#e6dcc3', sway: .28 })
  const hull = new THREE.Matrix4().makeRotationZ(-.3)
  for (const part of parts) part.geometry.applyMatrix4(hull)
  return parts
}

/** A fenced plot 5 units by 3.6, with three beds and a scarecrow. */
function garden(kind: number): Model {
  const { cloth, timber } = built(kind)
  const parts: Model = []
  for (const x of [-2.5, 0, 2.5]) for (const z of [-1.8, 1.8]) parts.push({ geometry: box(.12, .9, .12, x, .45, z), tone: timber })
  for (const z of [-1.8, 1.8]) for (const y of [.42, .74]) parts.push({ geometry: box(5, .06, .06, 0, y, z), tone: '#b08d63' })
  for (const y of [.42, .74]) parts.push({ geometry: box(.06, .06, 3.6, -2.5, y, 0), tone: '#b08d63' })
  parts.push({ geometry: box(.06, .06, 2.2, 2.5, .74, -.7), tone: '#b08d63' })
  for (const [row, x] of [-1.5, 0, 1.5].entries()) {
    parts.push({ geometry: box(.85, .16, 2.9, x, .08, 0), tone: '#5d4530' })
    for (let k = 0; k < 4; k++) {
      const plant = new THREE.OctahedronGeometry(.2 + .04 * ((k + row) % 2), 0)
      plant.scale(1, row === 1 ? 1.5 : .8, 1)
      plant.translate(x, .3, -1.05 + k * .7)
      parts.push({ geometry: plant, tone: row === 1 ? '#6f9a58' : '#8fb86a', sway: .04 })
    }
  }
  // The scarecrow stands outside the back corner and its coat flaps.
  parts.push({ geometry: box(.09, 2, .09, 3.2, 1, -1.3), tone: timber }, { geometry: box(1.3, .08, .08, 3.2, 1.45, -1.3), tone: timber })
  parts.push({ geometry: lump(.2, 3.2, 1.86, -1.3, 1, .3), tone: '#e2c98f' }, { geometry: cone(.34, .3, 7, 3.2, 1.98, -1.3), tone: '#d9b25a' })
  parts.push({ geometry: tris([2.6, 1.45, -1.28, 3.8, 1.45, -1.28, 3.5, .7, -1.2, 2.6, 1.45, -1.28, 3.5, .7, -1.2, 2.9, .75, -1.2]), tone: cloth, sway: .14 })
  return parts
}

/** Three box hives on stands and a straw skep on a stump. */
function hives(): Model {
  const parts: Model = []
  const paint = ['#f4efe0', '#e2b34f', '#8fb4c9']
  for (const [k, [x, z, turn, storeys]] of [[-1.15, 0, .2, 3], [0, .15, -.1, 2], [1.2, -.05, .3, 3]].entries()) {
    parts.push({ geometry: box(.5, .22, .5, x, .11, z, turn), tone: '#6b5038' })
    for (let s = 0; s < storeys; s++) parts.push({ geometry: box(.48, .3, .48, x, .37 + s * .31, z, turn), tone: paint[(k + s) % 3] })
    parts.push({ geometry: box(.6, .08, .6, x, .28 + storeys * .31, z, turn), tone: '#77797f' })
  }
  parts.push({ geometry: tube(.24, .2, .4, 7, 2.2, 0, .6, true), tone: '#6b4a34' })
  const skep = new THREE.SphereGeometry(.3, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2)
  skep.scale(1, 1.35, 1)
  skep.translate(2.2, .4, .6)
  parts.push({ geometry: skep, tone: '#d9b25a' })
  return parts
}

/** Nine large mushrooms in a ring 4.4 units across. */
function ring(): Model {
  return caps(Array.from({ length: 9 }, (_, i) => {
    const a = i * Math.PI * 2 / 9 + .2
    return [Math.cos(a) * 2.2, Math.sin(a) * 2.2, .24 + .1 * ((i * 5) % 3) / 2, .3 + .16 * ((i * 7) % 4) / 3]
  }))
}

/** A post 2.3 units tall with a lamp hanging from its arm. */
function lantern(kind: number): Model {
  const { timber } = built(kind)
  return [
    { geometry: tube(.075, .055, 2.3, 6, 0, 0, 0, true), tone: timber },
    { geometry: box(.6, .06, .06, .26, 2.22, 0), tone: timber },
    { geometry: box(.03, .2, .03, .5, 2.1, 0), tone: '#3b3a3d' },
    { geometry: cone(.2, .14, 4, .5, 1.98, 0), tone: '#3b3a3d' },
    { geometry: box(.2, .26, .2, .5, 1.85, 0), tone: '#ffd98a', special: LAMP },
    { geometry: box(.24, .04, .24, .5, 1.71, 0), tone: '#3b3a3d' },
  ]
}

/** A round stone tower 7 units tall with a door on its front, battlements, and a pennant. */
function tower(kind: number): Model {
  const { stone, other, cloth, timber } = built(kind)
  const parts: Model = [
    { geometry: tube(1.5, 1.2, 6, 8, 0, -.4, 0, true), tone: stone },
    { geometry: tube(1.38, 1.38, .3, 8, 0, 5.6, 0), tone: other },
    { geometry: box(.74, 1.5, .1, 0, .75, 1.44), tone: '#2b2a30' },
    { geometry: box(.18, .6, .1, 0, 3.3, 1.3), tone: '#2b2a30' },
    { geometry: box(.1, .6, .18, 1.3, 4.2, 0), tone: '#2b2a30' },
    { geometry: tube(.04, .03, 1.9, 5, 0, 6.3, 0, true), tone: timber },
    { geometry: tris([0, 8.2, 0, 0, 7.75, 0, .9, 7.95, 0]), tone: cloth, sway: .4 },
  ]
  for (let i = 0; i < 8; i += 2) {
    const a = i * Math.PI / 4 + Math.PI / 8
    parts.push({ geometry: box(.5, .55, .3, Math.sin(a) * 1.22, 6.17, Math.cos(a) * 1.22, a), tone: stone })
  }
  return parts
}

/** A cave mouth 3 units wide: a dark opening framed by an arch of boulders. It is set into a slope behind it. */
function cave(): Model {
  const opening = new THREE.CircleGeometry(1.45, 9, 0, Math.PI)
  opening.scale(1, 1.3, 1)
  opening.rotateX(-.3)
  opening.translate(0, -.15, -.25)
  const parts: Model = [{ geometry: opening, tone: '#161924' }]
  for (let i = 0; i < 7; i++) {
    const a = i * Math.PI / 6
    const size = .5 + .16 * ((i * 5) % 3)
    parts.push({
      geometry: lump(size, Math.cos(a) * 1.75, Math.sin(a) * 1.95 * 1.02 - .1 - Math.sin(a) * .2, -.1 - Math.sin(a) * .55, .85, i * 1.7),
      tone: '#ffffff', leaf: true,
    })
  }
  return parts
}

/** A natural arch of red rock, 7 units across and 5.4 high. */
function arch(): Model {
  const rock = '#bf6a44', pale = '#e0a877'
  return [
    { geometry: tube(1.15, .8, 4.3, 6, -2.6, -.3, 0, true), tone: rock },
    { geometry: tube(1, .75, 4.3, 6, 2.6, -.3, .2, true), tone: rock },
    { geometry: box(2.9, 1.2, 1.7, -1.5, 4.35, .05, 0, .2), tone: pale },
    { geometry: box(2.9, 1.2, 1.6, 1.5, 4.35, .1, 0, -.2), tone: rock },
    { geometry: box(1.6, 1, 1.5, 0, 4.75, .08), tone: pale },
    { geometry: tube(1.3, 1.25, .34, 6, -2.6, 1.6, 0, true), tone: pale },
    { geometry: tube(1.12, 1.08, .34, 6, 2.6, 2.3, .2, true), tone: pale },
  ]
}

/** Five rock spires with cap stones, within 2.4 units of the origin. The tallest is 5 units high. */
function hoodoos(): Model {
  const rock = '#bf6a44', pale = '#e0a877'
  const parts: Model = []
  for (const [k, [x, z, height, width]] of [[0, 0, 4.4, .62], [1.5, .6, 3, .5], [-1.3, .9, 2.5, .46], [.5, -1.6, 3.5, .52], [-1.5, -1, 1.9, .42]].entries()) {
    parts.push({ geometry: tube(width, width * .5, height, 6, x, -.3, z, true), tone: k % 2 ? pale : rock })
    parts.push({ geometry: tube(width * .42, width * .52, .3, 6, x, height - .3, z, true), tone: pale })
    parts.push({ geometry: lump(width * .95, x, height + .22, z, .6, k * 1.3), tone: rock })
  }
  return parts
}

/** Three icebergs within 5 units of the origin, with the water level at y = 0. */
function bergs(): Model {
  const parts: Model = []
  for (const [k, [x, z, size]] of [[0, 0, 1.7], [3.4, 1.6, 1], [-2.2, 3, .75]].entries()) {
    const body = new THREE.IcosahedronGeometry(size, 0)
    body.rotateY(k * 1.1 + .4)
    body.scale(1.35, .62, 1)
    body.translate(x, size * .1, z)
    parts.push({ geometry: body, tone: '#dcf0f6' })
    const peak = new THREE.ConeGeometry(size * .62, size * 1.5, 4, 1, true)
    peak.rotateY(k * .9)
    peak.translate(x + size * .22, size * 1.05, z - size * .1)
    parts.push({ geometry: peak, tone: '#f3fafc' })
  }
  return parts
}

/** The model of a story place. `kind` is the kind of world, and `span` is the length of a bridge. */
export function featureModel(feature: FeatureKind, kind: number, span = 6): Model {
  switch (feature) {
    case 'ruin': return ruin(kind)
    case 'bridge': return bridge(kind, span)
    case 'wreck': return wreck()
    case 'garden': return garden(kind)
    case 'hives': return hives()
    case 'ring': return ring()
    case 'lantern': return lantern(kind)
    case 'tower': return tower(kind)
    case 'cave': return cave()
    case 'arch': return arch()
    case 'hoodoos': return hoodoos()
    case 'bergs': return bergs()
    // Falling water follows the cliff it runs down, so Scenery.tsx builds it from the ground.
    default: return []
  }
}

/** White water at the foot of a fall: three low mounds of foam with the water level at y = 0. */
export function foam(): Model {
  return [[0, 0, .5], [.5, .3, .34], [-.45, .25, .3]].map(([x, z, size]) => {
    const mound = new THREE.OctahedronGeometry(size, 0)
    mound.scale(1.3, .35, 1)
    mound.translate(x, .02, z)
    return { geometry: mound, tone: '#f4fbfd', special: FLOW }
  })
}
