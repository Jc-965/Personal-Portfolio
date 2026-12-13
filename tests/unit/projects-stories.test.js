import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { URL } from 'node:url'
import { CHAPTERS } from '../../src/content/chapters/index.ts'
import { TEARDOWNS } from '../../src/content/teardown/index.ts'

// Projects.tsx renders nothing for a project that has neither.
test('every portfolio project has a teardown or a chapter', async () => {
  const portfolio = JSON.parse(await readFile(new URL('../../src/content/portfolio.json', import.meta.url), 'utf8'))
  for (const { id } of portfolio.projects) {
    assert.ok(TEARDOWNS[id] ?? CHAPTERS[id], `${id} has no teardown or chapter`)
  }
})
