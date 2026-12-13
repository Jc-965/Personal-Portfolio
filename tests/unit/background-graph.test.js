import assert from 'node:assert/strict'
import test from 'node:test'
import { buildGraph } from '../../src/components/background/graph.ts'

const WIDE = { isTouch: false, isCompact: false, isPhone: false, isLowPower: false, dpr: 2, targetFps: 60 }
const NARROW = { ...WIDE, isCompact: true }
const PHONE = { isTouch: true, isCompact: true, isPhone: true, isLowPower: false, dpr: 1.28, targetFps: 56 }

// A fixed sequence in place of Math.random, so a failure names a layout that can be built again.
function withSeed(seed, run) {
  const random = Math.random
  let state = seed >>> 0
  Math.random = () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  try {
    return run()
  } finally {
    Math.random = random
  }
}

const LAYOUTS = [
  ['wide', WIDE, 1440, 900],
  ['wide and short', WIDE, 1024, 400],
  ['ultrawide', WIDE, 3440, 1440],
  ['narrow window', NARROW, 700, 900],
  ['narrow and short window', NARROW, 400, 300],
  ['phone', PHONE, 390, 844],
  ['small phone', PHONE, 320, 568],
]

test('every edge joins two different nodes and no pair is linked twice', () => {
  for (const [name, profile, width, height] of LAYOUTS) {
    for (let seed = 1; seed <= 25; seed++) {
      const { nodes, edges } = withSeed(seed, () => buildGraph(width, height, profile))
      const label = `${name}, seed ${seed}`
      nodes.forEach((node, index) => assert.equal(node.id, index, label))
      const pairs = new Set()
      for (const [a, b] of edges) {
        assert.ok(Number.isInteger(a) && Number.isInteger(b) && a >= 0 && b >= 0 && a < nodes.length && b < nodes.length, `${label}: edge ${a}-${b} of ${nodes.length} nodes`)
        assert.notEqual(a, b, label)
        const pair = a < b ? `${a}-${b}` : `${b}-${a}`
        assert.ok(!pairs.has(pair), `${label}: ${pair} repeats`)
        pairs.add(pair)
      }
    }
  }
})

test('the whole graph is one connected piece', () => {
  for (const [name, profile, width, height] of LAYOUTS) {
    for (let seed = 1; seed <= 25; seed++) {
      const { nodes, edges } = withSeed(seed, () => buildGraph(width, height, profile))
      const neighbours = nodes.map(() => [])
      for (const [a, b] of edges) {
        neighbours[a].push(b)
        neighbours[b].push(a)
      }
      const reached = new Set([0])
      const queue = [0]
      while (queue.length > 0) {
        for (const next of neighbours[queue.pop()]) {
          if (reached.has(next)) continue
          reached.add(next)
          queue.push(next)
        }
      }
      assert.equal(reached.size, nodes.length, `${name}, seed ${seed}`)
    }
  }
})

test('nodes start at rest on their anchors', () => {
  const { nodes } = withSeed(3, () => buildGraph(1440, 900, WIDE))
  assert.ok(nodes.length >= 6 * 14, `expected at least six columns of fourteen, got ${nodes.length}`)
  for (const node of nodes) {
    assert.deepEqual([node.x, node.y, node.baseX, node.baseY], [node.anchorX, node.anchorY, node.anchorX, node.anchorY])
    assert.deepEqual([node.vx, node.vy, node.halo], [0, 0, 0])
    assert.ok(node.anchorX >= 32 && node.anchorX <= 1440 - 32)
  }
})

test('a phone graph reaches the lower part of the screen', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const { nodes } = withSeed(seed, () => buildGraph(390, 844, PHONE))
    const lowest = Math.max(...nodes.map((node) => node.y))
    assert.ok(lowest >= 844 * 0.86, `seed ${seed}: lowest node at ${lowest}`)
  }
})

// A tail node is clamped to 34px above the bottom edge, which is above the tail's target line on a viewport
// shorter than 340px. A phone in landscape is that short.
test('a short landscape phone still gets a finite graph', () => {
  for (const [width, height] of [[568, 320], [667, 331], [640, 300], [740, 339], [640, 0]]) {
    for (let seed = 1; seed <= 40; seed++) {
      const { nodes } = withSeed(seed, () => buildGraph(width, height, PHONE))
      assert.ok(nodes.length >= 36 && nodes.length < 120, `${width}x${height}, seed ${seed}: ${nodes.length} nodes`)
    }
  }
})
