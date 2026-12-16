import { useRef, useMemo, useEffect, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { terrainVertexShader } from './shaders/terrainVertex'
import { terrainFragmentShader } from './shaders/terrainFragment'
import type { PlacedObject } from './placement.ts'
import { activeWorld, groundHeight, outerOcclusion, terrainGrid, terrainShade } from './terrainCache.ts'
import { look } from './look.ts'
import { population } from './population.ts'
import { castShadows } from './vegetation.ts'
import { hitTerrain } from './terrainRay.ts'
import type { TerrainHeightSampler } from './sketchbookCamera.ts'
import { TERRAIN_WORLD_SIZE, TERRAIN_SEGMENTS, bakeShade, terrainSlopes } from './terrainField.ts'
import { BRUSH_UNIT, DEFORM_SIZE, DEFORM_WORLD_STRENGTH, brushCells, type BrushMode } from './terrainDeformation.ts'
import type { TerrainDeformation } from './useTerrainDeformation'
import type { PointerState } from './useSketchbookInput'
import { signals } from './worldSignals.ts'
import { campusFor } from './campus/gate.ts'

/** Shortest time between two brush stamps, in seconds. */
const BRUSH_INTERVAL = 0.016

interface TerrainProps {
  focus: RefObject<THREE.Vector3 | THREE.Mesh | null>
  trees: PlacedObject[]
  isMobile: boolean
  pointerRef: RefObject<PointerState>
  heightAt: TerrainHeightSampler
  brushEnabled: boolean
  brushActiveRef: RefObject<boolean>
  brushMode: BrushMode
  radius: number
  brushStrength: number
  deformation: TerrainDeformation
}

export default function Terrain({
  focus,
  trees,
  isMobile,
  pointerRef,
  heightAt,
  brushEnabled,
  brushActiveRef,
  brushMode,
  radius,
  brushStrength,
  deformation,
}: TerrainProps) {
  const { raycaster, camera } = useThree()

  const campus = campusFor(activeWorld())
  const lawn = useMemo(() => {
    if (!deformation.mask) return null
    const pixels = Uint8Array.from(deformation.mask, value => Math.round(value * 255))
    const mask = new THREE.DataTexture(pixels, DEFORM_SIZE, DEFORM_SIZE, THREE.RedFormat)
    mask.minFilter = mask.magFilter = THREE.LinearFilter
    mask.needsUpdate = true
    return mask
  }, [deformation.mask])
  useEffect(() => () => lawn?.dispose(), [lawn])

  const field = terrainGrid()!
  const slope = useMemo(() => terrainSlopes(field), [field])
  // Sunlight per vertex: 0 where a mountain blocks the sun. A fresh copy, because sculpting rewrites it.
  const sunlight = useMemo(() => terrainShade()?.slice() ?? new Float32Array(field.length / 4).fill(1), [field])
  const shadows = useMemo(
    () => castShadows(trees, activeWorld().kind, population(isMobile).rocks, look().atmosphere.sun),
    [trees, isMobile],
  )
  const uniforms = useMemo(() => ({
    ...look().uniforms,
    uLawn: { value: lawn },
    uBrush: { value: new THREE.Vector3() },
    uWorldSize: { value: TERRAIN_WORLD_SIZE },
    uDeformationMap: { value: deformation.getTexture() },
    uDeformStrength: { value: DEFORM_WORLD_STRENGTH },
    uShadows: { value: shadows },
  }), [deformation, shadows, lawn])

  const material = useMemo(() => new THREE.ShaderMaterial({
    defines: lawn ? { CAMPUS: 1 } : {},
    vertexShader: terrainVertexShader,
    fragmentShader: terrainFragmentShader,
    uniforms,
  }), [uniforms, lawn])

  useEffect(() => {
    return () => { material.dispose() }
  }, [material])
  useEffect(() => () => shadows.dispose(), [shadows])

  // Mountains that the visitor raises cast shadows too. Bake them again a moment after the ground stops changing.
  const sunlightAttribute = useRef<THREE.BufferAttribute>(null)
  const baked = useRef({ revision: deformation.revision.current, changedAt: 0, pending: false })

  const lastStamp = useRef(0)
  const hit = useRef(new THREE.Vector3())
  const pointerNdc = useRef(new THREE.Vector2())

  useFrame(({ clock }, delta) => {
    const now = clock.elapsedTime

    // Short taps can begin and end between two rendered frames.
    const first = pointerRef.current.pendingStamp
    pointerRef.current.pendingStamp = false
    const painting = brushEnabled && (brushActiveRef.current || first)
    if (first || !painting) deformation.endStroke()
    uniforms.uBrush.value.z = 0
    signals.brush.active = false
    if (brushEnabled && (pointerRef.current.active || first)) {
      pointerNdc.current.set(
        pointerRef.current.x * 2 - 1,
        -(pointerRef.current.y * 2 - 1)
      )
      raycaster.setFromCamera(pointerNdc.current, camera)
      if (hitTerrain(raycaster.ray, heightAt, hit.current, campus?.roofAt)) {
        const u = .5 + hit.current.x / TERRAIN_WORLD_SIZE, v = .5 - hit.current.z / TERRAIN_WORLD_SIZE
        const allowed = !deformation.mask || deformation.mask[Math.floor(v * DEFORM_SIZE) * DEFORM_SIZE + Math.floor(u * DEFORM_SIZE)] > 0
        const reach = radius * BRUSH_UNIT
        if (allowed) uniforms.uBrush.value.set(hit.current.x, hit.current.z, reach)
        Object.assign(signals.brush, { x: hit.current.x, z: hit.current.z, radius: reach, active: painting && allowed, mode: brushMode })
        if (allowed && painting && (first || now - lastStamp.current > BRUSH_INTERVAL)) {
          // A stamp carries the time since the last one, so a stroke builds at the same rate at any frame rate.
          // A short tap should leave a visible mark even with the gentler lawn tools.
          const pace = first ? (campus ? 5 : 1) : Math.min(3, (now - lastStamp.current) * 60)
          lastStamp.current = now
          if (focus.current instanceof THREE.Vector3) focus.current.copy(hit.current)
          else focus.current = hit.current.clone()
          deformation.applyBrush(u, v, brushMode, brushStrength * pace, brushCells(radius))
        }
      }
    }
    deformation.update(delta)

    // The small changes in lawn slope use vertex normals and keep the baked building shadows.
    if (campus) return
    const state = baked.current
    if (state.revision !== deformation.revision.current) {
      state.revision = deformation.revision.current
      state.changedAt = now
      state.pending = true
    } else if (state.pending && !painting && now - state.changedAt > .22 && sunlightAttribute.current) {
      state.pending = false
      bakeShade((x, z) => groundHeight(x, z) + deformation.getDeformOffset(x, z), look().atmosphere.sun, outerOcclusion(), sunlight)
      sunlightAttribute.current.needsUpdate = true
    }
  })

  // The plane is built in xy and rotated to lie flat. The vertex shader displaces it along local z.
  return (
    <mesh frustumCulled={false} rotation={[-Math.PI / 2, 0, 0]} material={material}>
      <planeGeometry args={[TERRAIN_WORLD_SIZE, TERRAIN_WORLD_SIZE, TERRAIN_SEGMENTS, TERRAIN_SEGMENTS]}>
        <bufferAttribute attach="attributes-field" args={[field, 4]} />
        <bufferAttribute attach="attributes-slope" args={[slope, 2]} />
        <bufferAttribute ref={sunlightAttribute} attach="attributes-shade" args={[sunlight, 1]} />
      </planeGeometry>
    </mesh>
  )
}
