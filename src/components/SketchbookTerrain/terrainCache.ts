// The baked world that the scene is showing. prepareTerrain replaces all of it at once, and the scene reads it
// through the getters below. The arrays are shared across visits, so brushes always get their own writable layer.
import { EXPLORE_PERCHES, SURVEY_VIEWS, frameView } from './sketchbookCamera.ts'
import { TERRAIN_HALF_SIZE as HALF, getTerrainHeight, getTerrainSample, outerHeight } from './terrainField.ts'
import { bakeWorld, type BakedWorld } from './worldBake.ts'
import type { WorldLayout } from './worldLayout.ts'
import type { World } from './worlds.ts'
import { CAMPUS, loadCampus } from './campus/gate.ts'

export type { OuterTerrain } from './terrainField.ts'
export type { Site, SiteKind, WorldLayout } from './worldLayout.ts'

const DEFAULT_WORLD: World = { kind: 0, seed: 0 }
let current = DEFAULT_WORLD
let baked: BakedWorld | undefined
// Until a world is prepared, the layout is the fixed set of perches and views that the camera module starts with.
// It has no landmarks and names no water body, and the height of its high point is not measured.
let layout: WorldLayout = {
  sites: [],
  perches: [...EXPLORE_PERCHES],
  views: [...SURVEY_VIEWS],
  scenic: [frameView(-21, 15, 18, 38, -13, 29), frameView(24, 12, 6, -71, -11, 27), frameView(6, 16, 25, 9, -13, 27)],
  water: null,
  landmark: { x: 26, y: 0, z: 8 },
}

export const activeWorld = () => current
/** Height, moisture, drainage, and meadow per grid vertex. Undefined until a world is prepared. */
export const terrainGrid = () => baked?.grid
/** Height of the undeformed terrain: the grid inside the square and the rings of the outer land around it. */
export function groundHeight(x: number, z: number) {
  if (baked && (x > HALF || x < -HALF || z > HALF || z < -HALF)) return outerHeight(baked.outer, x, z) ?? 0
  return getTerrainHeight(x, z, baked?.grid)
}
/** Height and surface masks of the undeformed terrain anywhere a visitor can walk, inside the square or outside. */
export const groundSample = (x: number, z: number) => getTerrainSample(x, z, baked?.grid, baked?.outer)
/** Baked sunlight per grid vertex: 1 is fully lit and 0 is in the shadow of the terrain. */
export const terrainShade = () => baked?.shade
/** The part of the sunlight that only the terrain outside the square blocks. Pass it to bakeShade after a stroke. */
export const outerOcclusion = () => baked?.occlusion
/** The rings of terrain around the square and the far trees on them. */
export const outerTerrain = () => baked?.outer
/** Landmarks, trailheads, survey views, photo frames, and the two anchors of the prepared world. */
export const worldLayout = () => layout

/**
 * Bake a world and make it the active one. The bake runs on a worker, and on this thread when a worker cannot be
 * started. An aborted call leaves the active world as it was. Without a world, Cedar Lake with seed 0 is baked.
 */
export async function prepareTerrain(world: World = DEFAULT_WORLD, signal?: AbortSignal) {
  let worker: Worker | undefined
  const cancel = () => worker?.terminate()
  let next: BakedWorld
  // The campus is baked from map data by its own chunk, which loads the first time the campus is chosen.
  const campus = world.kind === CAMPUS ? await loadCampus() : undefined
  try {
    next = await (campus?.bake(world, signal) ?? new Promise<BakedWorld>((resolve, reject) => {
      worker = new Worker(new URL('./terrain.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = event => resolve(event.data)
      worker.onerror = reject
      signal?.addEventListener('abort', cancel, { once: true })
      worker.postMessage(world)
    }))
  } catch {
    next = bakeWorld(world)
  } finally {
    signal?.removeEventListener('abort', cancel)
    worker?.terminate()
  }
  if (signal?.aborted) return
  baked = next
  current = world
  layout = next.layout
  // The camera module's lists are refilled in place, so every module that imported them sees the new world.
  EXPLORE_PERCHES.length = 0
  EXPLORE_PERCHES.push(...layout.perches)
  SURVEY_VIEWS.length = 0
  SURVEY_VIEWS.push(...layout.views)
}
