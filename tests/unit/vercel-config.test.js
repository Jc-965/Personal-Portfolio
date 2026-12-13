import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { JOURNEYS, ROLE_JOURNEYS } from '../../src/components/stage/route.ts'

// vite preview serves the app for any unknown path, so only these checks catch a journey page that
// vercel.json does not route in production.
const vercel = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'))
const journeyIds = [...JOURNEYS, ...ROLE_JOURNEYS].sort()
const idsIn = (source) => source.match(/^\/:chapter\(([^)]+)\)\/?$/)?.[1].split('|').sort()

test('vercel.json serves the app for a direct load of every journey page', () => {
  const rewrites = vercel.rewrites.filter(({ destination }) => destination === '/index.html')
  assert.deepEqual(rewrites.map(({ source }) => idsIn(source)), [journeyIds])
})

test('vercel.json redirects every journey path with a trailing slash to the path without it', () => {
  const redirects = vercel.redirects.filter(({ source }) => source.startsWith('/:chapter('))
  assert.deepEqual(redirects.map(({ source }) => idsIn(source)), [journeyIds])
  for (const { destination } of redirects) assert.equal(destination, '/:chapter')
})
