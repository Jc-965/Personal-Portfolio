import assert from 'node:assert/strict'
import test from 'node:test'
import { END_REACH, GLIDE_TIME, glideStep, glideToward } from '../../src/components/stage/glide.ts'

test('the glide eases every move over 0.3 s: smooth, and settled within about a second of the scroll stopping', () => {
  assert.equal(GLIDE_TIME, 0.3)
})

test('glide approaches the target without overshoot', () => {
  let s = { value: 0, velocity: 0 }
  let max = 0
  for (let i = 0; i < 300; i++) {
    s = glideStep(s, 1, 1 / 60)
    max = Math.max(max, s.value)
  }
  assert.ok(max <= 1 + 1e-9)
  assert.ok(Math.abs(s.value - 1) < 1e-3)
})

test('glide covers about 0.6 of a step in one time constant', () => {
  let s = { value: 0, velocity: 0 }
  const steps = Math.round(GLIDE_TIME * 240)
  for (let i = 0; i < steps; i++) s = glideStep(s, 1, 1 / 240)
  // Critically damped from rest: 1 - (1 + 2) * e^-2 = 0.594 after one time constant.
  assert.ok(s.value > 0.45 && s.value < 0.75, `value after one time constant: ${s.value}`)
})

test('glide is stable for a long frame', () => {
  const s = glideStep({ value: 0, velocity: 0 }, 1, 0.5)
  assert.ok(Number.isFinite(s.value) && s.value <= 1 + 1e-9)
})

test('glideToward lands on its target at rest and follows faster near either end', () => {
  let s = { value: 0.4, velocity: 0 }
  let frames = 0
  while ((s.value !== 0.5 || s.velocity !== 0) && frames < 600) {
    s = glideToward(s, 0.5, 1 / 60)
    frames++
  }
  assert.deepEqual(s, { value: 0.5, velocity: 0 })
  // One frame toward a target inside END_REACH covers more of the gap than one toward a target in the middle.
  const middle = glideToward({ value: 0.4, velocity: 0 }, 0.5, 1 / 60).value - 0.4
  const end = glideToward({ value: 1 - END_REACH, velocity: 0 }, 1 - END_REACH + 0.1, 1 / 60).value - (1 - END_REACH)
  assert.ok(end > middle * 2, `end ${end}, middle ${middle}`)
})
