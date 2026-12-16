import { useRef, useEffect, useCallback, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { hitTerrain } from '../terrainRay.ts'
import type { TerrainHeightSampler } from '../sketchbookCamera.ts'
import type { PointerState } from '../useSketchbookInput'

export type SketchCursorState = 'default' | 'grab' | 'grabbing'
export type AnimalInteractionKind = 'pick' | 'drop'

/** Seconds between two hover raycasts. */
const HOVER_INTERVAL = 0.016
/** How far a picked-up animal is lifted above where it stood. */
const LIFT_OFFSET = 3

interface AnimalInteractionProps {
  focus: RefObject<THREE.Vector3 | THREE.Mesh | null>
  animalsRef: RefObject<THREE.Group | null>
  heightAt: TerrainHeightSampler
  /** The element that receives pointer events for the scene. */
  eventTargetRef: RefObject<HTMLDivElement | null>
  pointerRef: RefObject<PointerState>
  carriedRef: RefObject<THREE.Mesh | null>
  enabled: boolean
  onCursorChange: (state: SketchCursorState) => void
  onInteraction: (kind: AnimalInteractionKind, x: number, y: number) => void
}

/**
 * Lets the visitor pick up an animal with one press and set it down with the next. A carried animal follows the
 * pointer on a horizontal plane at its lifted height, and is dropped onto the terrain under the pointer.
 *
 * The animal under the pointer has `userData.hovered` set, which Animals.tsx reads to turn its head to the camera.
 */
export default function AnimalInteraction({
  focus,
  animalsRef,
  heightAt,
  eventTargetRef,
  pointerRef,
  carriedRef,
  enabled,
  onCursorChange,
  onInteraction,
}: AnimalInteractionProps) {
  const { camera, raycaster } = useThree()
  const hoveredRef = useRef<THREE.Mesh | null>(null)
  const lastCheck = useRef(0)
  const pointerNdc = useRef(new THREE.Vector2())
  // The last terrain point under the pointer while carrying. A drop falls back to it when its own ray misses.
  const ground = useRef(new THREE.Vector3())
  const terrainHitRef = useRef<THREE.Vector3 | null>(null)
  const lerpTarget = useRef(new THREE.Vector3())
  const carryPlane = useRef(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0))
  const planeHit = useRef(new THREE.Vector3())
  const carryHeight = useRef(0)

  const setRayFromClient = useCallback((clientX: number, clientY: number) => {
    const target = eventTargetRef.current
    if (!target) return false

    const rect = target.getBoundingClientRect()
    pointerNdc.current.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -(((clientY - rect.top) / rect.height) * 2 - 1),
    )
    raycaster.setFromCamera(pointerNdc.current, camera)
    return true
  }, [camera, eventTargetRef, raycaster])

  const getAnimalAtPoint = useCallback((clientX: number, clientY: number) => {
    if (!animalsRef.current || !setRayFromClient(clientX, clientY)) return null
    const intersects = raycaster.intersectObjects(animalsRef.current.children, false)
    return intersects.length > 0 ? intersects[0].object as THREE.Mesh : null
  }, [animalsRef, raycaster, setRayFromClient])

  const getTerrainPointAtPoint = useCallback((clientX: number, clientY: number) => {
    if (!setRayFromClient(clientX, clientY)) return null
    return hitTerrain(raycaster.ray, heightAt, ground.current) ? ground.current : null
  }, [raycaster, setRayFromClient, heightAt])

  // Let go of a carried animal when the interaction is switched off.
  useEffect(() => {
    if (enabled) return
    const carried = carriedRef.current
    const restingPosition = carried?.userData.basePosition as THREE.Vector3 | undefined
    if (carried && restingPosition) {
      carried.position.copy(restingPosition)
    }
    carriedRef.current = null
    if (hoveredRef.current) hoveredRef.current.userData.hovered = false
    hoveredRef.current = null
    onCursorChange('default')
  }, [carriedRef, enabled, onCursorChange])

  useFrame(({ clock }) => {
    if (!enabled) return

    const now = clock.elapsedTime
    if (now - lastCheck.current < HOVER_INTERVAL) return
    lastCheck.current = now

    if (!pointerRef.current.active || !animalsRef.current) {
      // With no pointer over the scene, the animal that was under it stops looking up.
      if (hoveredRef.current) hoveredRef.current.userData.hovered = false
      return
    }

    pointerNdc.current.set(
      pointerRef.current.x * 2 - 1,
      -(pointerRef.current.y * 2 - 1),
    )
    raycaster.setFromCamera(pointerNdc.current, camera)

    if (carriedRef.current) {
      carryPlane.current.set(carryPlane.current.normal, -carryHeight.current)
      const hit = raycaster.ray.intersectPlane(carryPlane.current, planeHit.current)
      if (hit) {
        lerpTarget.current.set(hit.x, carryHeight.current, hit.z)
        carriedRef.current.position.lerp(lerpTarget.current, 0.6)

        if (hitTerrain(raycaster.ray, heightAt, ground.current)) {
          if (!terrainHitRef.current) terrainHitRef.current = new THREE.Vector3()
          terrainHitRef.current.copy(ground.current)
        }
      }
      return
    }

    const intersects = raycaster.intersectObjects(animalsRef.current.children, false)
    if (intersects.length > 0) {
      const mesh = intersects[0].object as THREE.Mesh
      if (hoveredRef.current !== mesh) {
        if (hoveredRef.current) hoveredRef.current.userData.hovered = false
        hoveredRef.current = mesh
        onCursorChange('grab')
      }
      mesh.userData.hovered = true
    } else if (hoveredRef.current) {
      hoveredRef.current.userData.hovered = false
      hoveredRef.current = null
      onCursorChange('default')
    }
  })

  useEffect(() => {
    if (!enabled) return undefined

    const target = eventTargetRef.current
    if (!target) return undefined

    const onPointerDown = (event: PointerEvent) => {
      const element = event.target as HTMLElement
      if (element.closest('.sketch-ui-surface') || element.closest('.sketch-back-btn')) return

      if (!event.isPrimary || event.button !== 0) return
      if (carriedRef.current) {
        event.preventDefault()
        const hit = getTerrainPointAtPoint(event.clientX, event.clientY) ?? terrainHitRef.current
        if (hit) {
          // Animals.tsx adopts userData.basePosition as the animal's new home on its next frame.
          const dropped = new THREE.Vector3(hit.x, hit.y + 0.35, hit.z)
          focus.current = carriedRef.current
          carriedRef.current.position.copy(dropped)
          carriedRef.current.userData.basePosition = dropped.clone()
        }
        carriedRef.current = null
        if (hoveredRef.current) hoveredRef.current.userData.hovered = false
        hoveredRef.current = null
        onCursorChange('default')
        onInteraction('drop', event.clientX, event.clientY)
      } else {
        const directHit = getAnimalAtPoint(event.clientX, event.clientY) ?? hoveredRef.current
        if (!directHit) return
        event.preventDefault()
        hoveredRef.current = directHit
        directHit.userData.hovered = false
        carriedRef.current = directHit
        carryHeight.current = directHit.position.y + LIFT_OFFSET
        onCursorChange('grabbing')
        onInteraction('pick', event.clientX, event.clientY)
      }
    }

    target.addEventListener('pointerdown', onPointerDown, true)
    return () => target.removeEventListener('pointerdown', onPointerDown, true)
  }, [focus, carriedRef, enabled, eventTargetRef, getAnimalAtPoint, getTerrainPointAtPoint, onCursorChange, onInteraction])

  return null
}
