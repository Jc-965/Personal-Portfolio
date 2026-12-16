import { useCallback, useEffect, useMemo, useRef, type RefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { activeWorld, outerTerrain } from './terrainCache.ts'
import { FAR_TREE_LIMIT } from './terrainField.ts'
import { WORLDS } from './worlds.ts'
import type { PlacedObject } from './placement.ts'
import { population } from './population.ts'
import {
  acacia, boulder, broadleaf, cactus, farAcacia, farPine, flower, grassTuft, log, pine, plantMaterial, reed, shrub,
  speciesOf, treeSize, type Species,
} from './vegetation.ts'
import { look } from './look.ts'
import { signals } from './worldSignals.ts'
import Scatter, { type Ground, type Write } from './Scatter'
import Landmarks from './Landmarks'
import Animals from './animals/Animals'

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
  const groups = useMemo(() => {
    const bySpecies = new Map<Species, PlacedObject[]>()
    for (const tree of trees) {
      const species = speciesOf(tree, kind)
      bySpecies.set(species, [...(bySpecies.get(species) ?? []), tree])
    }
    return [...bySpecies].map(([species, placements]) => ({ species, placements, geometry: MODELS[species](kind === 2) }))
  }, [trees, kind])
  const write = useCallback<Write>((tree, out, index) => {
    const size = treeSize(tree)
    const species = speciesOf(tree, kind)
    out.scale.set(size, size * (.9 + .24 * ((index * 7) % 5) / 4), size)
    if (species === 'broadleaf') out.color.set(AUTUMN[index % AUTUMN.length])
    else if (species === 'cactus') out.color.set('#6f9a58')
    else if (species === 'acacia') out.color.set('#8f9a45').offsetHSL(0, 0, (tree.sample.moisture - .5) * .08)
    else out.color.set(WORLDS[kind].trees).offsetHSL((tree.sample.moisture - .5) * .05, .06, .05 + tree.sample.meadow * .05)
  }, [kind])
  return groups.map(group => (
    <Scatter key={group.species} {...ground} placements={group.placements} geometry={group.geometry}
      sway={group.species === 'cactus' ? 0 : .34} doubleSided write={write} />
  ))
}

const FLOWERS = [
  ['#fff4dc', '#ffd24a', '#f39ac0', '#b99cf2'],
  ['#ff9a3d', '#ffd24a', '#e9609e', '#fff0d0'],
  ['#ffffff', '#a9d0ff', '#c4a9f5', '#ffe58a'],
]

// The forest on the slopes outside the valley. It never moves, so it is written once. It surrounds the valley, so
// some of it is always in view and the renderer does not test it against the camera.
function FarTrees({ isMobile }: { isMobile: boolean }) {
  const { kind } = activeWorld()
  const trees = outerTerrain()?.trees
  const count = Math.min(isMobile ? 260 : FAR_TREE_LIMIT, trees ? trees.length / 4 : 0)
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
    for (let i = 0; i < count; i++) {
      const size = trees[i * 4 + 3]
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
 * same on every visit. Phones get about a quarter of the small plants.
 */
export default function TerrainPopulation({ trees, isMobile, getDeformOffset, revision, animalsRef, carriedRef }: TerrainPopulationProps) {
  const { kind } = activeWorld()
  const things = useMemo(() => population(isMobile), [isMobile])
  const models = useMemo(() => ({
    grass: grassTuft(), flower: flower(), reed: reed(), shrub: shrub(), rock: boulder(), log: log(),
  }), [])
  const paint = useMemo(() => {
    const { uGrass, uMeadow, uRock, uRockAlt, uFloor } = look().uniforms
    const tilt = new THREE.Euler()
    // A tuft takes the colour the ground has under it, a little lighter, so grass reads as the ground's texture.
    const step = (from: number, to: number, value: number) => THREE.MathUtils.smoothstep(value, from, to)
    const grass: Write = (blade, out) => {
      const { meadow, moisture, drainage } = blade.sample
      const wet = Math.min(1, moisture * .8 + drainage * .54)
      const size = .75 + .3 * blade.scale
      out.scale.set(size, size * (.9 + moisture * .5), size)
      out.color.copy(uFloor.value).lerp(uGrass.value, step(.1, .46, meadow + (1 - wet) * .24))
        .lerp(uMeadow.value, step(.48, .8, meadow)).offsetHSL(0, .02, .015 + (blade.rotation % 1) * .03)
    }
    const flowers: Write = (bloom, out, index) => {
      out.scale.setScalar(bloom.scale * 1.35)
      out.color.set(FLOWERS[kind][(index * 7 + Math.floor(Math.abs(bloom.position.x) * .12)) % 4])
    }
    const reeds: Write = (_stalk, out) => {
      out.color.copy(uGrass.value).lerp(uFloor.value, .3)
    }
    const shrubs: Write = (bush, out) => {
      out.scale.set(bush.scale * 1.25, bush.scale * 1.05, bush.scale * 1.25)
      out.color.copy(uFloor.value).lerp(uGrass.value, .35 + bush.sample.meadow * .4)
      if (kind === 1) out.color.offsetHSL(-.02, -.08, .04)
    }
    const rocks: Write = (rock, out) => {
      out.position.y += .12 * rock.scale
      out.quaternion.setFromEuler(tilt.set(rock.rotation * .2, rock.rotation, rock.rotation * .13))
      out.scale.set(rock.scale * 1.05, rock.scale * .72, rock.scale * .92)
      out.color.copy(uRock.value).lerp(uRockAlt.value, rock.rotation % 1).offsetHSL(0, 0, .04)
    }
    const logs: Write = (trunk, out) => {
      out.position.y += .12
      out.scale.set(1.5 + trunk.scale * 1.3, 1 + trunk.scale * .2, 1 + trunk.scale * .2)
    }
    return { grass, flowers, reeds, shrubs, rocks, logs }
  }, [kind])
  const ground = { getDeformOffset, revision }

  return (
    <>
      <Weather trees={trees} />
      <Trees trees={trees} {...ground} />
      <FarTrees isMobile={isMobile} />
      <Scatter {...ground} placements={things.grass} geometry={models.grass} sway={.16} part={.3} doubleSided overlay write={paint.grass} />
      <Scatter {...ground} placements={things.flowers} geometry={models.flower} sway={.12} part={.28} doubleSided overlay write={paint.flowers} />
      <Scatter {...ground} placements={things.reeds} geometry={models.reed} sway={.3} part={.5} doubleSided overlay write={paint.reeds} />
      <Scatter {...ground} placements={things.shrubs} geometry={models.shrub} sway={.05} write={paint.shrubs} />
      <Scatter {...ground} placements={things.rocks} geometry={models.rock} sway={0} write={paint.rocks} />
      <Scatter {...ground} placements={things.logs} geometry={models.log} sway={0} write={paint.logs} />
      <Landmarks {...ground} />
      <Animals isMobile={isMobile} trees={trees} animalsRef={animalsRef} carriedRef={carriedRef} getDeformOffset={getDeformOffset} />
    </>
  )
}
