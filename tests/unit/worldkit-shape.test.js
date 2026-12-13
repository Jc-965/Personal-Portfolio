import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { extrude, lathe, lying, rounded, trace } from '../../src/components/roles/worldkit/shape.ts'

/** Positions are stored as 32-bit floats, so they match to about a millionth. */
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} is not ${expected}`)
const bounds = (geometry) => {
  geometry.computeBoundingBox()
  return geometry.boundingBox
}

test('rounded traces a centred rectangle whose corners are arcs of radius r', () => {
  const points = rounded(2, 1, 0.25).getPoints(8)
  near(Math.min(...points.map((p) => p.x)), -1)
  near(Math.max(...points.map((p) => p.x)), 1)
  near(Math.min(...points.map((p) => p.y)), -0.5)
  near(Math.max(...points.map((p) => p.y)), 0.5)
  // Past the straight edges, every point lies on its corner's circle.
  for (const p of points) {
    const dx = Math.abs(p.x) - 0.75
    const dy = Math.abs(p.y) - 0.25
    if (dx > 1e-9 && dy > 1e-9) near(Math.hypot(dx, dy), 0.25)
  }
})

test('trace centres the rectangle on (cx, cy)', () => {
  const points = trace(new THREE.Path(), 0.5, 0.4, 0.1, 1, -2).getPoints(4)
  near(Math.min(...points.map((p) => p.x)), 0.75)
  near(Math.max(...points.map((p) => p.x)), 1.25)
  near(Math.min(...points.map((p) => p.y)), -2.2)
  near(Math.max(...points.map((p) => p.y)), -1.8)
})

test('extrude spans z = 0 to its height and gives both flat faces their exact normal', () => {
  const geometry = extrude(rounded(1, 0.6, 0.1), 0.2, 0.02, 8)
  const box = bounds(geometry)
  near(box.min.z, 0)
  near(box.max.z, 0.2)
  near(box.min.x, -0.5)
  near(box.max.y, 0.3)
  const position = geometry.getAttribute('position')
  const normal = geometry.getAttribute('normal')
  let faces = 0
  for (let i = 0; i < position.count; i += 3) {
    const z = [0, 1, 2].map((k) => position.getZ(i + k))
    const side = z.every((v) => Math.abs(v - 0.2) < 1e-6) ? 1 : z.every((v) => Math.abs(v) < 1e-6) ? -1 : 0
    if (!side) continue
    faces++
    for (let k = 0; k < 3; k++) assert.deepEqual([normal.getX(i + k), normal.getY(i + k), normal.getZ(i + k)], [0, 0, side])
  }
  assert.ok(faces > 0)
})

test('lying lays the extrusion on y = 0, with the shape\'s y toward the back', () => {
  const box = bounds(lying(trace(new THREE.Shape(), 1, 0.6, 0.1, 0, 1), 0.2, 0.02, 8))
  near(box.min.y, 0)
  near(box.max.y, 0.2)
  near(box.min.z, -1.3)
  near(box.max.z, -0.7)
})

test('lathe turns a profile of [radius, y] points around y', () => {
  const geometry = lathe([[0, 0], [0.5, 0], [0.5, 1]], 16)
  const box = bounds(geometry)
  near(box.max.x, 0.5)
  near(box.min.z, -0.5)
  near(box.min.y, 0)
  near(box.max.y, 1)
  assert.equal(geometry.getAttribute('position').count, 17 * 3)
})
