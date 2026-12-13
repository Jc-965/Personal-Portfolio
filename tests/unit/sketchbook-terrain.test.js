import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import {
  TERRAIN_HALF_SIZE,
  cnoise,
  getTerrainHeight,
  getTerrainSample,
  remapNoise,
} from '../../src/components/SketchbookTerrain/terrainField.ts'
import {
  DEFORM_ENCODE_SCALE,
  DEFORM_SIZE,
  DEFORM_WORLD_STRENGTH,
  applyBrush,
  createBaseHeights,
  createDeformationGrid,
  createDeformationPixels,
  decayDeformation,
  encodeDeformation,
  sampleDeformation,
} from '../../src/components/SketchbookTerrain/terrainDeformation.ts'
import { createPlacements, placementRandom } from '../../src/components/SketchbookTerrain/placement.ts'
import { seededRandom } from '../../src/components/SketchbookTerrain/seededRandom.ts'
import {
  DEFAULT_PERCH_INDEX,
  RESOLVED_EXPLORE_PERCHES,
  getRecommendedCaptureView,
} from '../../src/components/SketchbookTerrain/scenicViews.ts'

const near = (actual, expected, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`)

// The vertex shader draws the same field, so these heights also pin what the GPU renders.
test('terrain heights match the recorded field', () => {
  near(getTerrainHeight(0, 0), -5.623804237403804)
  near(getTerrainHeight(12.5, -7.25), 1.4708876707865708)
  near(getTerrainHeight(-30, 41), 11.731582106664245)
  near(getTerrainHeight(-61.9, -3.3), 13.261266924517049)
})

test('terrain samples agree with the height and keep their masks in 0 to 1', () => {
  for (let x = -60; x <= 60; x += 7.5) {
    for (let z = -60; z <= 60; z += 7.5) {
      const sample = getTerrainSample(x, z)
      assert.equal(sample.height, getTerrainHeight(x, z))
      for (const mask of ['moisture', 'drainage', 'meadow', 'slope', 'rocky', 'forest']) {
        assert.ok(sample[mask] >= 0 && sample[mask] <= 1, `${mask} at (${x}, ${z}) is ${sample[mask]}`)
      }
    }
  }
})

test('Perlin noise is zero on the lattice and stays near [-1, 1]', () => {
  assert.equal(cnoise(0, 0), 0)
  assert.equal(cnoise(3, -7), 0)
  for (let i = 0; i < 2000; i++) {
    const value = cnoise(i * 0.137, i * -0.291)
    assert.ok(Math.abs(value) < 1.2, `cnoise returned ${value}`)
  }
  assert.equal(remapNoise(-1), 0)
  assert.equal(remapNoise(1), 1)
})

// A stamp at uv (0.5, 0.5) is centred on this cell.
const CENTRE = 63
const cell = (px, py) => py * DEFORM_SIZE + px

test('raise adds its full strength at the brush centre and nothing past its radius', () => {
  const data = createDeformationGrid()
  const scratch = createDeformationGrid()
  const base = createBaseHeights()
  applyBrush(data, scratch, base, 0.5, 0.5, 'raise', 1)
  near(data[cell(CENTRE, CENTRE)], 0.06, 1e-7)
  assert.ok(data[cell(CENTRE + 6, CENTRE)] > 0)
  assert.ok(data[cell(CENTRE + 6, CENTRE)] < data[cell(CENTRE, CENTRE)])
  assert.equal(data[cell(CENTRE + 13, CENTRE)], 0)

  applyBrush(data, scratch, base, 0.5, 0.5, 'lower', 1)
  near(data[cell(CENTRE, CENTRE)], 0, 1e-7)
})

test('a stamp reads the grid as it was, whatever the scratch buffer held', () => {
  const base = createBaseHeights()
  const clean = createDeformationGrid()
  const dirty = createDeformationGrid()
  const dirtyScratch = createDeformationGrid().fill(3)
  applyBrush(clean, createDeformationGrid(), base, 0.4, 0.6, 'smooth', 1)
  applyBrush(dirty, dirtyScratch, base, 0.4, 0.6, 'smooth', 1)
  assert.deepEqual(dirty, clean)
})

test('flatten pulls the surface toward the height under the brush centre', () => {
  const data = createDeformationGrid()
  const scratch = createDeformationGrid()
  const base = createBaseHeights()
  const worldHeight = (index) => base[index] + data[index] * DEFORM_WORLD_STRENGTH
  const target = worldHeight(cell(CENTRE, CENTRE))
  const probe = cell(CENTRE + 4, CENTRE + 3)
  const before = Math.abs(worldHeight(probe) - target)
  for (let i = 0; i < 30; i++) applyBrush(data, scratch, base, 0.5, 0.5, 'flatten', 1)
  assert.ok(before > 0.1, 'the probe cell starts at a different height')
  assert.ok(Math.abs(worldHeight(probe) - target) < before * 0.05)
})

test('smooth lowers a spike', () => {
  const data = createDeformationGrid()
  data[cell(CENTRE, CENTRE)] = 4
  applyBrush(data, createDeformationGrid(), createBaseHeights(), 0.5, 0.5, 'smooth', 1)
  assert.ok(data[cell(CENTRE, CENTRE)] < 4)
  assert.ok(data[cell(CENTRE + 1, CENTRE)] > 0)
})

test('decay shrinks values, clears invisible ones, and reports whether any are left', () => {
  const data = createDeformationGrid()
  data[0] = 1
  data[1] = -2
  data[2] = 0.0005
  assert.equal(decayDeformation(data, 1), true)
  near(data[0], 0.99, 1e-7)
  near(data[1], -1.98, 1e-7)
  assert.equal(data[2], 0)

  const tiny = createDeformationGrid()
  tiny[5] = 0.0009
  assert.equal(decayDeformation(tiny, 1), false)
  assert.equal(tiny[5], 0)
})

test('the texture stores zero at byte 128 and clamps beyond about 10 units', () => {
  const data = createDeformationGrid()
  data[1] = 1
  data[2] = -1
  data[3] = 20
  data[4] = -20
  const pixels = createDeformationPixels()
  encodeDeformation(data, pixels)
  assert.equal(pixels[0], 128)
  assert.equal(pixels[1], Math.floor(DEFORM_ENCODE_SCALE + 128))
  assert.equal(pixels[2], Math.floor(128 - DEFORM_ENCODE_SCALE))
  assert.equal(pixels[3], 255)
  assert.equal(pixels[4], 0)
})

test('sampling a world point reads the cell a stamp at the same uv wrote', () => {
  const data = createDeformationGrid()
  applyBrush(data, createDeformationGrid(), createBaseHeights(), 0.5, 0.5, 'raise', 1)
  // uv (0.5, 0.5) is the centre of the terrain, world (0, 0).
  near(sampleDeformation(data, 0, 0), data[cell(CENTRE, CENTRE)] * DEFORM_WORLD_STRENGTH, 1e-6)
  assert.equal(sampleDeformation(data, TERRAIN_HALF_SIZE + 1, 0), 0)
  assert.equal(sampleDeformation(data, 0, -TERRAIN_HALF_SIZE - 1), 0)
})

test('the placement generator is the Lehmer sequence', () => {
  const rand = placementRandom(1)
  assert.equal(rand(), 16807 / 0x7fffffff)
  assert.equal(rand(), (16807 * 16807) % 2147483647 / 0x7fffffff)
  const again = placementRandom(1234)
  const values = Array.from({ length: 1000 }, again)
  assert.ok(values.every(value => value > 0 && value < 1))
  assert.deepEqual(Array.from({ length: 1000 }, placementRandom(1234)), values)
})

test('placements are repeatable, spaced, filtered, and inside their area', () => {
  const options = {
    count: 40,
    rangeX: 80,
    rangeZ: 60,
    minDist: 5,
    seed: 4242,
    filter: sample => sample.height > 0,
  }
  const first = createPlacements(options)
  const second = createPlacements(options)
  assert.deepEqual(first, second)
  assert.ok(first.length > 0 && first.length <= options.count)
  for (const [i, item] of first.entries()) {
    assert.ok(Math.abs(item.position.x) <= 40 && Math.abs(item.position.z) <= 30)
    assert.ok(item.sample.height > 0)
    assert.equal(item.position.y, item.sample.height)
    assert.ok(item.scale >= 0.85 && item.scale <= 1.45)
    for (const other of first.slice(i + 1)) {
      assert.ok(Math.hypot(item.position.x - other.position.x, item.position.z - other.position.z) >= options.minDist)
    }
  }
})

test('the seeded generator repeats for a seed and stays in [0, 1)', () => {
  const values = Array.from({ length: 1000 }, seededRandom(82917))
  assert.deepEqual(Array.from({ length: 1000 }, seededRandom(82917)), values)
  assert.ok(values.every(value => value >= 0 && value < 1))
  assert.notDeepEqual(Array.from({ length: 10 }, seededRandom(1)), values.slice(0, 10))
})

test('explore starts at the perch with the best view', () => {
  const best = Math.max(...RESOLVED_EXPLORE_PERCHES.map(perch => perch.scenicScore))
  assert.equal(RESOLVED_EXPLORE_PERCHES[DEFAULT_PERCH_INDEX].scenicScore, best)
})

test('the recommended photo camera stands above the terrain and looks at another point', () => {
  const camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 320)
  camera.position.set(0, 18, 30)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld()
  const subjects = [new THREE.Vector3(10, getTerrainHeight(10, 4), 4)]
  const view = getRecommendedCaptureView(camera, subjects, getTerrainHeight)
  assert.ok(Math.abs(view.position.x) <= TERRAIN_HALF_SIZE && Math.abs(view.position.z) <= TERRAIN_HALF_SIZE)
  assert.ok(view.position.y > getTerrainHeight(view.position.x, view.position.z))
  assert.ok(view.position.distanceTo(view.lookAt) > 1)
  assert.deepEqual(getRecommendedCaptureView(camera, subjects, getTerrainHeight), view)
})
