// The land a visitor can walk on: the sculpted square and a band of the country around it. This module answers
// what stands in the way there, for the walker and for the plants that grow around the camera.
import type { Obstacle } from './controls.ts'
import { outerTerrain, worldLayout } from './terrainCache.ts'
import { FAR_TREE_LIMIT, WALK_HALF_SIZE } from './terrainField.ts'
import { footings, type Footing } from './worldLayout.ts'

/** How many of the trees outside the square a device draws. The list holds the nearest trees first. */
export function farTreeCount(isMobile: boolean) {
  const trees = outerTerrain()?.trees
  return Math.min(isMobile ? 260 : FAR_TREE_LIMIT, trees ? trees.length / 4 : 0)
}

/** Whether a point is inside any of the given discs. */
export const inside = (discs: Footing[], x: number, z: number) =>
  discs.some(disc => Math.hypot(x - disc.x, z - disc.z) < disc.radius)

/** The solid pieces of every landmark and story place, and the deck of every bridge. Nothing grows inside them. */
export function keepOut(): Footing[] {
  const { sites, features = [] } = worldLayout()
  return [
    ...sites.flatMap(footings),
    ...features.filter(feature => feature.radius > 0).map(({ x, z, radius }) => ({ x, z, radius })),
    ...features.filter(feature => feature.kind === 'bridge').map(({ x, z, span = 0 }) => ({ x, z, radius: span * .5 + .2 })),
  ]
}

/**
 * The room that the trees leave around every story place, so a ruin or an arch is seen whole. The trees of the
 * square and of the outer land both stay out of these discs.
 */
export function clearings(): Footing[] {
  return (worldLayout().features ?? []).map(({ kind, x, z, radius, span = 0 }) => ({
    x, z, radius: kind === 'bridge' ? span * .5 + 1.5 : kind === 'lantern' ? 1.2 : (radius || 2.5) + 2.5,
  }))
}

/**
 * What a walker cannot pass through besides the trees of the square and the landmarks: the story places, and the
 * trunks of the drawn trees that stand in the walkable band.
 */
export function regionObstacles(isMobile: boolean): Obstacle[] {
  const obstacles: Obstacle[] = (worldLayout().features ?? [])
    .filter(feature => feature.radius > 0)
    .map(({ x, z, radius }) => ({ position: { x, z }, radius }))
  const trees = outerTerrain()?.trees
  const count = farTreeCount(isMobile)
  const open = clearings()
  for (let i = 0; trees && i < count; i++) {
    const x = trees[i * 4], z = trees[i * 4 + 2]
    if (Math.abs(x) < WALK_HALF_SIZE && Math.abs(z) < WALK_HALF_SIZE && !inside(open, x, z)) obstacles.push({ position: { x, z } })
  }
  return obstacles
}
