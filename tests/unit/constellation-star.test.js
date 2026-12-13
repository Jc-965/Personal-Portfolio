import assert from 'node:assert/strict'
import test from 'node:test'
import * as serverMerge from '../../api/_constellationMerge.js'
import { isValidStarColor } from '../../api/_constellationService.js'
import { isValidSessionSecret } from '../../api/_starIdentity.js'
import {
  MEGA_STAR_COUNT,
  MERGE_THRESHOLD,
  PAGE_VISIT_ID,
  STAR_COLORS,
  createId,
  findOpenSpawnPoint,
  getDisplayedTotal,
  getFallbackMergeCount,
  getMotionKey,
  getVisitStar,
  isVisitStar,
  normalizeStar,
  parseCachedStars,
  reconcilePendingPatch,
} from '../../src/components/constellation/star.ts'

const star = (extra = {}) => ({ x: 0.5, y: 0.5, color: '#00ffff', message: '', timestamp: 0, ...extra })

test('an incoming star is repaired where possible and dropped without a position', () => {
  assert.deepEqual(
    normalizeStar('k1', { x: '0.5', y: 2, color: '', message: 7, timestamp: 'soon', isMega: 'yes', sessionHash: 'h' }),
    { x: 0.5, y: 1, color: '#00ffff', message: '', timestamp: 0, isMega: false, key: 'k1' },
  )
  assert.deepEqual(
    normalizeStar('k2', { x: 0.25, y: 0.75, color: '#ff00ff', message: 'hi', timestamp: 5, isMega: true, mergedCount: 12, visitId: 'v', ownerUid: 'u' }),
    { x: 0.25, y: 0.75, color: '#ff00ff', message: 'hi', timestamp: 5, isMega: true, key: 'k2', visitId: 'v', mergedCount: 12, ownerUid: 'u' },
  )
  assert.equal(normalizeStar('k3', { y: 0.4, color: '#00ffff' }), null)
  assert.equal(normalizeStar('k4', { x: 'left', y: 0.4 }), null)
  assert.equal(normalizeStar('k5', null), null)
  assert.equal(normalizeStar('k6', 'star'), null)
})

test('a cached star keeps its own key when the caller has none to give', () => {
  assert.equal(normalizeStar(undefined, star({ key: 'cached' })).key, 'cached')
  assert.equal('key' in normalizeStar(undefined, star()), false)
})

test('the cached sky is read from storage without trusting it', () => {
  assert.deepEqual(parseCachedStars(null), [])
  assert.deepEqual(parseCachedStars('not json'), [])
  assert.deepEqual(parseCachedStars('{"x":0.1,"y":0.1}'), [])
  const cached = parseCachedStars(JSON.stringify([star({ key: 'a' }), null, 4, { color: '#00ffff' }, star({ x: 3, key: 'b' })]))
  assert.deepEqual(cached.map(entry => [entry.key, entry.x]), [['a', 0.5], ['b', 1]])
})

test('the visit star is found by key, then by identity, then by this page\'s visit id', () => {
  const keyed = star({ key: 'mine', visitId: PAGE_VISIT_ID, timestamp: 1 })
  const optimistic = star({ visitId: PAGE_VISIT_ID, timestamp: 2 })
  const other = star({ key: 'other', visitId: 'someone-else', timestamp: 9 })

  assert.equal(getVisitStar([other, keyed], star({ key: 'mine' })), keyed)
  assert.equal(getVisitStar([other, optimistic], optimistic), optimistic)
  assert.equal(getVisitStar([other, keyed, optimistic]), optimistic)
  assert.equal(getVisitStar([other]), null)

  assert.equal(isVisitStar(star({ key: 'mine' }), keyed), true)
  assert.equal(isVisitStar(star({ key: 'other' }), keyed), false)
  assert.equal(isVisitStar(optimistic, optimistic), true)
  assert.equal(isVisitStar(optimistic, null), false)
})

test('animations follow a star by its database key, or by the visit id until it has one', () => {
  assert.equal(getMotionKey(star({ key: 'k' })), 'k')
  assert.equal(getMotionKey(star({ visitId: PAGE_VISIT_ID })), PAGE_VISIT_ID)
  assert.equal(getMotionKey(star({ visitId: 'someone-else' })), null)
})

test('local edits the server has not echoed yet survive an older echo', () => {
  const incoming = star({ key: 'k', x: 0.1, y: 0.2, color: '#00ffff', message: '' })

  const behind = reconcilePendingPatch(incoming, { x: 0.6, y: 0.2, message: 'hello' })
  assert.deepEqual(behind.unresolved, { x: 0.6, message: 'hello' })
  assert.deepEqual(behind.star, { ...incoming, x: 0.6, message: 'hello' })

  const caughtUp = reconcilePendingPatch({ ...incoming, x: 0.6, message: 'hello' }, behind.unresolved)
  assert.deepEqual(caughtUp.unresolved, {})
  assert.equal(caughtUp.star.x, 0.6)
})

test('a new star is placed inside the margin, at the candidate furthest from other stars', () => {
  // Each pair of values is one candidate. The margin maps 0..1 onto 0.08..0.92.
  const sequence = [0.1, 0.1, 0.9, 0.9, 0.5, 0.5]
  let calls = 0
  const random = () => sequence[calls++] ?? 0.1
  const crowd = [star({ x: 0.15, y: 0.15 }), star({ x: 0.2, y: 0.18 })]

  const point = findOpenSpawnPoint(crowd, random)
  assert.ok(Math.abs(point.x - (0.08 + 0.9 * 0.84)) < 1e-12)
  assert.ok(Math.abs(point.y - (0.08 + 0.9 * 0.84)) < 1e-12)

  let emptyCalls = 0
  const first = findOpenSpawnPoint([], () => { emptyCalls++; return 0 })
  assert.deepEqual(first, { x: 0.08, y: 0.08 })
  assert.equal(emptyCalls, 2)
})

test('ids fit the API limit for a session secret with and without randomUUID', () => {
  const uuid = createId()
  const hex = createId({ getRandomValues: bytes => globalThis.crypto.getRandomValues(bytes) })

  assert.match(hex, /^[0-9a-f]{32}$/)
  assert.notEqual(hex, createId({ getRandomValues: bytes => globalThis.crypto.getRandomValues(bytes) }))
  assert.equal(isValidSessionSecret(uuid), true)
  assert.equal(isValidSessionSecret(hex), true)
})

test('the totals shown before metadata arrives are derived from the stars', () => {
  assert.equal(getDisplayedTotal(5, null), 5)
  assert.equal(getDisplayedTotal(5, 9), 9)
  assert.equal(getDisplayedTotal(9, 5), 9)

  assert.equal(getFallbackMergeCount([star()], 40), 0)
  assert.equal(getFallbackMergeCount([star({ isMega: true, mergedCount: 600 })], 600), 2)
  assert.equal(getFallbackMergeCount([star({ isMega: true, mergedCount: 30 })], 30), 1)
})

test('the client describes the same merge the server performs', () => {
  assert.equal(MERGE_THRESHOLD, serverMerge.MERGE_THRESHOLD)
  assert.equal(MEGA_STAR_COUNT, serverMerge.MEGA_STAR_COUNT)
})

test('the API accepts every colour the picker offers', () => {
  for (const { value } of STAR_COLORS) assert.equal(isValidStarColor(value), true, value)
})
