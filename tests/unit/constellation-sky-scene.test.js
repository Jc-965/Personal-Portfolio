import assert from 'node:assert/strict'
import test from 'node:test'
import {
  advanceEffects,
  clearStarAnimation,
  createSkyScene,
  findStarAt,
  flightControlPoint,
  flightPoint,
  getMotionPosition,
  getRenderPosition,
  migrateMotionIdentity,
  pushEffect,
  startRemoteMotion,
  waveDisplacement,
} from '../../src/components/constellation/skyScene.ts'
import { PAGE_VISIT_ID } from '../../src/components/constellation/star.ts'

const star = (key, extra = {}) => ({ x: 0.5, y: 0.5, color: '#00ffff', message: '', timestamp: 0, ...(key ? { key } : {}), ...extra })
const near = (actual, expected, tolerance = 1e-9) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} is not ${expected}`)

test('a tween eases from its start to its end and reports when it is over', () => {
  const motion = { fromX: 0.2, fromY: 0.8, toX: 0.6, toY: 0.4, startedAt: 1000, duration: 200 }

  assert.deepEqual(getMotionPosition(motion, 900), { x: 0.2, y: 0.8, active: true })
  const middle = getMotionPosition(motion, 1100)
  near(middle.x, 0.4)
  near(middle.y, 0.6)
  near(getMotionPosition(motion, 1050).x, 0.2 + 0.4 * 0.15625)
  assert.deepEqual(getMotionPosition(motion, 1200), { x: 0.6, y: 0.4, active: false })
})

test('a star is drawn along its tween and at its data position otherwise', () => {
  const scene = createSkyScene()
  const moving = star('a', { x: 0.6, y: 0.4 })
  scene.motions.set('a', { fromX: 0.2, fromY: 0.8, toX: 0.6, toY: 0.4, startedAt: 0, duration: 200 })

  near(getRenderPosition(scene, moving, 100).x, 0.4)
  assert.deepEqual(getRenderPosition(scene, star('b', { x: 0.1, y: 0.9 }), 100), { x: 0.1, y: 0.9 })
})

test('hover finds the star under the pointer, with a wider radius for a mega star', () => {
  const scene = createSkyScene()
  const regular = star('a', { x: 0.25, y: 0.5 })
  const mega = star('m', { x: 0.75, y: 0.5, isMega: true })
  const stars = [regular, mega]
  const at = (xPx, yPx) => findStarAt(stars, scene, xPx / 1000, yPx / 400, 1000, 400, 0)

  assert.equal(at(250 + 17, 200), regular)
  assert.equal(at(250 + 19, 200), null)
  assert.equal(at(750, 200 + 27), mega)
  assert.equal(at(750, 200 + 29), null)

  // A gliding star is hit where it is drawn, not at its destination.
  scene.motions.set('a', { fromX: 0.05, fromY: 0.5, toX: 0.25, toY: 0.5, startedAt: 0, duration: 100 })
  assert.equal(at(250, 200), null)
  assert.equal(at(50, 200), regular)
})

test('the visit star cannot be hovered before its entrance has landed', () => {
  const scene = createSkyScene()
  const own = star(null, { visitId: PAGE_VISIT_ID })
  scene.visitStar = own
  const hit = () => findStarAt([own], scene, 0.5, 0.5, 1000, 400, 0)

  scene.awaitingEntrance = true
  assert.equal(hit(), null)
  scene.awaitingEntrance = false
  scene.flight = { motionKey: PAGE_VISIT_ID, fromX: 0, fromY: 0, startedAt: 0, duration: 1000 }
  assert.equal(hit(), null)
  scene.flight = null
  assert.equal(hit(), own)
})

test('a remote move is tweened over the time since the previous update, within limits', () => {
  const scene = createSkyScene()
  const first = star('a', { x: 0.1, y: 0.1 })
  const second = star('a', { x: 0.5, y: 0.1 })
  const third = star('a', { x: 0.9, y: 0.1 })

  startRemoteMotion(scene, 'a', first, second, 1000)
  assert.equal(scene.motions.get('a').duration, 320)
  assert.equal(scene.motions.get('a').fromX, 0.1)

  // The next tween starts from where the star is drawn, part of the way there.
  startRemoteMotion(scene, 'a', second, third, 1160)
  const chained = scene.motions.get('a')
  assert.equal(chained.duration, 160)
  near(chained.fromX, 0.3)
  assert.equal(chained.toX, 0.9)

  startRemoteMotion(scene, 'a', third, first, 1170)
  assert.equal(scene.motions.get('a').duration, 90)
  startRemoteMotion(scene, 'a', first, second, 9000)
  assert.equal(scene.motions.get('a').duration, 320)

  const still = createSkyScene()
  still.reducedMotion = true
  startRemoteMotion(still, 'a', first, second, 1000)
  assert.equal(still.motions.size, 0)
})

test('a running animation moves to the database key when the server assigns it', () => {
  const scene = createSkyScene()
  const motion = { fromX: 0, fromY: 0, toX: 1, toY: 1, startedAt: 0, duration: 100 }
  scene.motions.set(PAGE_VISIT_ID, motion)
  scene.flight = { motionKey: PAGE_VISIT_ID, fromX: 0, fromY: 0, startedAt: 0, duration: 1000 }

  migrateMotionIdentity(scene, PAGE_VISIT_ID, 'key1')
  assert.equal(scene.motions.get('key1'), motion)
  assert.equal(scene.motions.has(PAGE_VISIT_ID), false)
  assert.equal(scene.flight.motionKey, 'key1')

  scene.remoteUpdateAt.set('key1', 5)
  scene.trails.set('key1', [{ x: 1, y: 1, time: 0 }])
  clearStarAnimation(scene, 'key1')
  assert.deepEqual([scene.motions.size, scene.remoteUpdateAt.size, scene.trails.size], [0, 0, 0])
})

test('only a landing throws sparks, and reduced motion queues no effects', () => {
  const scene = createSkyScene()
  pushEffect(scene, 'shockwave', 0.5, 0.5, '#00ffff')
  pushEffect(scene, 'pulse', 0.5, 0.5, '#00ffff')
  pushEffect(scene, 'pop', 0.5, 0.5, '#00ffff')
  assert.deepEqual(scene.effects.map(effect => effect.sparks?.length ?? 0), [14, 0, 0])
  assert.deepEqual(scene.effects.map(effect => effect.duration), [1100, 500, 520])

  const still = createSkyScene()
  still.reducedMotion = true
  pushEffect(still, 'shockwave', 0.5, 0.5, '#00ffff')
  assert.equal(still.effects.length, 0)
})

test('a wave pushes stars outward as its front passes and leaves them where they were', () => {
  const scene = createSkyScene()
  scene.effects.push({ kind: 'pulse', x: 0.5, y: 0.5, color: '#00ffff', startedAt: 0, duration: 500, maxRadius: 150 })

  const [wave] = advanceEffects(scene, 100, 1000, 400)
  // After 20% of the effect the front has eased out to 150 * (1 - 0.8^3).
  near(wave.front, 150 * (1 - 0.512))
  assert.deepEqual([wave.cx, wave.cy], [500, 200])

  const onFront = waveDisplacement([wave], 500 + wave.front, 200)
  near(onFront.dx, 14 * Math.pow(0.8, 1.5))
  near(onFront.dy, 0)
  const above = waveDisplacement([wave], 500, 200 - wave.front)
  near(above.dx, 0)
  assert.ok(above.dy < 0)

  assert.deepEqual(waveDisplacement([wave], 501, 200), { dx: 0, dy: 0 })
  assert.deepEqual(waveDisplacement([wave], 900, 200), { dx: 0, dy: 0 })

  assert.deepEqual(advanceEffects(scene, 500, 1000, 400), [])
  assert.equal(scene.effects.length, 0)
})

test('the landing shockwave reaches across the canvas whatever its size', () => {
  const scene = createSkyScene()
  scene.effects.push({ kind: 'shockwave', x: 0, y: 0, color: '#00ffff', startedAt: 0, duration: 1100, maxRadius: 0 })
  const [wave] = advanceEffects(scene, 1099.999, 300, 400)
  near(wave.front, 500 * 0.55, 1e-3)
})

test('an effect queued after the frame timestamp draws its first frame', () => {
  // drawSky sizes the landing flash from t, and a negative radius makes createRadialGradient throw.
  const scene = createSkyScene()
  scene.effects.push({ kind: 'shockwave', x: 0.5, y: 0.5, color: '#00ffff', startedAt: 1016, duration: 1100, maxRadius: 0 })
  const [wave] = advanceEffects(scene, 1000, 300, 400)
  assert.equal(wave.t, 0)
  assert.equal(wave.front, 0)
})

test('the entrance flight starts off screen, bows sideways, and ends on the star', () => {
  const flight = { motionKey: 'k', fromX: 1520, fromY: -80, startedAt: 0, duration: 1000 }
  const control = flightControlPoint(flight.fromX, flight.fromY, 720, 520)

  assert.deepEqual(flightPoint(flight, control, 720, 520, 0), { x: 1520, y: -80 })
  const end = flightPoint(flight, control, 720, 520, 1)
  near(end.x, 720)
  near(end.y, 520)

  // The control point sits 18% of the travel to one side of the midpoint.
  const travel = Math.hypot(800, 600)
  near(Math.hypot(control.x - 1120, control.y - 220), travel * 0.18)
  near((control.x - 1120) * -800 + (control.y - 220) * 600, 0, 1e-6)

  const far = flightControlPoint(0, 0, 4000, 0)
  near(Math.hypot(far.x - 2000, far.y), 280)
})
