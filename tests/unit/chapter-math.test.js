import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { aimCamera, ease, mulberry32, ramp, smoother } from '../../src/components/chapter/scenes/math.ts'

test('the scenes ramp is linear between its ends and clamped outside them', () => {
  assert.equal(ramp(0.375, 0.25, 0.75), 0.25)
  assert.equal(ramp(0.1, 0.25, 0.75), 0)
  assert.equal(ramp(0.9, 0.25, 0.75), 1)
  assert.equal(smoother(0.5), 0.5)
  assert.equal(smoother(-1), 0)
  assert.equal(smoother(2), 1)
})

test('ease lands exactly on its goal once within 1e-4', () => {
  let value = 0
  for (let i = 0; i < 600 && value !== 1; i++) value = ease(value, 1, 1 / 60, 0.2)
  assert.equal(value, 1)
})

test('mulberry32 repeats its sequence for a seed', () => {
  const a = mulberry32(2026)
  const b = mulberry32(2026)
  for (let i = 0; i < 5; i++) assert.equal(a(), b())
})

// Agoriai and Tarocchi frame their centrepiece with aimCamera, so the target must land at focusX of the width.
test('aimCamera puts world (0, targetY) at focusX of the frame, level with its centre', () => {
  const aspect = 16 / 9
  const camera = new THREE.PerspectiveCamera(30, aspect, 0.05, 80)
  aimCamera(camera, 6.2, 0.4, aspect, 0.655)
  camera.updateMatrixWorld()
  const ndc = new THREE.Vector3(0, 0.4, 0).project(camera)
  assert.ok(Math.abs(ndc.x - (2 * 0.655 - 1)) < 1e-9, `x ${ndc.x}`)
  assert.ok(Math.abs(ndc.y) < 1e-9, `y ${ndc.y}`)
})
