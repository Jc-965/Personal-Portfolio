import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { placeAnimals } from '../../src/components/SketchbookTerrain/animals/animalPlacement.ts'
import { atmosphereFor } from '../../src/components/SketchbookTerrain/atmosphere.ts'
import {
  activeWorld,
  groundHeight,
  outerOcclusion,
  outerTerrain,
  prepareTerrain,
  terrainGrid,
  terrainShade,
  worldLayout,
} from '../../src/components/SketchbookTerrain/terrainCache.ts'
import { hitTerrain } from '../../src/components/SketchbookTerrain/terrainRay.ts'
import {
  DEFAULT_SURVEY_ZOOM,
  EXPLORE_EYE_HEIGHT,
  EXPLORE_PERCHES,
  SURVEY_VIEWS,
  createExploreState,
  SURVEY_ZOOM_MIN,
  SURVEY_ZOOM_MAX,
  wheelZoom,
} from '../../src/components/SketchbookTerrain/sketchbookCamera.ts'
import {
  TERRAIN_HALF_SIZE,
  TERRAIN_SEGMENTS,
  TERRAIN_WORLD_SIZE,
  FAR_TREE_LIMIT,
  OUTER_REACH,
  RING_DISTANCES,
  RING_STEP,
  BAND_RINGS,
  WALK_HALF_SIZE,
  bakeShade,
  bakeTerrain,
  outerHeight,
  terrainSlopes,
  sampleGrid,
  cnoise,
  getTerrainHeight,
  getTerrainSample,
  remapNoise,
} from '../../src/components/SketchbookTerrain/terrainField.ts'
import {
  DEFORM_SIZE,
  RIDGE_Z,
  ridgeOffset,
  summitY,
  DEFORM_WORLD_STRENGTH,
  applyBrush,
  createBaseHeights,
  createDeformationGrid,
  decayDeformation,
  sampleDeformation,
} from '../../src/components/SketchbookTerrain/terrainDeformation.ts'
import { canopyShade, createPlacements, placePines, placementRandom } from '../../src/components/SketchbookTerrain/placement.ts'
import { seededRandom } from '../../src/components/SketchbookTerrain/seededRandom.ts'
import {
  getRecommendedCaptureView,
} from '../../src/components/SketchbookTerrain/scenicViews.ts'
import { footings, perchOf } from '../../src/components/SketchbookTerrain/worldLayout.ts'
import { WATER_LEVEL } from '../../src/components/SketchbookTerrain/worlds.ts'

const near = (actual, expected, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`)

const SIZE = TERRAIN_SEGMENTS + 1
const STEP = TERRAIN_WORLD_SIZE / TERRAIN_SEGMENTS
// One world of each kind, plus a second lake so two seeds of a kind are compared.
const WORLDS_TO_CHECK = [{ kind: 0, seed: 0 }, { kind: 0, seed: 4242 }, { kind: 1, seed: 4242 }, { kind: 2, seed: 4242 }]

// This test runs first, while no world is prepared.
test('the camera lists hold the fixed layout until a world is prepared', () => {
  assert.equal(terrainGrid(), undefined)
  assert.equal(terrainShade(), undefined)
  assert.equal(outerTerrain(), undefined)
  assert.deepEqual(activeWorld(), { kind: 0, seed: 0 })
  assert.deepEqual(EXPLORE_PERCHES.map(perch => perch.label), ['fern trail', 'water edge', 'stone rise', 'sun pocket'])
  assert.deepEqual(EXPLORE_PERCHES[0], { label: 'fern trail', x: -23, z: 21, heading: 47, tilt: -6 })
  assert.deepEqual(SURVEY_VIEWS.map(view => view.name), ['tree line', 'ridge table', 'creek bend', 'overview'])
  assert.deepEqual(worldLayout().perches, EXPLORE_PERCHES)
  assert.deepEqual(worldLayout().sites, [])
  assert.equal(worldLayout().scenic.length, 3)
  assert.equal(worldLayout().water, null)
})

test('fractional trackpad deltas add up by distance and reverse cleanly', () => {
  const start = DEFAULT_SURVEY_ZOOM
  let zoom = start
  for (let i = 0; i < 200; i++) zoom = wheelZoom(zoom, -.5, 0, false)
  near(zoom, wheelZoom(start, -100, 0, false))
  for (let i = 0; i < 100; i++) zoom = wheelZoom(zoom, 1, 0, false)
  near(zoom, start)
  near(wheelZoom(start, -3, 1, false), wheelZoom(start, -48, 0, false))
  near(wheelZoom(start, 0, 0, true), start)
  near(wheelZoom(wheelZoom(start, -6, 0, true), 6, 0, true), start)
  assert.equal(wheelZoom(SURVEY_ZOOM_MAX, -80, 0, true), SURVEY_ZOOM_MAX)
  assert.equal(wheelZoom(SURVEY_ZOOM_MIN, 100, 0, false), SURVEY_ZOOM_MIN)
})

test('a tilted plane has the same lighting slope through the interior and at the borders', () => {
  const size = TERRAIN_SEGMENTS + 1
  const step = TERRAIN_WORLD_SIZE / TERRAIN_SEGMENTS
  const field = new Float32Array(4 * size * size)
  for (let i = 0; i < size * size; i++) {
    field[4 * i] = ((i % size) * 1.2 - Math.floor(i / size) * .75) * step
  }
  const slopes = terrainSlopes(field)
  for (const i of [0, size - 1, size * 30 + 14, size * size - 1]) {
    near(slopes[2 * i], 1.2, 3e-5)
    near(slopes[2 * i + 1], -.75, 3e-5)
  }
})

test('pine shadows fall away from the sun and stop at the edge of the terrain', () => {
  const half = TERRAIN_HALF_SIZE
  const tree = x => ({ position: new THREE.Vector3(x, 0, 0), scale: 1 })
  const shade = canopyShade([tree(0), tree(-half)], 2 * half)
  const at = (x, z) => shade[(z + half) * (2 * half + 1) + x + half]
  assert.equal(at(0, 0), 1)
  assert.ok(at(-2, 2) > .8)
  assert.equal(at(2, -2), 0)
  assert.equal(at(-half, 0), 1)
  assert.equal(at(half - 1, 1), 0)
  assert.ok(shade.every(value => value >= 0 && value <= 1))
})

test('the baked landscape matches the procedural field and the diagonal of each rendered cell', () => {
  const grid = bakeTerrain()
  const step = TERRAIN_WORLD_SIZE / TERRAIN_SEGMENTS
  near(sampleGrid(grid, 0, 0), getTerrainHeight(0, 0), 1e-5)
  near(sampleGrid(grid, -TERRAIN_HALF_SIZE, TERRAIN_HALF_SIZE), getTerrainHeight(-TERRAIN_HALF_SIZE, TERRAIN_HALF_SIZE), 1e-5)
  const left = getTerrainHeight(0, step)
  const right = getTerrainHeight(step, 0)
  near(sampleGrid(grid, step / 2, step / 2), (left + right) / 2, 1e-5)
  near(sampleGrid(grid, step * .75, step * .75), .25 * (left + right) + .5 * getTerrainHeight(step, step), 1e-5)
  near(sampleGrid(grid, 0, 0, 1), getTerrainSample(0, 0).moisture, 1e-5)
})

test('sculpting and animal drops intersect the edited ground and ignore the sky', () => {
  const ray = new THREE.Ray(new THREE.Vector3(1, 9, -2), new THREE.Vector3(0, -1, 0))
  const hit = new THREE.Vector3()
  assert.equal(hitTerrain(ray, (x, z) => x - z + 2, hit), true)
  near(hit.y, 5, .01)
  ray.direction.y = 1
  assert.equal(hitTerrain(ray, () => 0, hit), false)
  ray.direction.y = -1
  ray.origin.x = TERRAIN_HALF_SIZE + 1
  assert.equal(hitTerrain(ray, () => 0, hit), false)
})

// Without a grid the field is Cedar Lake with seed 0. The first two points are on the lake bed and the other two
// are on land. The worker samples the same function, so these heights also pin what the GPU renders.
test('terrain heights match the recorded field', () => {
  near(getTerrainHeight(0, 0), -4.3384887267311525)
  near(getTerrainHeight(12.5, -7.25), -2.251970120673121)
  near(getTerrainHeight(-30, 41), 0.15901364739514035)
  near(getTerrainHeight(-61.9, -3.3), 1.1051667929084592)
})

test('a bake without a world is Cedar Lake with seed 0, and every seed bakes its own repeatable land', () => {
  assert.deepEqual(bakeTerrain(), bakeTerrain({ kind: 0, seed: 0 }))
  for (const kind of [0, 1, 2]) {
    const first = bakeTerrain({ kind, seed: 5 })
    assert.deepEqual(bakeTerrain({ kind, seed: 5 }), first)
    assert.notDeepEqual(bakeTerrain({ kind, seed: 6 }), first)
  }
})

test('every kind keeps its share of water and of gentle walkable land across seeds', () => {
  const waterShare = [[7, 16], [4, 10], [8, 16]]
  for (const kind of [0, 1, 2]) {
    for (const seed of [1, 77, 4242, 31337, 90210]) {
      const grid = bakeTerrain({ kind, seed })
      const slopes = terrainSlopes(grid)
      let water = 0
      let walkable = 0
      for (let i = 0; i < SIZE * SIZE; i++) {
        const height = grid[i * 4]
        assert.ok(height > -7 && height < 32, `kind ${kind} seed ${seed} has a height of ${height}`)
        for (const channel of [1, 2, 3]) assert.ok(grid[i * 4 + channel] >= 0 && grid[i * 4 + channel] <= 1)
        if (height < WATER_LEVEL) water++
        else if (height >= -.3 && height <= 9 && Math.hypot(slopes[i * 2], slopes[i * 2 + 1]) < .5) walkable++
      }
      const wet = water / (SIZE * SIZE) * 100
      const [least, most] = waterShare[kind]
      assert.ok(wet >= least && wet <= most, `kind ${kind} seed ${seed} is ${wet.toFixed(1)}% water`)
      assert.ok(walkable / (SIZE * SIZE) >= .45, `kind ${kind} seed ${seed} is ${(walkable / SIZE / SIZE * 100).toFixed(1)}% walkable`)
    }
  }
})

// A cell that lies flat on the water level has the same depth as the water sheet and flickers against it. These
// lakes have an island or a peninsula that a stream crosses, which is where such cells used to form.
test('no cell of the baked land lies flat on the water level', () => {
  for (const seed of [7, 4242, 31337, 90210]) {
    const grid = bakeTerrain({ kind: 0, seed })
    const level = vertex => Math.abs(grid[vertex * 4] - WATER_LEVEL) < .02
    for (let row = 0; row < TERRAIN_SEGMENTS; row++) {
      for (let col = 0; col < TERRAIN_SEGMENTS; col++) {
        const i = row * SIZE + col
        assert.ok(!(level(i) && level(i + 1) && level(i + SIZE) && level(i + SIZE + 1)), `seed ${seed} at row ${row}, column ${col}`)
      }
    }
  }
})

test('baked sunlight is full on level ground and falls behind a wall on the side away from the sun', () => {
  const at = (shade, x, z) => shade[Math.round((z + TERRAIN_HALF_SIZE) / STEP) * SIZE + Math.round((x + TERRAIN_HALF_SIZE) / STEP)]
  // The sun stands 20 degrees above the horizon in the +x direction.
  const sun = [Math.cos(.35), Math.sin(.35), 0]
  assert.ok(bakeShade(() => 0, sun).every(light => light === 1))

  // A wall 10 units high casts a shadow about 27 units long toward -x.
  const wall = x => Math.abs(x) < 2 ? 10 : 0
  const shade = bakeShade(wall, sun)
  assert.equal(shade.length, SIZE * SIZE)
  assert.equal(at(shade, 20, 0), 1)
  assert.equal(at(shade, -10, 0), 0)
  assert.equal(at(shade, -60, 0), 1)
  const edge = at(shade, -27, 0)
  assert.ok(edge > 0 && edge < 1, `the edge of the shadow is soft, got ${edge}`)
  assert.ok(shade.every(light => light >= 0 && light <= 1))

  // The outer terrain's share caps the result, and the output array is reused.
  const occlusion = new Float32Array(SIZE * SIZE).fill(.25)
  const out = new Float32Array(SIZE * SIZE)
  assert.equal(bakeShade(wall, sun, occlusion, out), out)
  assert.equal(at(out, 20, 0), .25)
  assert.equal(at(out, -10, 0), 0)
  assert.ok(bakeShade(wall, [0, -1, 0]).every(light => light === 0))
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
const CENTRE = Math.floor((DEFORM_SIZE - 1) / 2)
const cell = (px, py) => py * DEFORM_SIZE + px

test('raise adds its full strength at the brush centre and nothing past its radius', () => {
  const data = createDeformationGrid()
  const scratch = createDeformationGrid()
  const base = createBaseHeights()
  applyBrush(data, scratch, base, 0.5, 0.5, 'raise', 1)
  near(data[cell(CENTRE, CENTRE)], 0.06, 1e-7)
  assert.ok(data[cell(CENTRE + 6, CENTRE)] > 0)
  assert.ok(data[cell(CENTRE + 6, CENTRE)] < data[cell(CENTRE, CENTRE)])
  assert.equal(data[cell(CENTRE + 10, CENTRE)], 0)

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

test('sculpted hills settle at the same rate at different refresh rates', () => {
  const step = fps => {
    const data = new Float32Array([1, -2])
    for (let i = 0; i < fps; i++) decayDeformation(data, .7, 1 / fps)
    return data
  }
  near(step(30)[0], step(120)[0], 1e-6)
  near(step(60)[1], step(144)[1], 1e-6)
})

test('sampling a world point interpolates the four stamped cells as the shader does', () => {
  const data = createDeformationGrid()
  applyBrush(data, createDeformationGrid(), createBaseHeights(), 0.5, 0.5, 'raise', 1)
  const c = DEFORM_SIZE / 2
  const average = (data[cell(c, c)] + data[cell(c - 1, c)] + data[cell(c, c - 1)] + data[cell(c - 1, c - 1)]) / 4
  near(sampleDeformation(data, 0, 0), average * DEFORM_WORLD_STRENGTH, 1e-6)
  const halfCell = TERRAIN_WORLD_SIZE / DEFORM_SIZE / 2
  near(sampleDeformation(data, -halfCell, halfCell), data[cell(CENTRE, CENTRE)] * DEFORM_WORLD_STRENGTH, 1e-6)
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

test('preparing a world refills the camera lists in place with its own layout', async () => {
  const perches = EXPLORE_PERCHES
  const views = SURVEY_VIEWS
  // The landmark and the label of every site, per kind of world.
  const sites = [
    [['trailhead', 'fern trail'], ['dock', 'water edge'], ['cairn', 'stone rise'], ['camp', 'sun pocket'],
      ['bench', 'heron pond'], ['stone', 'bald knoll'], ['hut', 'old cabin']],
    [['trailhead', 'river grove'], ['camp', 'oasis bank'], ['cairn', 'mesa rim'], ['stone', 'red flats'],
      ['boat', 'river landing'], ['bench', 'slot pool'], ['hut', 'far table']],
    [['trailhead', 'moraine path'], ['dock', 'inlet shore'], ['cairn', 'pass overlook'], ['camp', 'ice shelf'],
      ['hut', 'tarn hut'], ['bench', 'cirque lake'], ['stone', 'whaleback']],
  ]
  const centres = []
  for (const world of WORLDS_TO_CHECK) {
    await prepareTerrain(world)
    assert.deepEqual(activeWorld(), world)
    const layout = worldLayout()
    assert.equal(EXPLORE_PERCHES, perches)
    assert.equal(SURVEY_VIEWS, views)
    assert.deepEqual(EXPLORE_PERCHES, layout.perches)
    assert.deepEqual(SURVEY_VIEWS, layout.views)
    assert.deepEqual(layout.sites.map(site => [site.kind, site.label]), sites[world.kind])
    // Every perch is the arrival point of the site with the same index.
    assert.deepEqual(layout.perches, layout.sites.map(perchOf))
    assert.equal(layout.views.length, 6)
    assert.equal(layout.views[5].name, 'overview')
    assert.equal(new Set(layout.views.map(view => view.name)).size, 6)
    assert.equal(layout.scenic.length, 5)
    assert.deepEqual(createExploreState(1).perchIndex, 1)
    near(createExploreState(1).x, layout.perches[1].x)

    // The main water body has open water at its centre, and the landmark is on the ground it names.
    assert.ok(groundHeight(layout.water.x, layout.water.z) < WATER_LEVEL)
    near(groundHeight(layout.landmark.x, layout.landmark.z), layout.landmark.y, .05)
    assert.ok(layout.landmark.y > 9)
    centres.push(layout.water)
  }
  assert.ok(Math.hypot(centres[0].x - centres[1].x, centres[0].z - centres[1].z) > 3, 'two seeds place the lake apart')
  await prepareTerrain()
})

test('every landmark stands a few steps in front of its perch, on ground that a walker reaches', async () => {
  for (const world of WORLDS_TO_CHECK) {
    await prepareTerrain(world)
    const { sites } = worldLayout()
    // The fire burns at the camp, so every world has exactly one.
    assert.equal(sites.filter(site => site.kind === 'camp').length, 1)
    for (const [index, site] of sites.entries()) {
      const { x, z, yaw, pitch, elevationOffset } = createExploreState(index)
      const where = `${site.label} in kind ${world.kind} seed ${world.seed}`
      assert.equal(elevationOffset, 0)
      const ground = groundHeight(x, z)
      assert.ok(ground >= WATER_LEVEL + .25, where)
      assert.ok(Math.max(Math.abs(x), Math.abs(z)) <= TERRAIN_HALF_SIZE - 13.9, where)
      assert.ok(Math.max(Math.abs(site.x), Math.abs(site.z)) <= TERRAIN_HALF_SIZE - 13.9, where)
      for (const other of sites.slice(index + 1)) {
        assert.ok(Math.hypot(other.x - site.x, other.z - site.z) >= 29.9, where)
      }

      // The landmark is a few steps away, close to the line of sight, and inside the frame of a 62 degree lens.
      const away = Math.hypot(site.x - x, site.z - z)
      assert.ok(away >= 4.5 && away <= 9.5, where)
      const turn = Math.atan2(site.x - x, -(site.z - z)) - yaw
      assert.ok(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) < .21, where)
      const foot = Math.max(groundHeight(site.x, site.z), WATER_LEVEL)
      assert.ok(Math.abs(Math.atan2(foot - ground - EXPLORE_EYE_HEIGHT, away) - pitch) < .5, where)
      near(site.y, foot, .02)
      // No ground hides it from the eye.
      for (let k = 1; k < 8; k++) {
        const sight = ground + EXPLORE_EYE_HEIGHT + (foot + 1.2 - ground - EXPLORE_EYE_HEIGHT) * k / 8
        assert.ok(groundHeight(x + (site.x - x) * k / 8, z + (site.z - z) * k / 8) <= sight, where)
      }

      // The walk toward it has no water and no step taller than the walker climbs. A dock and a boat stand at
      // the waterline, so that walk ends just short of them.
      const afloat = site.kind === 'dock' || site.kind === 'boat'
      let previous = ground
      for (let reach = 1.3; reach <= away - (afloat ? 1.6 : 0); reach += 1.3) {
        const height = groundHeight(x + Math.sin(yaw) * reach, z - Math.cos(yaw) * reach)
        assert.ok(height > WATER_LEVEL && Math.abs(height - previous) < 2.2, where)
        previous = height
      }
      if (afloat) near(groundHeight(site.x, site.z), WATER_LEVEL, .25)
      else assert.ok(groundHeight(site.x, site.z) >= WATER_LEVEL + .3, where)
      // A dock runs out over open water.
      if (site.kind === 'dock') {
        for (const out of [3, 6, 9]) {
          assert.ok(groundHeight(site.x + Math.sin(yaw) * out, site.z - Math.cos(yaw) * out) < WATER_LEVEL, where)
        }
      }
    }

    // The pines leave the walk to every landmark open and keep clear of its solid pieces.
    for (const mobile of [true, false]) {
      const pines = placePines(mobile)
      assert.ok(pines.length > 10)
      for (const [index, site] of sites.entries()) {
        const { x, z, yaw } = createExploreState(index)
        for (let step = 1; step <= 9; step++) {
          const dx = x + Math.sin(yaw) * step
          const dz = z - Math.cos(yaw) * step
          for (const { position, scale } of pines) {
            assert.ok(Math.hypot(dx - position.x, dz - position.z) > 1.5 * scale, site.label)
          }
        }
        for (const footing of footings(site)) {
          for (const { position } of pines) {
            assert.ok(Math.hypot(footing.x - position.x, footing.z - position.z) > footing.radius + 2.39, site.label)
          }
        }
      }
    }
  }
  await prepareTerrain()
})

test('the survey cameras stay inside the valley, and the opening shot looks toward the sun across the water', async () => {
  for (const world of WORLDS_TO_CHECK) {
    await prepareTerrain(world)
    for (const { pos } of SURVEY_VIEWS) {
      assert.ok(Math.max(Math.abs(pos[0]), Math.abs(pos[2])) <= TERRAIN_HALF_SIZE - 7)
      assert.ok(pos[1] >= groundHeight(pos[0], pos[2]) + 4)
    }
    const { pos, look } = SURVEY_VIEWS[0]
    const above = pos[1] - groundHeight(pos[0], pos[2])
    assert.ok(above >= 16 && above <= 24, `the opening camera is ${above} above the ground`)
    const sun = atmosphereFor(world).sun
    const turn = Math.atan2(look[0] - pos[0], -(look[2] - pos[2])) - Math.atan2(sun[0], -sun[2])
    assert.ok(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) < 26 * Math.PI / 180)
    const length = Math.hypot(look[0] - pos[0], look[1] - pos[1], look[2] - pos[2])
    let water = 0
    for (let t = 1; t <= 90; t++) {
      const x = pos[0] + (look[0] - pos[0]) * t / length
      const z = pos[2] + (look[2] - pos[2]) * t / length
      if (Math.max(Math.abs(x), Math.abs(z)) > TERRAIN_HALF_SIZE) break
      if (t <= 30) assert.ok(groundHeight(x, z) < pos[1] + (look[1] - pos[1]) * t / length, 'the sight line is clear')
      if (groundHeight(x, z) < WATER_LEVEL) water++
    }
    assert.ok(water >= 5, `the opening shot crosses ${water} units of water`)
  }
  await prepareTerrain()
})

test('the outer terrain starts on the edge of the grid and carries the same fields outward', async () => {
  const world = { kind: 2, seed: 4242 }
  await prepareTerrain(world)
  const grid = terrainGrid()
  const outer = outerTerrain()
  const count = 4 * TERRAIN_SEGMENTS
  assert.equal(outer.ringSize, count)
  assert.equal(outer.rings, RING_DISTANCES.length)
  assert.ok(outer.rings >= 40 && outer.rings <= 48)
  assert.equal(outer.positions.length, count * outer.rings * 3)
  assert.equal(outer.field.length, count * outer.rings * 4)
  assert.equal(outer.indices.length, count * (outer.rings - 1) * 6)
  assert.ok(outer.indices.every(index => index < count * outer.rings))
  // The rings of the walkable band are evenly spaced and reach its corners. Past them the rings spread out.
  near(RING_STEP, 2 * STEP)
  for (let ring = 0; ring <= BAND_RINGS; ring++) near(RING_DISTANCES[ring], ring * RING_STEP)
  assert.ok(RING_DISTANCES[BAND_RINGS] >= (WALK_HALF_SIZE - TERRAIN_HALF_SIZE) * Math.SQRT2)
  for (let ring = BAND_RINGS + 1; ring < outer.rings; ring++) {
    assert.ok(RING_DISTANCES[ring] - RING_DISTANCES[ring - 1] > RING_STEP)
  }
  near(RING_DISTANCES.at(-1), OUTER_REACH, 1e-9)

  for (let i = 0; i < count; i++) {
    const j = i % TERRAIN_SEGMENTS
    const t = TERRAIN_HALF_SIZE * (2 * j / TERRAIN_SEGMENTS - 1)
    const side = Math.floor(i / TERRAIN_SEGMENTS)
    const x = [t, TERRAIN_HALF_SIZE, -t, -TERRAIN_HALF_SIZE][side]
    const z = [-TERRAIN_HALF_SIZE, t, TERRAIN_HALF_SIZE, -t][side]
    const vertex = Math.round((z + TERRAIN_HALF_SIZE) / STEP) * SIZE + Math.round((x + TERRAIN_HALF_SIZE) / STEP)
    // Ring 0 is the grid's own perimeter: the same place, height, and field values.
    near(outer.positions[i * 3], x, 1e-4)
    near(outer.positions[i * 3 + 2], z, 1e-4)
    assert.equal(outer.positions[i * 3 + 1], grid[vertex * 4])
    assert.deepEqual(outer.field.subarray(i * 4, i * 4 + 4), grid.subarray(vertex * 4, vertex * 4 + 4))
    // Every later ring pushes that vertex straight out from the origin by the ring's distance.
    for (const ring of [1, 9, outer.rings - 1]) {
      const v = ring * count + i
      near(Math.hypot(outer.positions[v * 3], outer.positions[v * 3 + 2]), Math.hypot(x, z) + RING_DISTANCES[ring], 1e-3)
      near(Math.atan2(outer.positions[v * 3], outer.positions[v * 3 + 2]), Math.atan2(x, z), 1e-5)
      assert.equal(outer.positions[v * 3 + 1], outer.field[v * 4])
    }
  }
  for (let v = 0; v < count * outer.rings; v++) {
    for (const channel of [1, 2, 3]) assert.ok(outer.field[v * 4 + channel] >= 0 && outer.field[v * 4 + channel] <= 1)
  }

  // The interpolated surface agrees with the mesh, and the square itself belongs to the grid.
  const probe = 12 * count + 40
  near(outerHeight(outer, outer.positions[probe * 3], outer.positions[probe * 3 + 2]), outer.positions[probe * 3 + 1], 1e-3)
  assert.equal(outerHeight(outer, 0, 0), undefined)

  // Peaks stand around the valley, and the inlet runs on below the water toward the sun.
  let highest = -Infinity
  let farWater = 0
  const sun = atmosphereFor(world).sun
  for (let v = 20 * count; v < count * outer.rings; v++) {
    const y = outer.positions[v * 3 + 1]
    highest = Math.max(highest, y)
    const toSun = outer.positions[v * 3] * sun[0] + outer.positions[v * 3 + 2] * sun[2]
    if (y < WATER_LEVEL && toSun > 0) farWater++
  }
  assert.ok(highest > 55 && highest < 125, `the highest peak is ${highest}`)
  assert.ok(farWater > 50, `the inlet reaches ${farWater} far vertices`)

  // Far trees: nearest first, outside the square, on dry ground of the outer surface.
  const trees = outer.trees
  assert.ok(trees.length % 4 === 0 && trees.length > 0 && trees.length / 4 <= FAR_TREE_LIMIT)
  let previous = 0
  for (let i = 0; i < trees.length; i += 4) {
    const reach = Math.hypot(trees[i], trees[i + 2])
    assert.ok(reach >= previous - 1e-3)
    previous = reach
    assert.ok(Math.max(Math.abs(trees[i]), Math.abs(trees[i + 2])) > TERRAIN_HALF_SIZE)
    assert.ok(Math.max(Math.abs(trees[i]), Math.abs(trees[i + 2])) < TERRAIN_HALF_SIZE + 100)
    assert.ok(trees[i + 1] > WATER_LEVEL)
    near(trees[i + 1], outerHeight(outer, trees[i], trees[i + 2]), .01)
    assert.ok(trees[i + 3] >= .9 && trees[i + 3] <= 1.8)
  }
  await prepareTerrain()
})

test('the prepared sunlight is what a rebake of the unsculpted valley returns', async () => {
  for (const world of WORLDS_TO_CHECK) {
    await prepareTerrain(world)
    const shade = terrainShade()
    const occlusion = outerOcclusion()
    assert.equal(shade.length, SIZE * SIZE)
    assert.equal(occlusion.length, SIZE * SIZE)
    for (let i = 0; i < shade.length; i++) {
      assert.ok(shade[i] >= 0 && shade[i] <= occlusion[i] && occlusion[i] <= 1)
    }
    assert.ok(shade.reduce((sum, light) => sum + light, 0) / shade.length > .3, 'most of the valley is in the sun')
    assert.deepEqual(bakeShade(groundHeight, atmosphereFor(world).sun, occlusion), shade)
    // A hill raised by the visitor only adds shadow.
    const sculpted = bakeShade((x, z) => groundHeight(x, z) + 12 * Math.exp(-(x * x + z * z) / 60), atmosphereFor(world).sun, occlusion)
    assert.ok(sculpted.some((light, i) => light < shade[i]))
  }
  await prepareTerrain()
})

test('photo framing makes a different print from each preset and clears raised hills', async () => {
  for (const world of WORLDS_TO_CHECK) {
    await prepareTerrain(world)
    const camera = new THREE.PerspectiveCamera(62, 16 / 9, .1, 320)
    for (const { pos, look } of SURVEY_VIEWS) {
      camera.position.set(...pos)
      camera.lookAt(...look)
      assert.ok(camera.position.y > groundHeight(pos[0], pos[2]))
      const second = getRecommendedCaptureView(camera, [], groundHeight)
      assert.ok(second.position.distanceTo(camera.position) > 10)
      camera.position.copy(second.position)
      camera.lookAt(second.lookAt)
      const alternate = getRecommendedCaptureView(camera, [], groundHeight)
      assert.ok(alternate.position.distanceTo(second.position) > 10)
    }
    const raised = getRecommendedCaptureView(camera, [], () => 35)
    assert.ok(raised.position.y >= 37 && raised.lookAt.y >= 37)
  }
  await prepareTerrain()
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

test('the walkable ridge follows each pitch and tapers to untouched terrain', () => {
  const notes = [7, 3, 1, 2, 4, 0, 5, 6]
  notes.forEach((pitch, i) => {
    const x = i * 10 - 35
    const h = getTerrainHeight(x, RIDGE_Z)
    near(h + ridgeOffset(notes, x, RIDGE_Z, h) * DEFORM_WORLD_STRENGTH, summitY(pitch), 1e-6)
    assert.equal(Math.abs(ridgeOffset(notes, x, 0, h)), 0)
  })
  assert.equal(Math.abs(ridgeOffset(notes, -51, RIDGE_Z, 8)), 0)
})

test('the baked valley has a varied herd at both densities', async () => {
  await prepareTerrain()
  const { sites } = worldLayout()
  for (const mobile of [false, true]) {
    const animals = placeAnimals(mobile)
    // A phone holds exactly eight animals. A larger screen holds the mix that the seed drew, up to thirty.
    assert.ok(new Set(animals.map(a => a.type)).size >= (mobile ? 4 : 6))
    if (mobile) assert.equal(animals.length, 8)
    else assert.ok(animals.length >= 12 && animals.length <= 30)
    // Every young animal starts beside a parent of its own species.
    for (const animal of animals) {
      if (animal.variant !== 'young') continue
      assert.equal(animals[animal.parent].type, animal.type)
      assert.ok(animal.position.distanceTo(animals[animal.parent].position) < 8)
    }
    // No animal starts on the walk from a perch to its landmark, or inside the landmark.
    for (const { position } of animals) {
      for (const site of sites) {
        const from = perchOf(site)
        const wx = site.x - from.x, wz = site.z - from.z
        const along = Math.min(1, Math.max(0, ((position.x - from.x) * wx + (position.z - from.z) * wz) / (wx * wx + wz * wz)))
        assert.ok(Math.hypot(position.x - from.x - wx * along, position.z - from.z - wz * along) >= 3.5)
        for (const footing of footings(site)) {
          assert.ok(Math.hypot(position.x - footing.x, position.z - footing.z) >= footing.radius)
        }
      }
    }
  }
})
