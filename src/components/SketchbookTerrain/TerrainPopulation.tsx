import { useCallback, useEffect, useMemo, useRef, type RefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { activeWorld, outerTerrain } from './terrainCache.ts'
import { clearings, farTreeCount, inside } from './region.ts'
import { WORLDS } from './worlds.ts'
import type { PlacedObject } from './placement.ts'
import { population } from './population.ts'
import {
  acacia, broadleaf, cactus, campusTree, farAcacia, farPine, pine, plantMaterial, reed, speciesOf, treeSize, type Species,
} from './vegetation.ts'
import { look } from './look.ts'
import { signals } from './worldSignals.ts'
import Scatter, { type Ground, type Write } from './Scatter'
import Landmarks from './Landmarks'
import Animals from './animals/Animals'
import { campusFor } from './campus/gate.ts'

const UP = new THREE.Vector3(0, 1, 0)

interface TerrainPopulationProps {
  trees: PlacedObject[]
  isMobile: boolean
  revision: RefObject<number>
  getDeformOffset: (worldX: number, worldZ: number) => number
  animalsRef: RefObject<THREE.Group | null>
  carriedRef: RefObject<THREE.Mesh | null>
}
const MODELS: Record<Species, (snow: boolean) => THREE.BufferGeometry> = {
  pine, broadleaf: () => broadleaf(), acacia: () => acacia(), cactus: () => cactus(),
}
const AUTUMN = ['#e08a3c', '#e6c24c', '#8cb552', '#c9623a']

function Trees({ trees, ...ground }: Ground & { trees: PlacedObject[] }) {
  const { kind } = activeWorld()
  // A broadleaf tree is in autumn colours, except on the campus, where the season of the seed colours it.
  const leaves = campusFor(activeWorld())?.foliage() ?? AUTUMN
  const groups = useMemo(() => {
    const bySpecies = new Map<Species, PlacedObject[]>()
    for (const tree of trees) {
      const species = speciesOf(tree, kind)
      const group = bySpecies.get(species)
      if (group) group.push(tree)
      else bySpecies.set(species, [tree])
    }
    return [...bySpecies].map(([species, placements]) => ({ species, placements, geometry: kind === 3 ? campusTree() : MODELS[species](kind === 2) }))
  }, [trees, kind])
  const write = useCallback<Write>((tree, out, index) => {
    const size = treeSize(tree)
    const species = speciesOf(tree, kind)
    out.scale.set(size, size * (.9 + .24 * ((index * 7) % 5) / 4), size)
    if (species === 'broadleaf') out.color.set(leaves[index % leaves.length])
    else if (species === 'cactus') out.color.set('#6f9a58')
    else if (species === 'acacia') out.color.set('#8f9a45').offsetHSL(0, 0, (tree.sample.moisture - .5) * .08)
    else out.color.set(WORLDS[kind].trees).offsetHSL((tree.sample.moisture - .5) * .05, .06, .05 + tree.sample.meadow * .05)
  }, [kind, leaves])
  return groups.map(group => (
    <Scatter key={group.species} {...ground} placements={group.placements} geometry={group.geometry}
      sway={group.species === 'cactus' ? 0 : .34} doubleSided write={write} />
  ))
}

// The forest on the slopes outside the valley. It never moves, so it is written once. It surrounds the valley, so
// some of it is always in view and the renderer does not test it against the camera. The nearest of these trees
// stand in the band that a visitor can walk through, and region.ts lists their trunks as obstacles.
function FarTrees({ isMobile }: { isMobile: boolean }) {
  const { kind } = activeWorld()
  const trees = outerTerrain()?.trees
  const count = farTreeCount(isMobile)
  const geometry = useMemo(() => {
    const model = kind === 1 ? farAcacia() : farPine(kind === 2)
    // The far slopes take the sun as the sky gives it, so every instance is fully lit.
    model.setAttribute('lit', new THREE.InstancedBufferAttribute(new Float32Array(count).fill(1), 1))
    return model
  }, [kind, count])
  const material = useMemo(() => plantMaterial(.3, true), [])
  useEffect(() => () => {
    geometry.dispose()
    material.dispose()
  }, [geometry, material])
  const place = useCallback((instances: THREE.InstancedMesh | null) => {
    if (!instances || !trees) return
    const matrix = new THREE.Matrix4(), position = new THREE.Vector3(), quaternion = new THREE.Quaternion()
    const scale = new THREE.Vector3(), colour = new THREE.Color()
    // A tree that would stand in a story place is drawn with no size.
    const open = clearings()
    for (let i = 0; i < count; i++) {
      const size = inside(open, trees[i * 4], trees[i * 4 + 2]) ? 0 : trees[i * 4 + 3]
      position.set(trees[i * 4], trees[i * 4 + 1] - .2, trees[i * 4 + 2])
      quaternion.setFromAxisAngle(UP, i * 2.4)
      scale.set(size, size * (.9 + .3 * ((i * 7) % 5) / 4), size)
      instances.setMatrixAt(i, matrix.compose(position, quaternion, scale))
      if (kind === 1) colour.set('#8f9a45')
      else colour.set(WORLDS[kind].trees).offsetHSL(((i * 13) % 7 - 3) * .006, .05, .04)
      instances.setColorAt(i, colour)
    }
    instances.instanceMatrix.needsUpdate = true
    if (instances.instanceColor) instances.instanceColor.needsUpdate = true
  }, [trees, count, kind])
  if (!count) return null
  return <instancedMesh ref={place} args={[geometry, material, count]} frustumCulled={false} />
}

// Advances the shared clock and the gusts, and reports how enclosed by trees the camera is.
function Weather({ trees }: { trees: PlacedObject[] }) {
  const { uniforms } = look()
  const checked = useRef(0)
  useFrame(({ clock, camera }) => {
    const time = clock.elapsedTime
    uniforms.uTime.value = time
    // Three slow waves of different periods give gusts that never quite repeat.
    const swell = .5 * Math.sin(time * .23) + .34 * Math.sin(time * .61 + 1.3) + .2 * Math.sin(time * 1.37)
    const gust = Math.max(0, swell) ** 1.4
    const wind = uniforms.uWind.value as THREE.Vector4
    wind.w = gust
    signals.wind.x = wind.x
    signals.wind.z = wind.y
    signals.wind.strength = wind.z
    signals.wind.gust = gust
    if (time - checked.current < .4) return
    checked.current = time
    let cover = 0
    for (const tree of trees) {
      const dx = tree.position.x - camera.position.x, dz = tree.position.z - camera.position.z
      const near = dx * dx + dz * dz
      if (near < 144 && camera.position.y - tree.position.y < 9) cover += 1 - near / 144
    }
    signals.shelter = Math.min(1, cover / 3.5)
  })
  return null
}

/**
 * Everything that stands on the terrain. Placement is seeded and reads the undeformed terrain, so a world looks the
 * same on every visit. Phones get about a quarter of the small plants. GroundCover draws the grass and flowers, and
 * Scenery draws the shrubs, rocks, logs, and litter.
 */
export default function TerrainPopulation({ trees, isMobile, getDeformOffset, revision, animalsRef, carriedRef }: TerrainPopulationProps) {
  const things = useMemo(() => population(isMobile), [isMobile])
  const reeds = useMemo(() => reed(), [])
  // Reeds take the colour of the bank they stand on.
  const paintReeds = useCallback<Write>((_stalk, out) => {
    const { uGrass, uFloor } = look().uniforms
    out.color.copy(uGrass.value).lerp(uFloor.value, .3)
  }, [])
  const ground = { getDeformOffset, revision }

  return (
    <>
      <Weather trees={trees} />
      <Trees trees={trees} {...ground} />
      <FarTrees isMobile={isMobile} />
      <Scatter {...ground} placements={things.reeds} geometry={reeds} sway={.3} part={.5} doubleSided overlay write={paintReeds} />
      <Landmarks {...ground} />
      <Animals isMobile={isMobile} trees={trees} animalsRef={animalsRef} carriedRef={carriedRef} getDeformOffset={getDeformOffset} />
    </>
  )
}
