import assert from 'node:assert/strict'
import test from 'node:test'
import { createPositionSync } from '../../src/components/constellation/positionSync.ts'

// Lets promise callbacks run. setImmediate is not one of the mocked timers.
const settle = () => new Promise(resolve => setImmediate(resolve))

function setup(t, { star = { key: 'star1', ownerUid: 'uid1' }, offline = false } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const state = { star, offline, time: 10_000, pending: [] }
  const sent = []
  const sync = createPositionSync({
    getStar: () => state.star,
    isOffline: () => state.offline,
    sendViaApi: (starKey, patch) => {
      sent.push(['api', starKey, patch.x])
      return new Promise(resolve => state.pending.push(resolve))
    },
    now: () => state.time,
  })
  const advance = (ms) => {
    state.time += ms
    t.mock.timers.tick(ms)
  }
  const respond = async () => {
    state.pending.splice(0).forEach(resolve => resolve(true))
    await settle()
  }
  return { sync, state, sent, advance, respond }
}

test('positions queued while a write is in flight collapse to the latest', async (t) => {
  const { sync, sent, advance, respond } = setup(t)

  sync.queue({ x: 0.1, y: 0.1 })
  advance(0)
  assert.deepEqual(sent, [['api', 'star1', 0.1]])

  sync.queue({ x: 0.2, y: 0.2 })
  sync.queue({ x: 0.3, y: 0.3 })
  advance(500)
  assert.equal(sent.length, 1)

  await respond()
  advance(0)
  assert.deepEqual(sent.at(-1), ['api', 'star1', 0.3])
  assert.equal(sent.length, 2)
})

test('API writes are spaced by the interval, and flush sends at once', async (t) => {
  const { sync, sent, advance, respond } = setup(t)

  sync.queue({ x: 0.1, y: 0.1 })
  advance(0)
  await respond()

  sync.queue({ x: 0.2, y: 0.2 })
  advance(79)
  assert.equal(sent.length, 1)
  advance(1)
  assert.equal(sent.length, 2)
  await respond()

  sync.queue({ x: 0.3, y: 0.3 })
  sync.flush()
  advance(0)
  assert.deepEqual(sent.at(-1), ['api', 'star1', 0.3])
})

test('a position waits for the star to have a key and for the sky to be online', async (t) => {
  const { sync, state, sent, advance } = setup(t, { star: { visitId: 'visit' }, offline: true })

  sync.queue({ x: 0.4, y: 0.4 })
  advance(1000)
  assert.equal(sent.length, 0)

  state.star = { key: 'star1' }
  sync.drain()
  advance(1000)
  assert.equal(sent.length, 0)

  state.offline = false
  sync.drain()
  advance(0)
  assert.deepEqual(sent, [['api', 'star1', 0.4]])
})

test('direct writes run on the shorter interval, and one failure moves the session to the API', async (t) => {
  const { sync, sent, advance, respond } = setup(t)
  let directResult = true
  sync.enableDirectWrites('uid1', async (starKey, x) => {
    sent.push(['direct', starKey, x])
    return directResult
  })

  sync.queue({ x: 0.1, y: 0.1 })
  advance(0)
  await settle()
  assert.deepEqual(sent, [['direct', 'star1', 0.1]])

  // Direct writes use the shorter interval.
  sync.queue({ x: 0.2, y: 0.2 })
  advance(39)
  assert.equal(sent.length, 1)
  advance(1)
  await settle()
  assert.deepEqual(sent.at(-1), ['direct', 'star1', 0.2])

  // A rejected direct write is repeated through the API with the same position.
  directResult = false
  sync.queue({ x: 0.3, y: 0.3 })
  advance(40)
  await settle()
  assert.deepEqual(sent.slice(-2), [['direct', 'star1', 0.3], ['api', 'star1', 0.3]])
  await respond()

  directResult = true
  sync.queue({ x: 0.4, y: 0.4 })
  advance(80)
  assert.deepEqual(sent.at(-1), ['api', 'star1', 0.4])
  await respond()
})

test('a star recorded for another uid, or for none, never takes direct writes', async (t) => {
  const { sync, state, sent, advance, respond } = setup(t, { star: { key: 'star2', ownerUid: 'someone-else' } })
  sync.enableDirectWrites('uid1', async () => { throw new Error('unreachable') })

  sync.queue({ x: 0.5, y: 0.5 })
  advance(0)
  assert.deepEqual(sent, [['api', 'star2', 0.5]])
  await respond()

  state.star = { key: 'star3' }
  sync.queue({ x: 0.6, y: 0.6 })
  advance(80)
  assert.deepEqual(sent.at(-1), ['api', 'star3', 0.6])
})

test('cancel drops the scheduled write and keeps the position for a later drain', async (t) => {
  const { sync, sent, advance } = setup(t)

  sync.queue({ x: 0.1, y: 0.1 })
  sync.cancel()
  advance(1000)
  assert.equal(sent.length, 0)

  sync.drain()
  advance(0)
  assert.equal(sent.length, 1)
})
