import assert from 'node:assert/strict'
import test from 'node:test'
import { endingNameEye, endingProgress, endingView } from '../../src/components/ending/view.ts'
import { CAMERA, LOOK_PAN, gateway } from '../../src/components/hero/world.ts'

test('the ending runs from its first pixel in view to a full screen', () => {
  assert.equal(endingProgress(1000, 1900, 900, 900), 0)
  assert.equal(endingProgress(1450, 1900, 900, 900), 0.5)
  assert.equal(endingProgress(1900, 1900, 900, 900), 1)
  assert.equal(endingProgress(5000, 1900, 900, 900), 1)
})

test('the camera stays on the far side of the arch while the light rises', () => {
  for (const [aspect, narrow] of [[1.6, false], [0.46, true]]) {
    let light = 0
    for (let t = 0; t <= 1; t += 0.1) {
      const view = endingView(t, aspect, narrow)
      assert.ok(view.camera.z > gateway(aspect, narrow).z + 2)
      assert.ok(view.light >= light)
      light = view.light
    }
  }
})

test('the pan that moves the sun aside leaves the lettering where the hero would put it', () => {
  const { look } = endingView(1, 1.6, false)
  const slabZ = -6
  const eye = endingNameEye(slabZ, look)
  // The ray through the middle of the screen, panned, meets the slab where the unpanned opening camera's does.
  const depth = (slabZ - eye[2]) / CAMERA.focal
  assert.ok(Math.abs(eye[0] + look[0] * LOOK_PAN.x * depth) < 1e-9)
  assert.ok(Math.abs(eye[1] + look[1] * LOOK_PAN.y * depth - CAMERA.y) < 1e-9)
})
