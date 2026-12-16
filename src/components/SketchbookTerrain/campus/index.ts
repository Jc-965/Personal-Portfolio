// The campus world as the rest of the sketchbook sees it. This module is the entry of the campus chunk: gate.ts
// loads it the first time the campus is chosen, and each shared module asks it for the one thing it needs, such
// as the bake, the trees, or the list of walls. Every answer is for the active world unless a world is passed in.
import * as THREE from 'three'
import type { Obstacle } from '../controls.ts'
import type { PlacedObject } from '../placement.ts'
import type { Population } from '../population.ts'
import { activeWorld } from '../terrainCache.ts'
import type { BakedWorld } from '../worldBake.ts'
import type { Surface } from '../worldSignals.ts'
import type { World } from '../worlds.ts'
import { campusObstacles, campusParts, sculptMask as buildSculptMask } from './assemble.ts'
import { bakeCampus } from './bake.ts'
import { CAMPUS_DATA } from './campusData.ts'
import { FOLIAGE, campusPopulation, campusTrees } from './greenery.ts'
import { campusPlan, cellAt } from './plan.ts'
import { seasonOf, type Season } from './season.ts'

export { default as Scene } from './Campus.tsx'
export { default as MapSheet } from './CampusMap.tsx'

const plan = () => campusPlan(CAMPUS_DATA)

/**
 * Bake a campus world. The bake runs on a worker, which receives the dataset in its message so that the worker's
 * own file stays small, and on this thread when a worker cannot be started. An aborted bake never settles.
 */
export async function bake(world: World, signal?: AbortSignal): Promise<BakedWorld> {
  let worker: Worker | undefined
  const cancel = () => worker?.terminate()
  try {
    return await new Promise<BakedWorld>((resolve, reject) => {
      worker = new Worker(new URL('./campus.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = event => resolve(event.data)
      worker.onerror = reject
      signal?.addEventListener('abort', cancel, { once: true })
      worker.postMessage({ world, data: CAMPUS_DATA })
    })
  } catch {
    return bakeCampus(world, CAMPUS_DATA)
  } finally {
    signal?.removeEventListener('abort', cancel)
    worker?.terminate()
  }
}

/** The trees that are drawn in full, in place of the pines that placement.ts scatters over a generated world. */
export const trees = (isMobile: boolean): PlacedObject[] => campusTrees(plan(), activeWorld().seed, isMobile)

/** The small plants of the campus, in the shape that population.ts returns. */
export const population = (isMobile: boolean): Population => campusPopulation(plan(), activeWorld().seed, isMobile)

/** Every wall and solid piece of furniture, as discs that the walker slides around. */
export const obstacles = (isMobile: boolean): Obstacle[] => campusObstacles(plan(), campusParts(plan(), isMobile).furniture)

let mask: Float32Array | undefined
/** Where the brush can move the ground, per cell of the sculpted layer: 1 on a lawn and 0 elsewhere. */
export const sculptMask = () => (mask ??= buildSculptMask(plan()))

/** The crown colours of the season that the active world is drawn in. */
export const foliage = () => FOLIAGE[seasonOf(activeWorld().seed)]

/** A pointer aimed at a wall or a roof must not reach the lawn behind it. */
export const roofAt = (x: number, z: number) => plan().roofAt(x, z)

/** Whether a building stands at a point. The animals do not walk there. */
export const walled = (x: number, z: number) => cellAt(plan().solid, x, z) > 0

/** Whether an animal can start at a point: on ground that is neither built on nor paved. */
export const habitable = (x: number, z: number) => !walled(x, z) && !cellAt(plan().paved, x, z)

/** What a footstep lands on: a street, a path, and a plaza are hard, a wood is soft, and winter covers the rest in snow. */
export function surface(x: number, z: number): Surface {
  const { paved, lawn } = plan()
  if (cellAt(paved, x, z)) return 'rock'
  if (seasonOf(activeWorld().seed) === 'winter') return 'snow'
  return cellAt(lawn, x, z) === 2 ? 'forest' : 'grass'
}

/** Ground colours of one season, in the shape that look.ts keeps for each kind of world. */
interface Ground {
  shore: string
  grass: string
  meadow: string
  floor: string
  dry: string
  rock: string
  rockAlt: string
  snow: string
  marsh: string
  shallows: string
  deep: string
  lines: [number, number, number]
}

// On the campus `meadow` is a mown lawn, `grass` is the floor of a wood, `floor` is the bare and paved ground
// between buildings, and `rock` is the earth of the steep sides of the hollows. No ground is high enough for bare
// rock, and only winter brings the snow line down, to below the lowest ground.
const SUMMER: Ground = {
  shore: '#b5ae9c', grass: '#5f8f4a', meadow: '#7fae58', floor: '#cfc8b2', dry: '#bdbf8a', rock: '#6f6a52',
  rockAlt: '#5d6348', snow: '#f4f7fa', marsh: '#5f8f4a', shallows: '#74c6b6', deep: '#256f7c', lines: [999, 999, 0],
}
const GROUND: Record<Season, Ground> = {
  spring: { ...SUMMER, grass: '#6f9c52', meadow: '#8fbf62', dry: '#c4ca92' },
  summer: SUMMER,
  autumn: { ...SUMMER, grass: '#7d8a4a', meadow: '#a3b45c', dry: '#cdbd83', rock: '#7a6a4c', rockAlt: '#6b5d43' },
  winter: { ...SUMMER, grass: '#bfc0a8', meadow: '#cfcab0', floor: '#d9d6cc', dry: '#d9d6cc', rock: '#8b8676',
    rockAlt: '#77756a', lines: [-6, 999, 0] },
}

/** The ground colours of a campus seed. */
export const ground = (seed: number): Ground => GROUND[seasonOf(seed)]

let bare: { texture: THREE.DataTexture; side: number } | undefined

/**
 * Where grass and flowers do not grow: under buildings, on every paved surface, and on ground that is no lawn,
 * wood, or park. The texture covers a square of `side` world units centred on the origin, with z down the image.
 */
export function bareGround() {
  if (bare) return bare
  const { lawn, paved, solid } = plan()
  const { size, reach } = lawn
  const cells = new Uint8Array(size * size)
  for (let i = 0; i < cells.length; i++) cells[i] = !lawn.cells[i] || paved.cells[i] || solid.cells[i] ? 255 : 0
  const texture = new THREE.DataTexture(cells, size, size, THREE.RedFormat, THREE.UnsignedByteType)
  texture.minFilter = texture.magFilter = THREE.LinearFilter
  texture.needsUpdate = true
  return (bare = { texture, side: reach * 2 })
}
