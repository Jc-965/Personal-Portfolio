import AmbientLife from './AmbientLife'
import GroundCover from './GroundCover'
import Scenery from './Scenery'
import WindLeaves from './WindLeaves'
import type { PlacedObject } from './placement.ts'
import type { TerrainDeformation } from './useTerrainDeformation'

interface EnvironmentProps {
  isMobile: boolean
  deformation: TerrainDeformation
  /** The trees of the square, which shed leaves or snow in a gust. */
  trees: PlacedObject[]
}

/**
 * What dresses the land beyond its trees and landmarks: the grass and flowers around the camera, the litter and
 * story places of the world, the leaves that a gust takes off the trees, and the small life on the water and over
 * the flowers. Each part is one or two draw calls and animates in its shaders.
 */
export default function Environment({ isMobile, deformation, trees }: EnvironmentProps) {
  return (
    <>
      <GroundCover isMobile={isMobile} deformation={deformation} />
      <Scenery isMobile={isMobile} deformation={deformation} />
      <WindLeaves trees={trees} isMobile={isMobile} />
      <AmbientLife isMobile={isMobile} deformation={deformation} />
    </>
  )
}
