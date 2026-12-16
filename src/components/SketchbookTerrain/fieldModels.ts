// Models of the things a visitor uses: the canoe and its paddle, a paper boat, a skipping stone, and the cairn's
// pennant. Each is one geometry with the `tone`, `leaf`, and `sway` attributes that plantMaterial in vegetation.ts
// reads, so they are lit like every other prop.
import * as THREE from 'three'

interface Part {
  geometry: THREE.BufferGeometry
  tone: THREE.ColorRepresentation
  /** How far each vertex moves in the wind, 0 to 1, in vertex order. A part without it stays still. */
  sway?: number[]
}

function assemble(parts: Part[]) {
  const flat = parts.map(part => {
    const geometry = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry
    if (geometry !== part.geometry) part.geometry.dispose()
    return { ...part, geometry }
  })
  const count = flat.reduce((sum, part) => sum + part.geometry.attributes.position.count, 0)
  const position = new Float32Array(count * 3)
  const tone = new Float32Array(count * 3)
  const sway = new Float32Array(count)
  let offset = 0
  for (const part of flat) {
    const source = part.geometry.attributes.position
    const colour = new THREE.Color(part.tone)
    for (let i = 0; i < source.count; i++) {
      position.set([source.getX(i), source.getY(i), source.getZ(i)], (offset + i) * 3)
      colour.toArray(tone, (offset + i) * 3)
      sway[offset + i] = part.sway?.[i] ?? 0
    }
    offset += source.count
    part.geometry.dispose()
  }
  const model = new THREE.BufferGeometry()
  model.setAttribute('position', new THREE.BufferAttribute(position, 3))
  model.setAttribute('tone', new THREE.BufferAttribute(tone, 3))
  model.setAttribute('leaf', new THREE.BufferAttribute(new Float32Array(count), 1))
  model.setAttribute('sway', new THREE.BufferAttribute(sway, 1))
  return model
}

type Point = readonly [number, number, number]

/**
 * Triangles from a list of corner triples. plantMaterial takes a face's lit side from its winding, so every
 * triangle is turned to face away from `inside`, or toward it when `inward` is set.
 */
function shell(faces: Point[][], inside: (z: number) => Point, inward = false) {
  const points: number[] = []
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), out = new THREE.Vector3()
  for (const [p, q, r] of faces) {
    a.set(...p)
    b.set(...q)
    c.set(...r)
    const normal = b.clone().sub(a).cross(c.clone().sub(a))
    const centre = a.clone().add(b).add(c).divideScalar(3)
    out.set(...inside(centre.z)).sub(centre).negate()
    const flip = (normal.dot(out) < 0) !== inward
    points.push(...p, ...(flip ? r : q), ...(flip ? q : r))
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  return geometry
}

const slab = (w: number, h: number, d: number, x: number, y: number, z: number) => {
  const geometry = new THREE.BoxGeometry(w, h, d)
  geometry.translate(x, y, z)
  return geometry
}

/** Height of the canoe's gunwale above its keel amidships. */
export const CANOE_FREEBOARD = .42

/** An open canoe 4.1 units long with its bow toward +z. The origin is on the keel amidships. */
export function canoe() {
  // One side of the hull as rows from the gunwale down to the keel, at the stern quarter, amidships, and the bow
  // quarter. `inset` narrows the row for the inner skin.
  const side = (s: number, inset: number) => {
    const row = (z: number, wide: number, chine: number, lift: number): Point[] => [
      [s * wide * inset, lift, z], [s * chine * inset, .1 + (1 - inset) * .3, z], [0, (1 - inset) * .4, z],
    ]
    const [g0, c0, k0] = row(-1.25, .34, .2, .45)
    const [g1, c1, k1] = row(0, .45, .27, CANOE_FREEBOARD)
    const [g2, c2, k2] = row(1.25, .34, .2, .45)
    const reach = 2.05 - (1 - inset) * 1.2
    const bowTop: Point = [0, .66, reach], bowFoot: Point = [0, .1 + (1 - inset) * .3, reach - .2]
    const sternTop: Point = [0, .66, -reach], sternFoot: Point = [0, .1 + (1 - inset) * .3, -reach + .2]
    return {
      upper: [[g0, g1, c1], [g0, c1, c0], [g1, g2, c2], [g1, c2, c1], [g2, bowTop, bowFoot], [g2, bowFoot, c2],
        [g0, sternFoot, sternTop], [g0, c0, sternFoot]],
      lower: [[c0, c1, k1], [c0, k1, k0], [c1, c2, k2], [c1, k2, k1], [c2, bowFoot, k2], [c0, k0, sternFoot]],
    }
  }
  const core = (z: number): Point => [0, .25, z]
  const outer = [side(-1, 1), side(1, 1)], inner = [side(-1, .88), side(1, .88)]
  return assemble([
    { geometry: shell(outer.flatMap(half => half.upper), core), tone: '#c9573d' },
    { geometry: shell(outer.flatMap(half => half.lower), core), tone: '#a8432f' },
    { geometry: shell(inner.flatMap(half => half.upper), core, true), tone: '#e2c98f' },
    { geometry: shell(inner.flatMap(half => half.lower), core, true), tone: '#cdb27a' },
    { geometry: slab(.7, .04, .2, 0, .37, -.95), tone: '#f1e2b8' },
    { geometry: slab(.74, .04, .2, 0, .36, .7), tone: '#f1e2b8' },
  ])
}

/** A paddle 1.9 units long. The origin is where the lower hand holds the shaft, and the blade points down. */
export function paddle() {
  const shaft = new THREE.CylinderGeometry(.022, .022, 1.45, 5)
  shaft.translate(0, .1, 0)
  return assemble([
    { geometry: shaft, tone: '#8a6a47' },
    { geometry: slab(.17, .46, .024, 0, -.84, 0), tone: '#e2c98f' },
    { geometry: slab(.12, .04, .04, 0, .84, 0), tone: '#7a5c3e' },
  ])
}

/**
 * A folded paper boat two thirds of a unit long with its bow toward +z. The origin is on the waterline. The hull
 * is one skin of paper that is mostly seen from above, so its faces are lit from the inside of the boat.
 */
export function paperBoat() {
  const bow: Point = [0, .17, .34], stern: Point = [0, .17, -.34], left: Point = [-.13, .08, 0], right: Point = [.13, .08, 0]
  const keelFore: Point = [0, -.02, .2], keelAft: Point = [0, -.02, -.2], peak: Point = [0, .3, 0]
  const core = (z: number): Point => [0, .12, z]
  return assemble([
    { geometry: shell([[bow, left, keelFore], [left, keelAft, keelFore], [left, stern, keelAft]], core, true), tone: '#fbf4dc' },
    { geometry: shell([[bow, keelFore, right], [right, keelFore, keelAft], [right, keelAft, stern]], core, true), tone: '#eadfbe' },
    { geometry: shell([[peak, [-.07, .04, .14], [-.07, .04, -.14]]], core), tone: '#fffaec' },
    { geometry: shell([[peak, [.07, .04, -.14], [.07, .04, .14]]], core), tone: '#e2d6b4' },
  ])
}

/** A flat stone for skipping, about 0.2 units across. */
export function skippingStone() {
  const geometry = new THREE.DodecahedronGeometry(.11, 0)
  geometry.scale(1, .42, 1)
  return assemble([{ geometry, tone: '#8d9097' }])
}

/** Height of the pennant's edge along the stick. */
export const PENNANT_HEIGHT = .38

/** The cairn's pennant. Its edge on the stick runs up from the origin, and its tip flaps in the wind. */
export function pennant() {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, PENNANT_HEIGHT, 0, 0, 0, 0, .78, .18, 0], 3))
  return assemble([{ geometry, tone: '#d8523c', sway: [0, 0, 1] }])
}
