import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createStarStore,
  findStarPosition,
  insertStar,
  removeStarAt,
  replaceStarAt,
  replaceStarList,
} from '../../src/components/constellation/starStore.ts'

const star = (key, extra = {}) => ({ x: 0.5, y: 0.5, color: '#00ffff', message: '', timestamp: 0, ...(key ? { key } : {}), ...extra })

const assertIndexMatchesList = (store) => {
  const keyed = store.stars.filter(entry => entry.key)
  assert.equal(store.indexByKey.size, keyed.length)
  store.stars.forEach((entry, position) => {
    if (entry.key) assert.equal(store.indexByKey.get(entry.key), position)
  })
}

test('the key index follows inserts, replacements, and removals', () => {
  const store = createStarStore()
  insertStar(store, star('a'))
  insertStar(store, star(null))
  insertStar(store, star('b'))
  insertStar(store, star('c'))
  assertIndexMatchesList(store)

  const moved = star('b', { x: 0.9 })
  assert.equal(replaceStarAt(store, store.indexByKey.get('b'), moved).x, 0.5)
  assert.equal(store.stars[2], moved)
  assertIndexMatchesList(store)

  // Removing a star shifts every later position.
  assert.equal(removeStarAt(store, store.indexByKey.get('a')).key, 'a')
  assert.equal(store.indexByKey.has('a'), false)
  assert.equal(store.indexByKey.get('c'), 2)
  assertIndexMatchesList(store)

  replaceStarList(store, [star('z'), star('y')])
  assert.deepEqual([...store.indexByKey.keys()], ['z', 'y'])
  assert.equal(replaceStarAt(store, 5, star('q')), null)
  assert.equal(removeStarAt(store, 5), null)
  assertIndexMatchesList(store)
})

test('a mega star counts as every star merged into it', () => {
  const store = createStarStore()
  insertStar(store, star('a'))
  insertStar(store, star('m', { isMega: true, mergedCount: 240 }))
  assert.deepEqual([store.regularCount, store.totalCount], [1, 241])

  replaceStarAt(store, 1, star('m', { isMega: true, mergedCount: 250 }))
  assert.deepEqual([store.regularCount, store.totalCount], [1, 251])

  removeStarAt(store, 0)
  assert.deepEqual([store.regularCount, store.totalCount], [0, 250])

  replaceStarList(store, [star('b'), star('c'), star('n', { isMega: true })])
  assert.deepEqual([store.regularCount, store.totalCount], [2, 3])
})

test('only changes that can alter the message list mark it dirty', () => {
  const store = createStarStore()
  assert.equal(store.messagesDirty, true)
  store.messagesDirty = false

  insertStar(store, star('a'))
  replaceStarAt(store, 0, star('a', { x: 0.2 }))
  assert.equal(store.messagesDirty, false)

  replaceStarAt(store, 0, star('a', { message: 'hello' }))
  assert.equal(store.messagesDirty, true)
  store.messagesDirty = false

  insertStar(store, star('b'))
  removeStarAt(store, 1)
  assert.equal(store.messagesDirty, false)

  removeStarAt(store, 0)
  assert.equal(store.messagesDirty, true)
})

test('a star without a key is found by identity', () => {
  const store = createStarStore()
  const optimistic = star(null)
  insertStar(store, star('a'))
  insertStar(store, optimistic)

  assert.equal(findStarPosition(store, optimistic), 1)
  assert.equal(findStarPosition(store, star('a')), 0)
  assert.equal(findStarPosition(store, star(null)), -1)
  assert.equal(findStarPosition(store, star('missing')), -1)
})
