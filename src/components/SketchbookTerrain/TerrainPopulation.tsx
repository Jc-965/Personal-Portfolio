import { useCallback, useMemo, useRef, useEffect, type RefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { cnoise, remapNoise, type TerrainSample } from './terrainField.ts'
import { createPlacements, type PlacedObject } from './placement.ts'
import Animals from './animals/Animals'

const UP = new THREE.Vector3(0, 1, 0)

// Local density of trees and of open ground: the terrain masks plus one more octave of noise, lower on slopes.
function forestDensity(sample: TerrainSample, x: number, z: number) {
  return sample.forest * 0.72 + remapNoise(cnoise(x * 0.045 + 14.0, z * 0.045 - 3.0)) * 0.38 - sample.slope * 0.42
}

function meadowDensity(sample: TerrainSample, x: number, z: number) {
  return sample.meadow * 0.68 + remapNoise(cnoise(x * 0.038 - 22.0, z * 0.038 + 9.0)) * 0.24 - sample.slope * 0.35
}

function useDisposeOnUnmount(geometry: THREE.BufferGeometry) {
  useEffect(() => {
    return () => {
      geometry.dispose()
    }
  }, [geometry])
}

interface InstanceTransform {
  position: THREE.Vector3
  quaternion: THREE.Quaternion
  euler: THREE.Euler
  scale: THREE.Vector3
  color: THREE.Color
}

/**
 * Ref callback for an instanced mesh that never moves. `write` fills the transform of one placement, and its
 * colour when `colored` is set. The matrices are written as the mesh mounts, before its first frame.
 */
function useStaticInstances(
  placements: PlacedObject[],
  write: (item: PlacedObject, out: InstanceTransform) => void,
  colored = true,
) {
  return useCallback((mesh: THREE.InstancedMesh | null) => {
    if (!mesh) return

    const out: InstanceTransform = {
      position: new THREE.Vector3(),
      quaternion: new THREE.Quaternion(),
      euler: new THREE.Euler(),
      scale: new THREE.Vector3(),
      color: new THREE.Color(),
    }
    const matrix = new THREE.Matrix4()

    placements.forEach((item, index) => {
      write(item, out)
      matrix.compose(out.position, out.quaternion, out.scale)
      mesh.setMatrixAt(index, matrix)
      if (colored) mesh.setColorAt(index, out.color)
    })
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }, [placements, write, colored])
}

function PineTrees({ isMobile, getDeformOffset }: { isMobile: boolean; getDeformOffset: (x: number, z: number) => number }) {
  const count = isMobile ? 18 : 54
  const trunkGeo = useMemo(() => new THREE.CylinderGeometry(0.05, 0.09, 1, 6), [])
  const coneGeo = useMemo(() => new THREE.ConeGeometry(1, 1, 7), [])
  const trunkRef = useRef<THREE.InstancedMesh>(null)
  const botRef = useRef<THREE.InstancedMesh>(null)
  const midRef = useRef<THREE.InstancedMesh>(null)
  const topRef = useRef<THREE.InstancedMesh>(null)
  const smoothDeform = useRef<Float32Array | null>(null)
  const matrix = useMemo(() => new THREE.Matrix4(), [])
  const quaternion = useMemo(() => new THREE.Quaternion(), [])
  const position = useMemo(() => new THREE.Vector3(), [])
  const scale = useMemo(() => new THREE.Vector3(), [])

  useDisposeOnUnmount(trunkGeo)
  useDisposeOnUnmount(coneGeo)

  const treeData = useMemo(() => createPlacements({
    count,
    rangeX: 108,
    rangeZ: 108,
    minDist: isMobile ? 4.4 : 3.8,
    seed: 12345,
    scaleRange: [0.95, 1.7],
    filter: (sample, x, z) => (
      sample.height > -1.6 &&
      sample.height < 11.2 &&
      sample.slope < 0.82 &&
      sample.meadow < 0.84 &&
      forestDensity(sample, x, z) > 0.74
    ),
  }), [count, isMobile])

  useEffect(() => {
    const layers = [botRef.current, midRef.current, topRef.current]
    if (layers.some(layer => !layer)) return

    layers.forEach((layer, layerIndex) => {
      if (!layer) return
      treeData.forEach((tree, index) => {
        const color = new THREE.Color().setHSL(
          THREE.MathUtils.lerp(0.25, 0.33, tree.sample.moisture),
          THREE.MathUtils.lerp(0.32, 0.48, 1 - tree.sample.meadow * 0.7),
          THREE.MathUtils.lerp(0.18 + layerIndex * 0.02, 0.35 + layerIndex * 0.02, tree.sample.moisture),
        )
        layer.setColorAt(index, color)
      })
      if (layer.instanceColor) layer.instanceColor.needsUpdate = true
    })
  }, [treeData])

  // A tree is a trunk and three stacked cones. The matrices are rebuilt every frame so each tree follows the
  // sculpted ground under it, eased so it does not jump while the brush is moving.
  useFrame(() => {
    if (!trunkRef.current) return
    if (!smoothDeform.current || smoothDeform.current.length !== treeData.length) {
      smoothDeform.current = new Float32Array(treeData.length)
    }

    const deformLerp = 0.04
    for (let i = 0; i < treeData.length; i += 1) {
      const tree = treeData[i]
      const rawDeform = getDeformOffset(tree.position.x, tree.position.z)
      smoothDeform.current[i] += (rawDeform - smoothDeform.current[i]) * deformLerp
      const baseY = tree.position.y + smoothDeform.current[i]

      const trunkHeight = 1.7 + tree.scale * 1.25
      const lowerRadius = 0.92 + tree.scale * 0.52
      const lowerHeight = 1.55 + tree.scale * 0.7
      const midRadius = 0.68 + tree.scale * 0.38
      const midHeight = 1.34 + tree.scale * 0.58
      const topRadius = 0.42 + tree.scale * 0.24
      const topHeight = 1.12 + tree.scale * 0.42

      quaternion.setFromAxisAngle(UP, tree.rotation)

      position.set(tree.position.x, baseY + trunkHeight * 0.5, tree.position.z)
      scale.set(1, trunkHeight, 1)
      matrix.compose(position, quaternion, scale)
      trunkRef.current.setMatrixAt(i, matrix)

      if (botRef.current) {
        position.set(tree.position.x, baseY + trunkHeight + lowerHeight * 0.3, tree.position.z)
        scale.set(lowerRadius, lowerHeight, lowerRadius)
        matrix.compose(position, quaternion, scale)
        botRef.current.setMatrixAt(i, matrix)
      }

      if (midRef.current) {
        position.set(tree.position.x, baseY + trunkHeight + lowerHeight * 0.68 + midHeight * 0.3, tree.position.z)
        scale.set(midRadius, midHeight, midRadius)
        matrix.compose(position, quaternion, scale)
        midRef.current.setMatrixAt(i, matrix)
      }

      if (topRef.current) {
        position.set(tree.position.x, baseY + trunkHeight + lowerHeight * 0.68 + midHeight * 0.66 + topHeight * 0.3, tree.position.z)
        scale.set(topRadius, topHeight, topRadius)
        matrix.compose(position, quaternion, scale)
        topRef.current.setMatrixAt(i, matrix)
      }
    }

    trunkRef.current.instanceMatrix.needsUpdate = true
    if (botRef.current) botRef.current.instanceMatrix.needsUpdate = true
    if (midRef.current) midRef.current.instanceMatrix.needsUpdate = true
    if (topRef.current) topRef.current.instanceMatrix.needsUpdate = true
  })

  return (
    <>
      <instancedMesh ref={trunkRef} args={[trunkGeo, undefined, treeData.length]}>
        <meshStandardMaterial color="#8f7451" roughness={0.95} />
      </instancedMesh>
      <instancedMesh ref={botRef} args={[coneGeo, undefined, treeData.length]}>
        <meshStandardMaterial vertexColors roughness={0.86} />
      </instancedMesh>
      <instancedMesh ref={midRef} args={[coneGeo, undefined, treeData.length]}>
        <meshStandardMaterial vertexColors roughness={0.84} />
      </instancedMesh>
      <instancedMesh ref={topRef} args={[coneGeo, undefined, treeData.length]}>
        <meshStandardMaterial vertexColors roughness={0.82} />
      </instancedMesh>
    </>
  )
}

function writeGrassBlade(blade: PlacedObject, out: InstanceTransform) {
  const bladeScale = 0.8 + blade.scale * 1.4 + blade.sample.moisture * 0.35
  out.position.set(blade.position.x, blade.position.y, blade.position.z)
  out.quaternion.setFromAxisAngle(UP, blade.rotation)
  out.scale.set(bladeScale, bladeScale * (1.15 + blade.sample.moisture * 0.35), bladeScale)
  out.color.setHSL(
    THREE.MathUtils.lerp(0.21, 0.3, blade.sample.moisture),
    THREE.MathUtils.lerp(0.34, 0.5, blade.sample.meadow + blade.sample.moisture * 0.3),
    THREE.MathUtils.lerp(0.28, 0.5, blade.sample.moisture + blade.sample.meadow * 0.25),
  )
}

function Grass({ isMobile }: { isMobile: boolean }) {
  const grassCount = isMobile ? 170 : 520
  const bladeGeo = useMemo(() => {
    const shape = new THREE.Shape()
    shape.moveTo(0, 0)
    shape.lineTo(0.05, 0)
    shape.lineTo(0.025, 0.64)
    shape.lineTo(0, 0)
    const geometry = new THREE.ShapeGeometry(shape)
    geometry.rotateX(-Math.PI * 0.1)
    return geometry
  }, [])

  useDisposeOnUnmount(bladeGeo)

  const grassData = useMemo(() => createPlacements({
    count: grassCount,
    rangeX: 108,
    rangeZ: 108,
    minDist: 0.78,
    seed: 33333,
    scaleRange: [0.7, 1.45],
    maxAttemptsMultiplier: 110,
    filter: (sample, x, z) => (
      sample.height > -1.8 &&
      sample.height < 9.8 &&
      sample.slope < 0.78 &&
      (sample.meadow > 0.24 || sample.moisture > 0.42 || meadowDensity(sample, x, z) > 0.62)
    ),
  }), [grassCount])
  const placeInstances = useStaticInstances(grassData, writeGrassBlade)

  return (
    <instancedMesh args={[bladeGeo, undefined, grassData.length]} ref={placeInstances}>
      <meshStandardMaterial vertexColors roughness={0.92} side={THREE.DoubleSide} />
    </instancedMesh>
  )
}

function writeShrub(shrub: PlacedObject, out: InstanceTransform) {
  out.position.set(shrub.position.x, shrub.position.y + 0.45 * shrub.scale, shrub.position.z)
  out.quaternion.setFromAxisAngle(UP, shrub.rotation)
  out.scale.set(0.8 + shrub.scale * 0.7, 0.55 + shrub.scale * 0.45, 0.8 + shrub.scale * 0.7)
  out.color.setHSL(
    THREE.MathUtils.lerp(0.22, 0.31, shrub.sample.moisture),
    THREE.MathUtils.lerp(0.26, 0.42, shrub.sample.forest),
    THREE.MathUtils.lerp(0.2, 0.34, shrub.sample.moisture),
  )
}

function Shrubs({ isMobile }: { isMobile: boolean }) {
  const count = isMobile ? 9 : 28
  const shrubGeo = useMemo(() => new THREE.IcosahedronGeometry(0.55, 0), [])

  useDisposeOnUnmount(shrubGeo)

  const shrubData = useMemo(() => createPlacements({
    count,
    rangeX: 106,
    rangeZ: 106,
    minDist: 2.1,
    seed: 45112,
    scaleRange: [0.75, 1.35],
    filter: (sample, x, z) => (
      sample.height > -1.2 &&
      sample.height < 9.2 &&
      sample.slope < 0.72 &&
      (forestDensity(sample, x, z) > 0.64 || meadowDensity(sample, x, z) > 0.62)
    ),
  }), [count])
  const placeInstances = useStaticInstances(shrubData, writeShrub)

  return (
    <instancedMesh args={[shrubGeo, undefined, shrubData.length]} ref={placeInstances}>
      <meshStandardMaterial vertexColors roughness={0.88} />
    </instancedMesh>
  )
}

function writeRock(rock: PlacedObject, out: InstanceTransform) {
  out.position.set(rock.position.x, rock.position.y + 0.26 * rock.scale, rock.position.z)
  out.quaternion.setFromEuler(out.euler.set(rock.rotation * 0.18, rock.rotation, 0))
  out.scale.set(0.6 + rock.scale * 0.58, 0.42 + rock.scale * 0.34, 0.54 + rock.scale * 0.52)
  out.color.setHSL(0.09, 0.08, THREE.MathUtils.lerp(0.34, 0.54, 1 - rock.sample.moisture * 0.4))
}

function Rocks({ isMobile }: { isMobile: boolean }) {
  const count = isMobile ? 6 : 18
  const rockGeo = useMemo(() => new THREE.DodecahedronGeometry(0.55, 0), [])

  useDisposeOnUnmount(rockGeo)

  const rockData = useMemo(() => createPlacements({
    count,
    rangeX: 110,
    rangeZ: 110,
    minDist: 2.8,
    seed: 99881,
    scaleRange: [0.7, 1.4],
    filter: sample => (
      sample.height > -2.2 &&
      sample.height < 15.0 &&
      (sample.rocky > 0.46 || (sample.slope > 0.38 && sample.moisture < 0.55))
    ),
  }), [count])
  const placeInstances = useStaticInstances(rockData, writeRock)

  return (
    <instancedMesh args={[rockGeo, undefined, rockData.length]} ref={placeInstances}>
      <meshStandardMaterial vertexColors roughness={1} />
    </instancedMesh>
  )
}

function writeLog(log: PlacedObject, out: InstanceTransform) {
  out.position.set(log.position.x, log.position.y + 0.16, log.position.z)
  out.quaternion.setFromEuler(out.euler.set(0, log.rotation, THREE.MathUtils.lerp(-0.08, 0.08, log.sample.slope)))
  out.scale.set(1.4 + log.scale * 1.4, 0.9 + log.scale * 0.18, 0.9 + log.scale * 0.18)
}

function FallenLogs({ isMobile }: { isMobile: boolean }) {
  const count = isMobile ? 3 : 7
  const logGeo = useMemo(() => {
    const geometry = new THREE.CylinderGeometry(0.09, 0.12, 1, 6)
    geometry.rotateZ(Math.PI / 2)
    return geometry
  }, [])

  useDisposeOnUnmount(logGeo)

  const logData = useMemo(() => createPlacements({
    count,
    rangeX: 104,
    rangeZ: 104,
    minDist: 7.2,
    seed: 78231,
    scaleRange: [0.85, 1.6],
    filter: (sample, x, z) => (
      sample.height > -1.0 &&
      sample.height < 7.4 &&
      sample.slope < 0.48 &&
      meadowDensity(sample, x, z) > 0.56 &&
      sample.moisture > 0.22
    ),
  }), [count])
  const placeInstances = useStaticInstances(logData, writeLog, false)

  return (
    <instancedMesh args={[logGeo, undefined, logData.length]} ref={placeInstances}>
      <meshStandardMaterial color="#816342" roughness={0.96} />
    </instancedMesh>
  )
}

interface TerrainPopulationProps {
  isMobile: boolean
  getDeformOffset: (worldX: number, worldZ: number) => number
  animalsRef: RefObject<THREE.Group | null>
  carriedRef: RefObject<THREE.Mesh | null>
}

/**
 * Everything that stands on the terrain. Placement is seeded and reads the undeformed terrain, so the world is the
 * same on every visit. Phones get about a third of the objects.
 */
export default function TerrainPopulation({ isMobile, getDeformOffset, animalsRef, carriedRef }: TerrainPopulationProps) {
  return (
    <group>
      <PineTrees isMobile={isMobile} getDeformOffset={getDeformOffset} />
      <Shrubs isMobile={isMobile} />
      <Grass isMobile={isMobile} />
      <Rocks isMobile={isMobile} />
      <FallenLogs isMobile={isMobile} />
      <Animals isMobile={isMobile} animalsRef={animalsRef} carriedRef={carriedRef} getDeformOffset={getDeformOffset} />
    </group>
  )
}
