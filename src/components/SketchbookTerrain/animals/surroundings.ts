// What the animals need from the rest of the scene: the shared light, the baked mountain shade, and the shapes of
// the trees. Those systems belong to other modules, and every use of them by the animals passes through this file.
import { LOOK_GLSL, look } from '../look.ts'
import type { PlacedObject } from '../placement.ts'
import { sunlightAt } from '../population.ts'
import { speciesOf, treeSize, type Species } from '../vegetation.ts'
import type { Tree } from './behaviour.ts'

/** Uniform declarations and the `sunlit`, `firelight`, and `cloudShade` functions that light the land. */
export const LIGHT_GLSL = LOOK_GLSL

/** The uniforms that `LIGHT_GLSL` declares. They are shared objects, so the animals follow the hour of the world. */
export const lightUniforms = () => look().uniforms

/** How much direct sun reaches a point, from 0 in the shadow of a mountain to 1 in the open. */
export const sunAt = (x: number, z: number) => sunlightAt(x, z)

interface TreeShape {
  /** Radius of the trunk, and of the lowest foliage with its height above the ground. */
  trunk: number
  crown: number
  skirt: number
  /** Where a bird sits: its offset from the trunk and its height. */
  perch: readonly [number, number, number]
  sways: boolean
}

// Measured from the models in vegetation.ts, in model units.
const SHAPES: Record<Species, TreeShape> = {
  pine: { trunk: .13, crown: 1.45, skirt: .85, perch: [0, 5.45, 0], sways: true },
  broadleaf: { trunk: .15, crown: 1.4, skirt: 1.85, perch: [.85, 4.55, .3], sways: true },
  acacia: { trunk: .14, crown: 1.7, skirt: 1.9, perch: [0, 3.13, 0], sways: true },
  cactus: { trunk: .3, crown: .8, skirt: 1.4, perch: [0, 3.4, 0], sways: false },
}
/** How far the top of a tree leans in a steady wind of full strength. */
const SWAY = .21

/**
 * Describe each tree for the animals: what to walk around and where a bird can sit. The sizes repeat what
 * TerrainPopulation.tsx draws, including the height variation it gives each tree by its order within its species.
 */
export function surveyTrees(trees: PlacedObject[], kind: number): Tree[] {
  const drawn = new Map<Species, number>()
  return trees.map(tree => {
    const species = speciesOf(tree, kind)
    const order = drawn.get(species) ?? 0
    drawn.set(species, order + 1)
    const shape = SHAPES[species]
    const size = treeSize(tree)
    const tall = size * (.9 + .24 * ((order * 7) % 5) / 4)
    const cos = Math.cos(tree.rotation), sin = Math.sin(tree.rotation)
    return {
      x: tree.position.x,
      z: tree.position.z,
      trunk: shape.trunk * size + .15,
      crown: shape.crown * size,
      skirt: shape.skirt * tall,
      top: shape.perch[1] * tall,
      perchX: tree.position.x + (shape.perch[0] * cos + shape.perch[2] * sin) * size,
      perchZ: tree.position.z + (shape.perch[2] * cos - shape.perch[0] * sin) * size,
      sway: shape.sways ? SWAY : 0,
    }
  })
}
