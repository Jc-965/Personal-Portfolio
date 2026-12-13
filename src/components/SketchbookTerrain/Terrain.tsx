import { useRef, useMemo, useEffect, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { terrainVertexShader } from './shaders/terrainVertex'
import { terrainFragmentShader } from './shaders/terrainFragment'
import { TERRAIN_WORLD_SIZE } from './terrainField.ts'
import { DEFORM_WORLD_STRENGTH, type BrushMode } from './terrainDeformation.ts'
import type { TerrainDeformation } from './useTerrainDeformation'
import type { PointerState } from './useSketchbookInput'

const TERRAIN_SEGMENTS = 148
/** Shortest time between two brush stamps, in seconds. */
const BRUSH_INTERVAL = 0.016

interface TerrainProps {
  pointerRef: RefObject<PointerState>
  meshRef: RefObject<THREE.Mesh | null>
  brushEnabled: boolean
  brushActiveRef: RefObject<boolean>
  brushMode: BrushMode
  brushStrength: number
  deformation: TerrainDeformation
}

export default function Terrain({
  pointerRef,
  meshRef,
  brushEnabled,
  brushActiveRef,
  brushMode,
  brushStrength,
  deformation,
}: TerrainProps) {
  const { raycaster, camera } = useThree()

  const uniforms = useMemo(() => ({
    uTime: { value: 0 },
    uDeformationMap: { value: deformation.getTexture() },
    uDeformStrength: { value: DEFORM_WORLD_STRENGTH },
  }), [deformation])

  const material = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: terrainVertexShader,
    fragmentShader: terrainFragmentShader,
    uniforms,
    side: THREE.DoubleSide,
  }), [uniforms])

  useEffect(() => {
    return () => { material.dispose() }
  }, [material])

  const lastStamp = useRef(0)
  const pointerNdc = useRef(new THREE.Vector2())

  useFrame(({ clock }) => {
    const now = clock.getElapsedTime()
    uniforms.uTime.value = now
    deformation.update()

    // While the brush is held, stamp it where the pointer ray meets the terrain.
    if (
      brushEnabled &&
      brushActiveRef.current &&
      pointerRef.current.active &&
      now - lastStamp.current > BRUSH_INTERVAL &&
      meshRef.current
    ) {
      lastStamp.current = now
      pointerNdc.current.set(
        pointerRef.current.x * 2 - 1,
        -(pointerRef.current.y * 2 - 1)
      )
      raycaster.setFromCamera(pointerNdc.current, camera)
      const intersects = raycaster.intersectObject(meshRef.current)
      if (intersects.length > 0 && intersects[0].uv) {
        deformation.applyBrush(intersects[0].uv.x, intersects[0].uv.y, brushMode, brushStrength)
      }
    }
  })

  // The plane is built in xy and rotated to lie flat. The vertex shader displaces it along local z.
  return (
    <mesh ref={meshRef} rotation={[-Math.PI / 2, 0, 0]} material={material}>
      <planeGeometry args={[TERRAIN_WORLD_SIZE, TERRAIN_WORLD_SIZE, TERRAIN_SEGMENTS, TERRAIN_SEGMENTS]} />
    </mesh>
  )
}
