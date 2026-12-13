import assert from 'node:assert/strict'
import test, { afterEach, beforeEach } from 'node:test'

// The client uses window.setTimeout for its request timeouts.
globalThis.window ??= globalThis

const {
  createConstellationStar,
  isStarMessageAllowed,
  saveModeratedStarMessage,
  updateConstellationStar,
} = await import('../../src/components/constellation/constellationApi.ts')

const realFetch = globalThis.fetch
let requests = []
let reply = () => Response.json({})

beforeEach((t) => {
  requests = []
  t.mock.method(console, 'warn', () => {})
  globalThis.fetch = async (path, init) => {
    requests.push({ path, method: init.method, body: JSON.parse(init.body) })
    return reply(path)
  }
})

afterEach(() => {
  globalThis.fetch = realFetch
})

const params = { sessionSecret: 'secret', visitId: 'visit', x: 0.5, y: 0.25, color: '#00ffff' }

test('creating a star returns its key and record, and null for any unusable answer', async () => {
  const star = { x: 0.5, y: 0.25, color: '#00ffff', message: '', timestamp: 1 }
  reply = () => Response.json({ ok: true, starKey: 'k1', star })
  assert.deepEqual(await createConstellationStar(params), { key: 'k1', star })
  assert.deepEqual(requests, [{ path: '/api/star', method: 'POST', body: { action: 'create', ...params } }])

  reply = () => Response.json({ ok: true, star })
  assert.equal(await createConstellationStar(params), null)
  reply = () => Response.json({ ok: false, error: 'firebase_unavailable' }, { status: 503 })
  assert.equal(await createConstellationStar(params), null)
  reply = () => { throw new TypeError('network down') }
  assert.equal(await createConstellationStar(params), null)
})

test('an update reports whether the server accepted it', async () => {
  const update = { starKey: 'k1', sessionSecret: 'secret', patch: { x: 0.1, y: 0.2 } }
  reply = () => Response.json({ ok: true })
  assert.equal(await updateConstellationStar(update), true)
  assert.deepEqual(requests[0].body, { action: 'update', ...update })

  reply = () => Response.json({ ok: false, error: 'star_not_editable' }, { status: 403 })
  assert.equal(await updateConstellationStar(update), false)
  reply = () => { throw new TypeError('network down') }
  assert.equal(await updateConstellationStar(update), false)
})

test('a message check fails open, because the save is moderated again on the server', async () => {
  assert.equal(await isStarMessageAllowed('   '), true)
  assert.equal(requests.length, 0)

  reply = () => Response.json({ allowed: false, checked: true, flagged: true })
  assert.equal(await isStarMessageAllowed('  some text  '), false)
  assert.deepEqual(requests[0], { path: '/api/moderate-star', method: 'POST', body: { message: 'some text' } })

  reply = () => Response.json({ allowed: true, checked: true, flagged: false })
  assert.equal(await isStarMessageAllowed('hello'), true)
  reply = () => Response.json({ allowed: false, checked: false, error: 'rate_limited' }, { status: 429 })
  assert.equal(await isStarMessageAllowed('hello'), true)
  reply = () => { throw new TypeError('network down') }
  assert.equal(await isStarMessageAllowed('hello'), true)
})

test('a failed save is reported as unavailable, never as a flagged message', async () => {
  const save = { starKey: 'k1', sessionSecret: 'secret', message: '  hello  ' }

  reply = () => Response.json({ saved: true, allowed: true, checked: true, flagged: false })
  assert.equal(await saveModeratedStarMessage(save), 'saved')
  assert.deepEqual(requests[0], { path: '/api/star-message', method: 'POST', body: { starKey: 'k1', sessionSecret: 'secret', message: 'hello' } })

  reply = () => Response.json({ saved: false, allowed: false, checked: true, flagged: true })
  assert.equal(await saveModeratedStarMessage(save), 'flagged')
  reply = () => Response.json({ saved: false, allowed: false, checked: true, error: 'star_not_editable' }, { status: 403 })
  assert.equal(await saveModeratedStarMessage(save), 'unavailable')
  reply = () => Response.json({ saved: false, checked: true })
  assert.equal(await saveModeratedStarMessage(save), 'unavailable')
  reply = () => { throw new TypeError('network down') }
  assert.equal(await saveModeratedStarMessage(save), 'unavailable')
})
