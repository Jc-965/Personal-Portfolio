import { useRef, useEffect, useCallback, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { PointerState } from '../useSketchbookInput'

export type SketchCursorState = 'default' | 'grab' | 'grabbing'
export type AnimalInteractionKind = 'pick' | 'drop'

/** Seconds between two hover raycasts. */
const HOVER_INTERVAL = 0.016
/** How far a picked-up animal is lifted above where it stood. */
const LIFT_OFFSET = 3

interface AnimalInteractionProps {
  animalsRef: RefObject<THREE.Group | null>
  terrainRef: RefObject<THREE.Mesh | null>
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
 */
export default function AnimalInteraction({
  animalsRef,
  terrainRef,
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
    if (!terrainRef.current || !setRayFromClient(clientX, clientY)) return null
    const terrainHits = raycaster.intersectObject(terrainRef.current)
    return terrainHits.length > 0 ? terrainHits[0].point.clone() : null
  }, [raycaster, setRayFromClient, terrainRef])

  // Let go of a carried animal when the interaction is switched off.
  useEffect(() => {
    if (enabled) return
    const carried = carriedRef.current
    const restingPosition = carried?.userData.basePosition as THREE.Vector3 | undefined
    if (carried && restingPosition) {
      carried.position.copy(restingPosition)
    }
    carriedRef.current = null
    hoveredRef.current = null
    onCursorChange('default')
  }, [carriedRef, enabled, onCursorChange])

  useFrame(({ clock }) => {
    if (!enabled) return

    const now = clock.getElapsedTime()
    if (now - lastCheck.current < HOVER_INTERVAL) return
    lastCheck.current = now

    if (!pointerRef.current.active || !animalsRef.current) return

    pointerNdc.current.set(
      pointerRef.current.x * 2 - 1,
      -(pointerRef.current.y * 2 - 1),
    )
    raycaster.setFromCamera(pointerNdc.current, camera)

    if (carriedRef.current && terrainRef.current) {
      carryPlane.current.set(carryPlane.current.normal, -carryHeight.current)
      const hit = raycaster.ray.intersectPlane(carryPlane.current, planeHit.current)
      if (hit) {
        lerpTarget.current.set(hit.x, carryHeight.current, hit.z)
        carriedRef.current.position.lerp(lerpTarget.current, 0.6)

        const terrainHits = raycaster.intersectObject(terrainRef.current)
        if (terrainHits.length > 0) {
          if (!terrainHitRef.current) terrainHitRef.current = new THREE.Vector3()
          terrainHitRef.current.copy(terrainHits[0].point)
        }
      }
      return
    }

    const intersects = raycaster.intersectObjects(animalsRef.current.children, false)
    if (intersects.length > 0) {
      const mesh = intersects[0].object as THREE.Mesh
      if (hoveredRef.current !== mesh) {
        hoveredRef.current = mesh
        onCursorChange('grab')
      }
    } else if (hoveredRef.current) {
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

      event.preventDefault()
      if (carriedRef.current) {
        const hit = getTerrainPointAtPoint(event.clientX, event.clientY) ?? terrainHitRef.current
        if (hit) {
          // Animals.tsx adopts userData.basePosition as the animal's new home on its next frame.
          const dropped = new THREE.Vector3(hit.x, hit.y + 0.35, hit.z)
          carriedRef.current.position.copy(dropped)
          carriedRef.current.userData.basePosition = dropped.clone()
        }
        carriedRef.current = null
        hoveredRef.current = null
        onCursorChange('default')
        onInteraction('drop', event.clientX, event.clientY)
      } else {
        const directHit = getAnimalAtPoint(event.clientX, event.clientY) ?? hoveredRef.current
        if (!directHit) return
        hoveredRef.current = directHit
        carriedRef.current = directHit
        carryHeight.current = directHit.position.y + LIFT_OFFSET
        onCursorChange('grabbing')
        onInteraction('pick', event.clientX, event.clientY)
      }
    }

    target.addEventListener('pointerdown', onPointerDown)
    return () => target.removeEventListener('pointerdown', onPointerDown)
  }, [carriedRef, enabled, eventTargetRef, getAnimalAtPoint, getTerrainPointAtPoint, onCursorChange, onInteraction])

  return null
}
