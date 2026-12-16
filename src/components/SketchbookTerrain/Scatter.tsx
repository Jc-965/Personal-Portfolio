import { useCallback, useEffect, useMemo, useRef, type RefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { PlacedObject } from './placement.ts'
import { sunlightAt } from './population.ts'
import { plantMaterial } from './vegetation.ts'

const UP = new THREE.Vector3(0, 1, 0)

/** The sculpted height offset at a world position, and a counter that goes up whenever the ground changes. */
export interface Ground {
  getDeformOffset: (worldX: number, worldZ: number) => number
  revision: RefObject<number>
}

export interface Instance {
  position: THREE.Vector3
  quaternion: THREE.Quaternion
  scale: THREE.Vector3
  color: THREE.Color
}
/** Adjusts one instance. It arrives seated on the undeformed ground, turned to its yaw, at its own scale, in white. */
export type Write = (item: PlacedObject, out: Instance, index: number) => void

interface ScatterProps extends Ground {
  placements: PlacedObject[]
  geometry: THREE.BufferGeometry
  /** How far the top of the model moves in a full gust, in world units. */
  sway: number
  doubleSided?: boolean
  /** How far the top of a low plant leans away from the walker, in world units. */
  part?: number
  /** Draw last and leave the depth buffer alone. Small plants use it, so the ink pass does not outline every blade. */
  overlay?: boolean
  write: Write
}

/**
 * Draws every placement of one model in a single call. Each instance keeps its seat on the ground as the visitor
 * sculpts, and the instance buffers are left alone on frames without an edit.
 */
export default function Scatter({ placements, geometry, sway, doubleSided, part = 0, overlay, write, getDeformOffset, revision }: ScatterProps) {
  const seen = useRef(-1)
  const mesh = useRef<THREE.InstancedMesh | null>(null)
  // The height of each instance on the undeformed ground.
  const rest = useMemo(() => new Float32Array(placements.length), [placements])
  const material = useMemo(() => {
    const plant = plantMaterial(sway, doubleSided, part)
    plant.depthWrite = !overlay
    return plant
  }, [sway, doubleSided, part, overlay])
  useEffect(() => () => {
    geometry.dispose()
    material.dispose()
  }, [geometry, material])

  useFrame(() => {
    const instances = mesh.current
    if (!instances || seen.current === revision.current) return
    seen.current = revision.current
    const matrix = instances.instanceMatrix.array
    for (let i = 0; i < rest.length; i++) {
      const p = i * 16 + 12
      matrix[p + 1] = rest[i] + getDeformOffset(matrix[p], matrix[p + 2])
    }
    instances.instanceMatrix.needsUpdate = true
    // The bounds follow the sculpted ground, with room for the wind and for plants that lean from the walker.
    instances.computeBoundingSphere()
    instances.boundingSphere!.radius += sway + part + .5
  })

  const place = useCallback((instances: THREE.InstancedMesh | null) => {
    mesh.current = instances
    seen.current = -1
    if (!instances) return
    const out: Instance = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), scale: new THREE.Vector3(), color: new THREE.Color() }
    const matrix = new THREE.Matrix4()
    const lit = new Float32Array(placements.length)
    placements.forEach((item, index) => {
      out.position.copy(item.position)
      out.quaternion.setFromAxisAngle(UP, item.rotation)
      out.scale.setScalar(item.scale)
      out.color.set('#ffffff')
      write(item, out, index)
      rest[index] = out.position.y
      lit[index] = sunlightAt(item.position.x, item.position.z)
      matrix.compose(out.position, out.quaternion, out.scale)
      instances.setMatrixAt(index, matrix)
      instances.setColorAt(index, out.color)
    })
    geometry.setAttribute('lit', new THREE.InstancedBufferAttribute(lit, 1))
    instances.instanceMatrix.needsUpdate = true
    if (instances.instanceColor) instances.instanceColor.needsUpdate = true
  }, [placements, geometry, write, rest])

  if (!placements.length) return null
  return <instancedMesh ref={place} args={[geometry, material, placements.length]} renderOrder={overlay ? 101 : 0} />
}
