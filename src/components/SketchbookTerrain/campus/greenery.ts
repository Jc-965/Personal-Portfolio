// The trees and shrubs of the campus. Every tree that OpenStreetMap maps stands where it is mapped: the rows
// along the Cut and the Mall, the lawn of the College of Fine Arts, Flagstaff Hill. The woods of Junction Hollow
// and Schenley Park are mapped as areas, so their trees are scattered inside those areas. The streets around the
// campus get scattered trees too, which the dataset does not map.
import * as THREE from 'three'
import { EXPLORE_PERCHES, createExploreState } from '../sketchbookCamera.ts'
import { groundSample, worldLayout } from '../terrainCache.ts'
import { TERRAIN_HALF_SIZE, WALK_HALF_SIZE } from '../terrainField.ts'
import { placementRandom, type PlacedObject } from '../placement.ts'
import type { Population } from '../population.ts'
import { footings } from '../worldLayout.ts'
import type { Season } from './season.ts'
import { cellAt, type Plan } from './plan.ts'

/** Crown colours of each season. A tree takes one by its place in the list of trees. */
export const FOLIAGE: Record<Season, string[]> = {
  spring: ['#8fc45a', '#f4b6cf', '#a8d46a', '#fde6ee'],
  summer: ['#568846', '#81aa50', '#407956', '#92ae55'],
  autumn: ['#e08a3c', '#e6c24c', '#8cb552', '#c9623a'],
  winter: ['#e8eef2', '#d5dde2', '#c9c4bb', '#eef2f4'],
}

interface Seedling { x: number; z: number; mapped: boolean }

let pool: { plan: Plan; seed: number; list: Seedling[] } | undefined

// Every place a tree can stand, nearest to the heart of the campus first: the mapped trees, a tree every nine
// metres along each mapped row, and seeded scatter in the woods, the parks, and the streets around the campus.
function seedlings(plan: Plan, seed: number) {
  if (pool?.plan === plan && pool.seed === seed) return pool.list
  const { data, unit } = plan
  const list: Seedling[] = []
  // Check only neighbouring buckets when filling gaps in the mapped rows and woods.
  const buckets = new Map<number, Seedling[]>()
  const key = (x: number, z: number) => Math.floor(x / 2.2) + 4096 * Math.floor(z / 2.2)
  const nearby = (x: number, z: number, gap: number) => {
    const cell = key(x, z)
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const bucket = buckets.get(cell + dx + dz * 4096)
      if (bucket?.some(t => (t.x - x) ** 2 + (t.z - z) ** 2 < gap * gap)) return true
    }
    return false
  }
  const plant = (x: number, z: number) => {
    const tree = { x, z, mapped: true }
    list.push(tree)
    const cell = key(x, z)
    const bucket = buckets.get(cell)
    if (bucket) bucket.push(tree)
    else buckets.set(cell, [tree])
  }
  const clear = (x: number, z: number) => plan.roofAt(x, z) === -Infinity && cellAt(plan.paved, x, z) !== 1
  const mapped = plan.spots(data.trees)
  for (let i = 0; i < mapped.length; i += 2) if (clear(mapped[i], mapped[i + 1])) plant(mapped[i], mapped[i + 1])
  for (const row of data.treeRows) {
    const line = plan.outline(row)
    for (let i = 0; i + 3 < line.length; i += 2) {
      const length = Math.hypot(line[i + 2] - line[i], line[i + 3] - line[i + 1])
      for (let along = 0; along < length; along += 9 * unit) {
        const x = line[i] + (line[i + 2] - line[i]) * along / length, z = line[i + 1] + (line[i + 3] - line[i + 1]) * along / length
        if (clear(x, z) && !nearby(x, z, 1.6)) plant(x, z)
      }
    }
  }
  // One jittered candidate per cell. Woodland keeps most of them, parkland a few, and ground that is no lawn,
  // street, or path keeps the odd one, which stands for the yard and street trees of the neighbourhood.
  const rand = placementRandom(40921 + seed * 137)
  const reach = plan.lawn.reach - 2, cell = 3.6
  for (let z = -reach; z < reach; z += cell) {
    for (let x = -reach; x < reach; x += cell) {
      const px = x + rand() * cell, pz = z + rand() * cell, roll = rand()
      const lawn = cellAt(plan.lawn, px, pz)
      const paved = cellAt(plan.paved, px, pz)
      const inside = Math.max(Math.abs(px), Math.abs(pz)) < TERRAIN_HALF_SIZE
      const chance = lawn === 2 ? .8 : lawn === 4 ? .16 : lawn === 0 && !paved && !inside ? .1 : 0
      if (roll < chance && plan.roofAt(px, pz) === -Infinity && !paved && !nearby(px, pz, 2.2)) {
        list.push({ x: px, z: pz, mapped: false })
      }
    }
  }
  // The heart of the campus is where the Cut meets the Mall.
  const hx = plan.toX(20), hz = plan.toZ(-170)
  const rank = (tree: Seedling) => Math.hypot(tree.x - hx, tree.z - hz) * (tree.mapped ? 1 : 1.6)
  list.sort((a, b) => rank(a) - rank(b))
  pool = { plan, seed, list }
  return list
}

/** How many trees are drawn in full, with a trunk that a walker walks around and a crown that sways. */
const nearCount = (isMobile: boolean) => (isMobile ? 48 : 200)

/**
 * The trees that are drawn in full, as placePines lists the trees of a generated world. They are the trees
 * nearest the heart of the campus, kept off the walk in front of every perch.
 */
export function campusTrees(plan: Plan, seed: number, isMobile: boolean): PlacedObject[] {
  const trails = EXPLORE_PERCHES.map((_, i) => createExploreState(i))
  const solid = worldLayout().sites.flatMap(footings)
  const rand = placementRandom(12345 + seed * 137)
  const placed: PlacedObject[] = []
  for (const tree of seedlings(plan, seed)) {
    if (placed.length >= nearCount(isMobile)) break
    const { x, z } = tree
    if (Math.max(Math.abs(x), Math.abs(z)) > WALK_HALF_SIZE - 8) continue
    const turn = rand(), size = rand()
    if (!trails.every(trail => {
      const dx = x - trail.x, dz = z - trail.z
      const along = Math.min(11, Math.max(0, dx * Math.sin(trail.yaw) - dz * Math.cos(trail.yaw)))
      return Math.hypot(dx - along * Math.sin(trail.yaw), dz + along * Math.cos(trail.yaw)) > 2.7
    }) || !solid.every(footing => Math.hypot(x - footing.x, z - footing.z) > footing.radius + 2.4)) continue
    const sample = groundSample(x, z)
    placed.push({ position: new THREE.Vector3(x, sample.height, z), rotation: turn * Math.PI * 2, scale: .95 + size * .75, sample })
  }
  return placed
}

/**
 * The rest of the trees, every seedling that is not drawn in full, nearest the
 * heart of the campus first. A phone draws a shorter list.
 */
export function campusFarTrees(plan: Plan, seed: number, isMobile: boolean, near: PlacedObject[]) {
  const taken = new Set(near.map(tree => tree.position.x + ',' + tree.position.z))
  const trails = EXPLORE_PERCHES.map((_, i) => createExploreState(i))
  const limit = isMobile ? 240 : 900
  const out: PlacedObject[] = []
  let k = 0
  for (const { x, z } of seedlings(plan, seed)) {
    if (out.length >= limit) break
    k++
    if (taken.has(x + ',' + z)) continue
    // A tree that was kept off a perch's walk stays off it here too.
    if (trails.some(trail => Math.hypot(x - trail.x, z - trail.z) < 12)) continue
    const sample = groundSample(x, z)
    out.push({ position: new THREE.Vector3(x, sample.height, z), rotation: k * 2.4, scale: .78 + ((k * 7919) % 13) / 13 * .43, sample })
  }
  return out
}

/**
 * The small things of the campus, as population.ts lists them for a generated world. Shrubs grow in the gardens,
 * along the walls of buildings, and in the woods. The campus has no reeds, loose rocks, fallen logs, or litter.
 */
export function campusPopulation(plan: Plan, seed: number, isMobile: boolean): Population {
  const rand = placementRandom(45112 + seed * 131)
  const reach = (isMobile ? TERRAIN_HALF_SIZE : WALK_HALF_SIZE) - 3
  const solid = worldLayout().sites.flatMap(footings)
  const walled = (x: number, z: number) => plan.roofAt(x, z) > -Infinity
  const shrubs: PlacedObject[] = []
  const cell = 3.2
  for (let z = -reach; z < reach; z += cell) {
    for (let x = -reach; x < reach; x += cell) {
      const px = x + rand() * cell, pz = z + rand() * cell
      const roll = rand(), turn = rand(), size = rand()
      if (walled(px, pz) || cellAt(plan.paved, px, pz)) continue
      const lawn = cellAt(plan.lawn, px, pz)
      const byWall = walled(px + 1.5, pz) || walled(px - 1.5, pz) || walled(px, pz + 1.5) || walled(px, pz - 1.5)
      const chance = lawn === 3 ? .6 : byWall ? .5 : lawn === 2 ? .2 : 0
      if (roll >= chance || solid.some(footing => Math.hypot(px - footing.x, pz - footing.z) < footing.radius + .6)) continue
      // Scenery tints a shrub from the floor colour toward the grass colour by its meadow value. The floor of the
      // campus is paving, so a shrub reports more meadow than any ground has and takes the full green.
      const sample = { ...groundSample(px, pz), meadow: 1.6 }
      shrubs.push({ position: new THREE.Vector3(px, sample.height, pz), rotation: turn * Math.PI * 2, scale: .5 + size * .4, sample })
    }
  }
  const max = isMobile ? 16 : 150
  const step = Math.max(1, shrubs.length / max)
  return {
    grass: [], flowers: [], reeds: [], rocks: [], logs: [], litter: [],
    shrubs: shrubs.length <= max ? shrubs : Array.from({ length: max }, (_, i) => shrubs[Math.floor(i * step)]),
  }
}
