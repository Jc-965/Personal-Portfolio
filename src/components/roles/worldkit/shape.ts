/**
 * Solid shapes the role worlds share: rounded rectangles, outlines extruded with rounded edges, and profiles turned
 * on a lathe. Sizes are in world units.
 */
import * as THREE from 'three'
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/** Traces a rectangle with rounded corners of radius `r`, centred on (cx, cy), onto `path`. */
export function trace<T extends THREE.Path>(path: T, w: number, h: number, r: number, cx = 0, cy = 0): T {
  const x = cx - w / 2
  const y = cy - h / 2
  path.moveTo(x + r, y)
  path.lineTo(x + w - r, y)
  path.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false)
  path.lineTo(x + w, y + h - r)
  path.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false)
  path.lineTo(x + r, y + h)
  path.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false)
  path.lineTo(x, y + r)
  path.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false)
  return path
}

/** A rectangle with rounded corners as a shape, centred on the origin. Holes can be pushed onto it. */
export const rounded = (w: number, h: number, r: number) => trace(new THREE.Shape(), w, h, r)

/**
 * A shape extruded from z = 0 to z = `height`, its edges rounded by `bevel` in `steps` segments and its curves cut
 * into `curve` segments. Its sides and edges shade smooth and its two faces shade flat, so a moulded or enamelled
 * face takes the lamp evenly.
 */
export function extrude(shape: THREE.Shape, height: number, bevel: number, curve = 12, steps = 2): THREE.BufferGeometry {
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: height - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: steps, curveSegments: curve })
  // The crease pass matches vertices on a grid of a hundredth of a unit, which is coarser than these edges, so
  // the positions are enlarged for the pass. They are scaled in place, which leaves the normals alone, and the
  // way back also lifts the shape by its bevel.
  const position = geometry.getAttribute('position') as THREE.BufferAttribute
  const points = position.array as Float32Array
  for (let i = 0; i < points.length; i++) points[i] *= 20
  toCreasedNormals(geometry, 0.7)
  for (let i = 0; i < points.length; i += 3) {
    points[i] *= 0.05
    points[i + 1] *= 0.05
    points[i + 2] = points[i + 2] * 0.05 + bevel
  }
  // A triangle that faces along z belongs to one of the two flat faces, so it takes the face's exact normal.
  const normal = geometry.getAttribute('normal')
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  for (let i = 0; i < position.count; i += 3) {
    a.fromBufferAttribute(position, i)
    b.fromBufferAttribute(position, i + 1).sub(a)
    c.fromBufferAttribute(position, i + 2).sub(a)
    b.cross(c).normalize()
    if (Math.abs(b.z) > 0.999) for (let k = 0; k < 3; k++) normal.setXYZ(i + k, 0, 0, Math.sign(b.z))
  }
  return geometry
}

/** An extruded shape lying on y = 0, with the shape's y toward the back. */
export const lying = (shape: THREE.Shape, height: number, bevel: number, curve?: number, steps?: number) => extrude(shape, height, bevel, curve, steps).rotateX(-Math.PI / 2)

/** A profile turned around y. Points are [radius, y], running up the outside of the form. */
export const lathe = (profile: readonly (readonly [number, number])[], segments = 48) => new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments)
