import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { placesFrom, search } from '../../src/components/goto/places.ts'
import { JOURNEYS, ROLE_JOURNEYS } from '../../src/components/stage/route.ts'

const places = placesFrom(JSON.parse(readFileSync(new URL('../../src/content/portfolio.json', import.meta.url), 'utf8')))
const ids = (query) => search(places, query).map(({ id }) => id)

test('every journey page can be reached from the prompt', () => {
  const journeys = places.flatMap(({ target }) => (target.kind === 'journey' ? [target.id] : []))
  assert.deepEqual(journeys.sort(), [...JOURNEYS, ...ROLE_JOURNEYS].sort())
})

test('an empty query lists every place in page order', () => {
  assert.deepEqual(ids('  '), places.map(({ id }) => id))
})

test('a name that starts with the query ranks above a match in the details', () => {
  assert.equal(ids('park')[0], 'parkiwell')
  assert.equal(ids('softcom')[0], 'softcom')
})

test('a technology finds the work that used it', () => {
  const found = ids('flutter')
  assert.ok(found.includes('sorcea') && found.includes('parkiwell'))
})

test('every word must match', () => {
  assert.deepEqual(ids('sorcea flutter'), ['sorcea'])
  assert.deepEqual(ids('sorcea zzz'), [])
})
