import assert from 'node:assert/strict'
import test from 'node:test'
import { createQuads, fillSpaced, FONT } from '../../src/components/roles/worldkit/text.ts'

/** A stand-in canvas context that measures characters from a fixed table and records every character it fills. */
function recorder() {
  const widths = { M: 12, I: 4, X: 8, ' ': 6 }
  const filled = []
  return {
    filled,
    font: '',
    textBaseline: '',
    textAlign: '',
    measureText: (c) => ({ width: widths[c] }),
    fillText(c, x, y) {
      filled.push({ c, x, y })
    },
  }
}

const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`)

test('fillSpaced centres the spaced line on x by default, in the mono face at weight 600', () => {
  const g = recorder()
  fillSpaced(g, 'MIX', 100, 20, 10)
  assert.equal(g.font, `600 10px ${FONT.mono}`)
  assert.equal(g.textBaseline, 'middle')
  assert.deepEqual(g.filled.map(({ c, y }) => [c, y]), [['M', 20], ['I', 20], ['X', 20]])
  // Three widths of 12, 4, and 8, with 0.14 of the size between each pair.
  const gap = 10 * 0.14
  near(g.filled[1].x - g.filled[0].x, 12 + gap)
  near(g.filled[2].x - g.filled[1].x, 4 + gap)
  const start = g.filled[0].x
  const end = g.filled[2].x + 8
  near((start + end) / 2, 100)
})

test('fillSpaced with align left starts the line at x', () => {
  const g = recorder()
  fillSpaced(g, 'MI X', 48, 30, 20, { tracking: 0.1, weight: 500, family: 'serif', align: 'left' })
  assert.equal(g.font, '500 20px serif')
  const gap = 20 * 0.1
  const expected = [48]
  for (const width of [12, 4, 6]) expected.push(expected[expected.length - 1] + width + gap)
  g.filled.forEach(({ x }, i) => near(x, expected[i]))
})

test('fillSpaced with align right ends the line at x', () => {
  const g = recorder()
  fillSpaced(g, 'XIM', 90, 10, 10, { tracking: 0.08, align: 'right' })
  const gap = 10 * 0.08
  near(g.filled[2].x + 12, 90)
  near(g.filled[2].x - g.filled[1].x, 4 + gap)
  near(g.filled[1].x - g.filled[0].x, 8 + gap)
})

test('createQuads draws each quad as two triangles over its four corners, facing +z', () => {
  const quads = createQuads(2)
  const { geometry } = quads
  assert.deepEqual(Array.from(geometry.index.array), [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7])
  const normal = geometry.getAttribute('normal')
  for (let i = 0; i < normal.count; i++) assert.deepEqual([normal.getX(i), normal.getY(i), normal.getZ(i)], [0, 0, 1])
  assert.ok(Array.from(quads.color.array).every((value) => value === 1))

  // Corners run lower left, lower right, upper right, upper left, so (0, 1, 2) turns counter-clockwise seen from +z.
  quads.setRect(1, -1, -2, 3, 4, 0.5)
  quads.setUv(1, 0.25, 0.5, 0.75, 1)
  const position = geometry.getAttribute('position')
  const uv = geometry.getAttribute('uv')
  const corner = (k) => [position.getX(k), position.getY(k), position.getZ(k), uv.getX(k), uv.getY(k)]
  assert.deepEqual([4, 5, 6, 7].map(corner), [[-1, -2, 0.5, 0.25, 0.5], [3, -2, 0.5, 0.75, 0.5], [3, 4, 0.5, 0.75, 1], [-1, 4, 0.5, 0.25, 1]])
  assert.deepEqual([0, 1, 2, 3].map(corner), [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0]])
})
