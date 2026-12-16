import assert from 'node:assert/strict'
import test from 'node:test'
import { gateway, project, gridFor, sceneProgress, arrivalProgress, flightProgress, inkScale, glyphIndex, smoothstep, cameraAt, groundHeight, pineSpot, pineCell, CAMERA, GLYPH_RAMP, ATLAS_GLYPHS, PINE_CELLS, PINE_SIZE } from '../../src/components/hero/world.ts'

test('the flight keeps its speed across the handoff and stays reversible', () => {
  for (const pinned of [1.05, 1.4]) {
    const at = y => flightProgress(Math.min(1, y / pinned), Math.max(0, y - pinned), pinned)
    const step = .00001
    const before = (at(pinned) - at(pinned - step)) / step
    const after = (at(pinned + step) - at(pinned)) / step
    assert.ok(Math.abs(before - after) < .0001)
    assert.equal(at(0), 0)
    assert.ok(Math.abs(at(1 + pinned) - 1) < 1e-9)
    for (let i = 1; i <= 100; i++) assert.ok(at(i / 100 * (pinned + 1)) > at((i - 1) / 100 * (pinned + 1)))
  }
})

test('the arch centres before its rim reaches the edges of the screen', () => {
  const aspect = 1.6
  const { x, y, z } = gateway(aspect, false)
  const centre = progress => project([x, y, z], progress, aspect)
  assert.ok(centre(.4).x < centre(0).x)
  assert.ok(Math.abs(centre(.65).x - .5) < .01)
  assert.ok(Math.abs(centre(.65).y - .5) < .01)
})

test('the approach starts gently and the arch never drifts away from the centre', () => {
  for (const aspect of [390 / 844, 1440 / 900]) {
    const narrow = aspect < .82
    const { x, y, z } = gateway(aspect, narrow)
    const centre = t => project([x, y, z], flightProgress(t, 0, narrow ? 1.05 : 1.4), aspect, narrow)
    let last = centre(0)
    for (let i = 1; i <= 100; i++) {
      const next = centre(i / 100)
      assert.ok(next.depth < last.depth)
      assert.ok(Math.abs(next.x - .5) <= Math.abs(last.x - .5) + 1e-9)
      assert.ok(Math.abs(next.y - .5) <= Math.abs(last.y - .5) + 1e-9)
      last = next
    }
  }
})

test('retina canvases budget their final ink pass without upscaling low density screens', () => {
  assert.equal(inkScale(1280, 800, 1), 1)
  assert.equal(inkScale(390, 844, 3), 2.5)
  const scale = inkScale(1440, 900, 2)
  assert.ok(scale > 1.5 && 1440 * 900 * scale ** 2 <= 3_200_001)
})

test('the outer arch fits beside the name or above it in portrait', () => {
  for (const aspect of [320 / 568, 390 / 844, 768 / 1024, .82, 1, 1440 / 900, 3440 / 1440]) {
    const narrow = aspect < .82
    const { x, y, z, scale } = gateway(aspect, narrow)
    const radius = 6.1 * scale
    const screen = (dx, dy) => project([x + dx, y + dy, z], 0, aspect, narrow)
    assert.ok(screen(radius, 0).x < 1)
    assert.ok(screen(0, radius).y > .08)
    if (narrow) {
      assert.equal(screen(0, 0).x, .5)
      assert.ok(screen(0, -radius).y < .5)
    } else {
      assert.ok(screen(-radius, 0).x > .525)
    }
  }
})

test('gridFor fits whole cells inside the viewport and centres the leftover', () => {
  const grid = gridFor(1440, 900, 7.2, 14)
  assert.equal(grid.cols, 200)
  assert.equal(grid.rows, 64)
  assert.ok(Math.abs(grid.offsetX - 0) < 1e-9)
  assert.ok(Math.abs(grid.offsetY - 2) < 1e-9)
})

test('gridFor never returns fewer than one cell', () => {
  const grid = gridFor(3, 2, 7.2, 14)
  assert.equal(grid.cols, 1)
  assert.equal(grid.rows, 1)
})

test('the gateway camera has a reversible normalized track and clamps at its ends', () => {
  assert.equal(sceneProgress(-100, 2400, 1000), 0)
  assert.equal(sceneProgress(700, 2400, 1000), 0.5)
  assert.equal(sceneProgress(1400, 2400, 1000), 1)
  assert.equal(sceneProgress(2800, 2400, 1000), 1)
  assert.equal(sceneProgress(350, 2400, 1000), 0.25)
})

test('the background handoff starts when Journey enters and ends when it reaches the top', () => {
  assert.equal(arrivalProgress(1300, 2400, 1000), 0)
  assert.equal(arrivalProgress(1400, 2400, 1000), 0)
  assert.equal(arrivalProgress(1900, 2400, 1000), 0.5)
  assert.equal(arrivalProgress(2400, 2400, 1000), 1)
  assert.equal(arrivalProgress(5000, 2400, 1000), 1)
})

test('zero scroll space cannot produce NaN or move the camera before the page is scrolled', () => {
  assert.equal(sceneProgress(0, 900, 900), 0)
  assert.equal(sceneProgress(100, 900, 900), 1)
  assert.equal(arrivalProgress(0, 0, 0), 0)
})

// The hero's fades and project() use this curve, and the scene shader eases the camera with the same formula.
test('smoothstep clamps its input and follows the GLSL smoothstep curve', () => {
  assert.equal(smoothstep(-1), 0)
  assert.equal(smoothstep(0), 0)
  assert.equal(smoothstep(0.25), 0.15625)
  assert.equal(smoothstep(0.5), 0.5)
  assert.equal(smoothstep(1), 1)
  assert.equal(smoothstep(2), 1)
})

test('glyphIndex maps darkness to the empty glyph and full brightness to the last glyph', () => {
  const last = GLYPH_RAMP.length - 1
  assert.equal(glyphIndex(0), 0)
  assert.equal(glyphIndex(-1), 0)
  assert.equal(glyphIndex(1), last)
  assert.equal(glyphIndex(2), last)
  assert.ok(glyphIndex(0.5) > 0 && glyphIndex(0.5) < last)
})

test('every mark of the pine has an atlas cell after the ramp', () => {
  assert.equal(ATLAS_GLYPHS.indexOf(GLYPH_RAMP), 0)
  assert.equal(PINE_CELLS.length, PINE_SIZE.cols * PINE_SIZE.rows)
  // The scene shader centres the sprite on its trunk.
  assert.equal(PINE_SIZE.cols % 2, 1)
  for (const cell of PINE_CELLS) assert.ok(cell === 0 || (cell >= GLYPH_RAMP.length && cell < ATLAS_GLYPHS.length))
  assert.equal(ATLAS_GLYPHS[PINE_CELLS[(PINE_SIZE.cols - 1) / 2]], '|')
})

test('the ground is flat along the flight corridor and stays inside the bounds the scene shader assumes', () => {
  assert.equal(groundHeight(4, -3), -2.3)
  assert.equal(groundHeight(4, 30), -2.3)
  for (let x = -30; x <= 45; x += 2.5) {
    for (let z = -12; z <= 60; z += 2.5) {
      const y = groundHeight(x, z)
      assert.ok(y >= -4.9 && y <= 2.3)
    }
  }
})

test('the pine stands on the opening screen, clear of the arch and the flight line, on every layout', () => {
  for (const [width, height] of [[1920, 1080], [1440, 900], [1024, 768], [2560, 1080], [1000, 1000], [844, 390], [390, 844], [320, 568], [768, 1024]]) {
    const aspect = width / height
    const narrow = aspect < .82
    const grid = width < 768 || height < 520 ? gridFor(width, height, 3.3, 6.5) : gridFor(width, height, 4.8, 10)
    const gate = gateway(aspect, narrow)
    const spot = pineSpot(aspect, narrow)
    assert.equal(spot[1], groundHeight(spot[0], spot[2]))
    assert.ok(Math.abs(spot[0] - gate.x) > 3)
    // The whole sprite is on the grid, with room left for the pointer's pan.
    const foot = pineCell(spot, cameraAt(0, gate, narrow), 0, 0, grid)
    assert.ok(foot.col - 1 >= 4 && foot.col + 1 < grid.cols - 4)
    assert.ok(foot.row >= 4 && foot.row + PINE_SIZE.rows < grid.rows - 4)
    // Its distance from the arch's centre is more than the outer rim's radius. Both are in screen units.
    const at = project(spot, 0, aspect, narrow)
    const centre = project([gate.x, gate.y, gate.z], 0, aspect, narrow)
    const rim = CAMERA.focal * 5.92 * gate.scale / (gate.z - CAMERA.startZ)
    assert.ok(2 * Math.hypot((at.x - centre.x) * aspect, at.y - centre.y) > rim * 1.15)
  }
})

test('the pine stays on the grid through the first fifth of the flight and ends behind the camera', () => {
  for (const [width, height] of [[1440, 900], [1024, 768], [390, 844], [768, 1024]]) {
    const aspect = width / height
    const narrow = aspect < .82
    const grid = width < 768 ? gridFor(width, height, 3.3, 6.5) : gridFor(width, height, 4.8, 10)
    const gate = gateway(aspect, narrow)
    const spot = pineSpot(aspect, narrow)
    for (const progress of [.05, .1, .15, .2]) {
      const foot = pineCell(spot, cameraAt(progress, gate, narrow), 0, 0, grid)
      assert.ok(foot.col - 1 >= 0 && foot.col + 1 < grid.cols)
      assert.ok(foot.row >= 0 && foot.row + PINE_SIZE.rows <= grid.rows)
    }
    assert.equal(pineCell(spot, cameraAt(1, gate, narrow), 0, 0, grid), null)
  }
})
