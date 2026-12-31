import assert from 'node:assert/strict'
import test from 'node:test'
import { PRESS_RADIUS, createPointerFx, easeGlow, easeLook, easePull, frameStep, pressAt, pullMoving } from '../../src/components/hero/pointerFx.ts'

test('the first hover starts under the pointer and stops requesting paints when settled', () => {
  const fx = createPointerFx()
  assert.equal(pullMoving(fx), false)
  fx.x = 460
  fx.y = 175
  fx.targetPull = 1
  easePull(fx, 1 / 60)
  assert.deepEqual([fx.px, fx.py], [460, 175])
  assert.equal(pullMoving(fx), true)
  for (let i = 0; i < 90; i++) easePull(fx, 1 / 60)
  assert.equal(pullMoving(fx), false)
  fx.x += 10
  assert.equal(pullMoving(fx), true)
})

test('the pull ramps up at the original pace and snaps when close', () => {
  const fx = createPointerFx()
  fx.targetPull = 1
  easePull(fx, 0.1)
  assert.ok(fx.pull > 0.4 && fx.pull < 0.5)
  for (let i = 0; i < 40; i++) easePull(fx, 0.1)
  assert.equal(fx.pull, 1)
})

test('ink leads the camera by the same amount on standard and high refresh screens', () => {
  function follow(hz) {
    const fx = { ...createPointerFx(), pull: 1, targetPull: 1, x: 900, y: 150, px: 600, py: 300 }
    for (let i = 0; i < hz / 20; i++) {
      easePull(fx, 1 / hz)
      assert.ok(easeLook(fx, 1 / hz, 1200, 600))
    }
    assert.ok(fx.px > 745 && fx.px < 755 && fx.py < 230)
    assert.ok(fx.lookX > .1 && fx.lookX < .12)
    assert.equal(fx.lookY, -fx.lookX)
    return fx
  }
  const a = follow(60)
  const b = follow(120)
  for (const key of ['px', 'py', 'lookX', 'lookY']) assert.ok(Math.abs(a[key] - b[key]) < 1e-9)
})

test('the camera rests at the pointer, then returns to centre on exit', () => {
  const fx = { ...createPointerFx(), x: 1200, y: 150, targetPull: 1 }
  for (const target of [1, 0]) {
    fx.targetPull = target
    for (let i = 0; i < 85; i++) easeLook(fx, 1 / 60, 1200, 600)
    assert.equal(easeLook(fx, 1 / 60, 1200, 600), false)
    assert.deepEqual([fx.lookX, fx.lookY], target ? [1, -.5] : [0, 0])
  }
})

test('the camera settles in the same time on slow and fast displays', () => {
  // Paint every `interval` ms until the view rests, as the render loops do.
  const settle = (interval) => {
    const fx = { ...createPointerFx(), x: 320, y: 510, targetPull: 1 }
    let last = 0
    let now = 1000
    while (easeLook(fx, frameStep(last, now), 1280, 720)) {
      last = now
      now += interval
    }
    return now - 1000
  }
  const fast = settle(1000 / 60)
  assert.ok(fast > 1000 && fast < 1250)
  // A slow display may finish up to two of its frames later.
  for (const interval of [50, 100]) assert.ok(settle(interval) - fast <= 2 * interval, `${interval} ms frames`)
})

test('the time spent at rest does not count as motion', () => {
  assert.equal(frameStep(0, 90_000), 1 / 60)
  assert.equal(frameStep(1000, 1100), .1)
})

test('the pull centre snaps to the pointer while off and trails it while on', () => {
  const fx = createPointerFx()
  fx.x = 300
  fx.y = 200
  easePull(fx, 0.016)
  assert.deepEqual([fx.px, fx.py], [300, 200], 'off: no fly-in from the last resting place')
  fx.pull = 1
  fx.targetPull = 1
  fx.x = 400
  easePull(fx, 0.016)
  assert.ok(fx.px > 300 && fx.px < 400, 'on: the centre is still catching up')
  for (let i = 0; i < 200; i++) easePull(fx, 0.016)
  assert.ok(Math.abs(fx.px - 400) < 0.01, 'and it gets there')
})

test('a press is strongest the instant it lands and relaxes from there', () => {
  const fx = createPointerFx()
  assert.equal(pressAt(fx, 5).strength, 0)
  fx.press = { x: 100, y: 200, startedAt: 10 }
  const start = pressAt(fx, 10)
  assert.equal(start.strength, 1)
  assert.equal(start.radius, PRESS_RADIUS)
  assert.deepEqual([start.x, start.y], [100, 200])
  const later = pressAt(fx, 10.3)
  assert.ok(later.strength > 0.3 && later.strength < 0.5)
  assert.ok(later.radius < PRESS_RADIUS)
  assert.equal(pressAt(fx, 9).strength, 0)
  assert.equal(pressAt(fx, 12).strength, 0)
})

test('the pine glow eases to its target, lands on it exactly, and then stops asking for paints', () => {
  const fx = createPointerFx()
  assert.equal(easeGlow(fx, 1 / 60), false)
  fx.targetGlow = 1
  assert.equal(easeGlow(fx, 1 / 60), true)
  assert.ok(fx.glow > 0 && fx.glow < .2)
  let frames = 1
  while (easeGlow(fx, 1 / 60)) frames++
  assert.equal(fx.glow, 1)
  assert.ok(frames > 10 && frames < 40)
  fx.targetGlow = 0
  for (let i = 0; i < 60; i++) easeGlow(fx, 1 / 60)
  assert.equal(fx.glow, 0)
})
