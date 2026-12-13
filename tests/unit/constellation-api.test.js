import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import test, { after, before, beforeEach } from 'node:test'
import { calculateMegaStarsFromBatch } from '../../api/_constellationMerge.js'
import { readJson } from '../../api/_request.js'
import moderateStar from '../../api/moderate-star.js'
import sketchVisit from '../../api/sketch-visit.js'
import starMessage from '../../api/star-message.js'
import starRoute from '../../api/star.js'

/**
 * The routes run against an in-memory stand-in for the Realtime Database REST
 * API: GET with ETags, conditional PUT, multi-path PATCH, and server-side
 * increments. The Google token endpoint always grants a token.
 */
function createFakeDatabase() {
  let root = {}
  let failing = false
  const segments = (path) => path.split('/').filter(Boolean)
  const read = (path) => {
    let node = root
    for (const key of segments(path)) {
      if (!node || typeof node !== 'object' || !(key in node)) return null
      node = node[key]
    }
    return node
  }
  const write = (path, value) => {
    const keys = segments(path)
    const increment = value?.['.sv']?.increment
    const next = increment === undefined ? value : (Number(read(path)) || 0) + increment
    const trail = [root]
    for (const key of keys.slice(0, -1)) {
      const node = trail.at(-1)
      if (!node[key] || typeof node[key] !== 'object') node[key] = {}
      trail.push(node[key])
    }
    if (next == null) delete trail.at(-1)[keys.at(-1)]
    else trail.at(-1)[keys.at(-1)] = next
    // The database has no empty objects: removing the last child removes the parent.
    for (let depth = trail.length - 1; depth > 0; depth--) {
      if (Object.keys(trail[depth]).length === 0) delete trail[depth - 1][keys[depth - 1]]
    }
  }
  const etagOf = (value) => value == null
    ? 'null_etag'
    : crypto.createHash('sha1').update(JSON.stringify(value)).digest('hex')

  return {
    read,
    seed: (value) => { root = structuredClone(value) },
    fail: (value) => { failing = value },
    dump: () => JSON.stringify(root),
    async fetch(url, init = {}) {
      if (String(url).startsWith('https://oauth2.googleapis.com/')) {
        return Response.json({ access_token: 'test-token', expires_in: 3600 })
      }
      if (failing) return new Response('unavailable', { status: 500 })

      const path = new URL(url).pathname.replace(/\.json$/, '')
      const method = init.method || 'GET'
      if (method === 'PUT') {
        const expected = init.headers?.['If-Match']
        if (expected && expected !== etagOf(read(path))) return new Response('', { status: 412 })
        write(path, JSON.parse(init.body))
      } else if (method === 'PATCH') {
        for (const [child, value] of Object.entries(JSON.parse(init.body))) write(`${path}/${child}`, value)
      }
      const data = read(path)
      return new Response(JSON.stringify(data), { headers: { etag: etagOf(data) } })
    },
  }
}

const database = createFakeDatabase()
const realFetch = globalThis.fetch
let caller = 0

before(() => {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
  process.env.FIREBASE_CLIENT_EMAIL = 'service@example.test'
  process.env.FIREBASE_PRIVATE_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' })
  process.env.FIREBASE_DATABASE_URL = 'https://database.example.test'
  globalThis.fetch = database.fetch
})

after(() => {
  globalThis.fetch = realFetch
})

// Each test calls from its own IP address, so the rate limits of one test never reach another.
beforeEach(() => {
  caller += 1
  database.seed({})
  database.fail(false)
})

async function call(handler, body, { method = 'POST', headers = {} } = {}) {
  const result = { status: 0, body: null, headers: {} }
  const response = {
    setHeader(name, value) { result.headers[name] = value },
    status(code) { result.status = code; return response },
    json(payload) { result.body = payload; return response },
  }
  const request = {
    method,
    body,
    headers: { host: 'site.example', origin: 'https://site.example', 'x-real-ip': `203.0.113.${caller}`, ...headers },
  }
  await handler(request, response)
  return result
}

const SECRET = '11111111-2222-4333-8444-555555555555'
const OTHER_SECRET = '99999999-2222-4333-8444-555555555555'

async function createStar(extra = {}) {
  const created = await call(starRoute, { action: 'create', sessionSecret: SECRET, visitId: 'visit-1', x: 0.25, y: 0.75, color: '#FF00FF', ...extra })
  assert.equal(created.status, 200)
  return created.body
}

test('creating a star stores a hash of the session secret and returns the star', async () => {
  const { ok, starKey, star } = await createStar({ ownerUid: 'anonymousUid0001' })

  assert.equal(ok, true)
  assert.match(starKey, /^[A-Za-z0-9_-]{24}$/)
  assert.deepEqual(database.read(`stars/${starKey}`), star)
  assert.deepEqual({ ...star, timestamp: 0 }, {
    x: 0.25,
    y: 0.75,
    color: '#ff00ff',
    message: '',
    timestamp: 0,
    sessionHash: crypto.createHash('sha256').update(SECRET).digest('hex'),
    visitId: 'visit-1',
    ownerUid: 'anonymousUid0001',
  })
  assert.equal(database.dump().includes(SECRET), false)
  assert.equal(database.read('metadata/totalStarsEver'), 1)

  // A malformed uid is dropped and the star is still created.
  const second = await createStar({ ownerUid: 'no spaces allowed' })
  assert.equal('ownerUid' in second.star, false)
  assert.equal(database.read('metadata/totalStarsEver'), 2)
})

test('a star can be moved and recoloured only with the secret that created it', async () => {
  const { starKey } = await createStar()
  const update = (patch, sessionSecret = SECRET, key = starKey) =>
    call(starRoute, { action: 'update', starKey: key, sessionSecret, patch })

  assert.deepEqual(await update({ x: 0.5, y: 0.6 }), { status: 200, body: { ok: true }, headers: {} })
  assert.deepEqual(await update({ color: '#00FF41' }), { status: 200, body: { ok: true }, headers: {} })
  const stored = database.read(`stars/${starKey}`)
  assert.deepEqual([stored.x, stored.y, stored.color, stored.visitId], [0.5, 0.6, '#00ff41', 'visit-1'])

  const refused = await update({ x: 0.1, y: 0.1 }, OTHER_SECRET)
  assert.deepEqual([refused.status, refused.body], [403, { ok: false, error: 'star_not_editable' }])
  assert.deepEqual((await update({ color: '#00ffff' }, OTHER_SECRET)).body, { ok: false, error: 'star_not_editable' })
  assert.equal(database.read(`stars/${starKey}`).x, 0.5)

  const missing = await update({ x: 0.1, y: 0.1 }, SECRET, 'missingStarKey')
  assert.deepEqual([missing.status, missing.body], [404, { ok: false, error: 'star_not_found' }])
})

test('the star route validates every field it accepts', async () => {
  const { starKey } = await createStar()
  const errorOf = async (body) => {
    const result = await call(starRoute, body)
    return [result.status, result.body.error]
  }
  const create = { action: 'create', sessionSecret: SECRET, visitId: 'visit-1', x: 0.5, y: 0.5, color: '#00ffff' }
  const update = { action: 'update', sessionSecret: SECRET, starKey }

  assert.deepEqual(await errorOf({ ...create, x: 1.5 }), [400, 'invalid_star'])
  assert.deepEqual(await errorOf({ ...create, y: '0.5' }), [400, 'invalid_star'])
  assert.deepEqual(await errorOf({ ...create, color: '#123456' }), [400, 'invalid_star'])
  assert.deepEqual(await errorOf({ ...create, visitId: 'has/slash' }), [400, 'invalid_star'])
  assert.deepEqual(await errorOf({ ...create, sessionSecret: 'x'.repeat(37) }), [400, 'invalid_star'])
  assert.deepEqual(await errorOf({ ...create, sessionSecret: undefined }), [400, 'invalid_star'])
  assert.deepEqual(await errorOf({ ...create, action: 'delete' }), [400, 'invalid_action'])
  assert.deepEqual(await errorOf({ ...create, action: 'constructor' }), [400, 'invalid_action'])

  assert.deepEqual(await errorOf({ ...update, patch: { x: 0.5 } }), [400, 'invalid_star'])
  assert.deepEqual(await errorOf({ ...update, patch: { color: 'red' } }), [400, 'invalid_star'])
  assert.deepEqual(await errorOf({ ...update, starKey: 'stars/other', patch: { x: 0.5, y: 0.5 } }), [400, 'invalid_star'])
  // A message, an owner, or a mega flag cannot be set through this route.
  assert.deepEqual(await errorOf({ ...update, patch: { message: 'hi', isMega: true, ownerUid: 'u', sessionHash: 'h' } }), [400, 'empty_patch'])
  assert.equal(database.read(`stars/${starKey}`).message, '')
})

test('a message is moderated, then saved for the owner without touching the position', async () => {
  const { starKey } = await createStar()
  const save = (message, extra = {}) => call(starMessage, { starKey, sessionSecret: SECRET, message, ...extra })

  const saved = await save('  hello from here  ')
  assert.deepEqual([saved.status, saved.body], [200, { saved: true, allowed: true, checked: true, flagged: false }])
  assert.deepEqual(database.read(`stars/${starKey}`).message, 'hello from here')
  assert.equal(database.read(`stars/${starKey}`).x, 0.25)

  const flagged = await save('f.u.c.k')
  assert.deepEqual([flagged.status, flagged.body], [200, { saved: false, allowed: false, checked: true, flagged: true }])
  assert.equal(database.read(`stars/${starKey}`).message, 'hello from here')

  const tooLong = await save('x'.repeat(51))
  assert.deepEqual([tooLong.status, tooLong.body], [400, { saved: false, allowed: false, checked: true, error: 'message_too_long' }])

  const refused = await save('mine now', { sessionSecret: OTHER_SECRET })
  assert.deepEqual([refused.status, refused.body], [403, { saved: false, allowed: false, checked: true, error: 'star_not_editable' }])
  // The secret is read from sessionSecret only.
  const legacy = await call(starMessage, { starKey, sessionId: SECRET, message: 'mine now' })
  assert.deepEqual([legacy.status, legacy.body], [400, { saved: false, allowed: false, checked: false, error: 'invalid_star' }])

  const missing = await save('hello', { starKey: 'missingStarKey' })
  assert.deepEqual([missing.status, missing.body], [404, { saved: false, allowed: false, checked: true, error: 'star_not_found' }])
  assert.equal((await save('hello', { starKey: 'a/b' })).body.error, 'invalid_star')

  assert.equal((await save('')).body.saved, true)
  assert.equal(database.read(`stars/${starKey}`).message, '')
})

test('the moderation route checks a message without storing anything', async () => {
  const check = async (message) => {
    const result = await call(moderateStar, { message })
    return [result.status, result.body]
  }

  assert.deepEqual(await check('   '), [200, { allowed: true, checked: true }])
  assert.deepEqual(await check('hello from Pittsburgh'), [200, { allowed: true, checked: true, flagged: false }])
  assert.deepEqual(await check('f u c k'), [200, { allowed: false, checked: true, flagged: true }])
  assert.deepEqual(await check('x'.repeat(51)), [400, { allowed: false, checked: true, error: 'message_too_long' }])
  // A body that is not an object has no message to check.
  assert.deepEqual([(await call(moderateStar, '0')).status, (await call(moderateStar, '"text"')).status], [200, 200])
  assert.equal(database.dump(), '{}')
})

test('every route answers a bad request in its own response shape', async () => {
  const routes = [
    [starRoute, { ok: false }],
    [starMessage, { saved: false, allowed: false, checked: false }],
    [moderateStar, { allowed: false, checked: false }],
  ]

  for (const [route, failure] of routes) {
    const wrongMethod = await call(route, undefined, { method: 'GET' })
    assert.deepEqual(wrongMethod, { status: 405, body: { ...failure, error: 'method_not_allowed' }, headers: { Allow: 'POST' } })

    const malformed = await call(route, '{"message":')
    assert.deepEqual([malformed.status, malformed.body], [400, { ...failure, error: 'invalid_json' }])
    const nullBody = await call(route, 'null')
    assert.deepEqual([nullBody.status, nullBody.body], [400, { ...failure, error: 'invalid_json' }])

    const oversized = await call(route, JSON.stringify({ message: 'x'.repeat(5000) }))
    assert.deepEqual([oversized.status, oversized.body], [413, { ...failure, error: 'payload_too_large' }])

    const crossOrigin = await call(route, { message: 'hi' }, { headers: { origin: 'https://attacker.example' } })
    assert.deepEqual([crossOrigin.status, crossOrigin.body], [403, { allowed: false, checked: false, error: 'forbidden_origin' }])
  }

  const sketchGet = await call(sketchVisit, undefined, { method: 'GET' })
  assert.deepEqual([sketchGet.status, sketchGet.body], [405, { ok: false, error: 'method_not_allowed' }])
})

test('a body is read from a stream only up to the size limit', async () => {
  const stream = (chunks) => ({ headers: {}, async *[Symbol.asyncIterator]() { yield* chunks } })

  assert.deepEqual(await readJson(stream([Buffer.from('{"message":'), Buffer.from('"hi"}')])), { message: 'hi' })
  assert.deepEqual(await readJson(stream([])), {})
  await assert.rejects(
    readJson(stream([Buffer.alloc(3000, 0x20), Buffer.alloc(3000, 0x20)])),
    (error) => error.statusCode === 413,
  )
})

test('requests over the per-IP limit get 429 with a Retry-After header', async () => {
  for (let i = 0; i < 30; i++) {
    assert.equal((await call(moderateStar, { message: 'hello' })).status, 200)
  }
  const limited = await call(moderateStar, { message: 'hello' })
  assert.deepEqual([limited.status, limited.body], [429, { allowed: false, checked: false, error: 'rate_limited' }])
  assert.match(limited.headers['Retry-After'], /^\d+$/)

  // Creating stars has its own, lower limit.
  const statuses = []
  for (let i = 0; i < 21; i++) {
    statuses.push((await call(starRoute, { action: 'create', sessionSecret: SECRET, visitId: `visit-${i}`, x: 0.5, y: 0.5, color: '#00ffff' })).status)
  }
  assert.deepEqual([statuses.slice(0, 20).every(status => status === 200), statuses[20]], [true, 429])
})

test('a full sky is merged into mega stars before the next star is added', async () => {
  const stars = {}
  for (let i = 0; i < 250; i++) {
    stars[`star${i}`] = { x: (i % 25) / 25 + 0.01, y: Math.floor(i / 25) / 10 + 0.01, color: '#00ffff', message: 'gone after the merge', timestamp: i, sessionHash: 'h', visitId: `v${i}` }
  }
  // A lock left behind by a request that never finished is taken over once it is stale.
  database.seed({ stars, metadata: { totalStarsEver: 250, mergeLock: { token: 'abandoned', claimedAt: Date.now() - 60_000 } } })

  const { starKey } = await createStar()
  const merged = Object.entries(database.read('stars'))
  const megaStars = merged.filter(([, star]) => star.isMega).map(([, star]) => star)

  assert.equal(merged.length, megaStars.length + 1)
  assert.ok(megaStars.length > 0 && megaStars.length <= 10)
  assert.equal(megaStars.reduce((sum, star) => sum + star.mergedCount, 0), 250)
  assert.ok(megaStars.every(star => star.message === ''))
  assert.equal(database.read(`stars/${starKey}`).isMega, undefined)
  assert.deepEqual(database.read('metadata'), { totalStarsEver: 251, mergeCount: 1 })

  // Nobody can edit a mega star.
  const megaKey = merged.find(([, star]) => star.isMega)[0]
  const move = await call(starRoute, { action: 'update', starKey: megaKey, sessionSecret: SECRET, patch: { x: 0.5, y: 0.5 } })
  const caption = await call(starMessage, { starKey: megaKey, sessionSecret: SECRET, message: 'hello' })
  assert.deepEqual([move.status, caption.status], [403, 403])
})

test('mega stars stay inside the sky when stars sit on its far edges', () => {
  const corner = Array.from({ length: 12 }, () => ({ x: 1, y: 1, color: '#ff00ff', message: '' }))
  const megaStars = calculateMegaStarsFromBatch(corner, 0)

  assert.equal(megaStars.length, 1)
  assert.equal(megaStars[0].mergedCount, 12)
  assert.ok(megaStars[0].x < 1 && megaStars[0].y < 1)
})

test('a database failure is logged and reported as unavailable, not as a rejection', async (t) => {
  const { starKey } = await createStar()
  database.fail(true)
  const logged = t.mock.method(console, 'error', () => {})

  const create = await call(starRoute, { action: 'create', sessionSecret: SECRET, visitId: 'visit-2', x: 0.5, y: 0.5, color: '#00ffff' })
  const update = await call(starRoute, { action: 'update', starKey, sessionSecret: SECRET, patch: { x: 0.5, y: 0.5 } })
  const message = await call(starMessage, { starKey, sessionSecret: SECRET, message: 'hello' })
  const visit = await call(sketchVisit)

  assert.deepEqual([create.status, create.body], [503, { ok: false, error: 'firebase_unavailable' }])
  assert.deepEqual([update.status, update.body], [503, { ok: false, error: 'firebase_unavailable' }])
  assert.deepEqual([message.status, message.body], [503, { saved: false, allowed: false, checked: true, error: 'firebase_unavailable' }])
  assert.deepEqual([visit.status, visit.body], [503, { ok: false, error: 'firebase_unavailable' }])
  assert.equal(logged.mock.callCount(), 4)
})

test('the sketchbook counter increments and returns the total', async () => {
  assert.deepEqual((await call(sketchVisit)).body, { ok: true, count: 1 })
  assert.deepEqual((await call(sketchVisit)).body, { ok: true, count: 2 })
  assert.equal(database.read('metadata/sketchVisitors'), 2)
})
