import { useRef, useEffect, useCallback, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { hitTerrain } from '../terrainRay.ts'
import type { TerrainHeightSampler } from '../sketchbookCamera.ts'
import type { PointerState } from '../useSketchbookInput'

export type SketchCursorState = 'default' | 'grab' | 'grabbing'
export type AnimalInteractionKind = 'pick' | 'drop' | 'pet'

/** Seconds between two hover checks. */
const HOVER_INTERVAL = 0.016
/** How far a picked-up animal is lifted above where it stood. */
const LIFT_OFFSET = 3
/** A press on an animal that lasts this long picks it up. A shorter one pets it. */
const HOLD_MS = 280
/** A press that moves this many pixels is a drag, which picks the animal up at once. */
const DRAG_SLOP = 9
/** An animal far from the camera is hard to hit, so its target never looks smaller than this, in radians. */
const MIN_TARGET = .016

interface AnimalInteractionProps {
  focus: RefObject<THREE.Vector3 | THREE.Mesh | null>
  /** One handle per animal, as Animals.tsx builds them. */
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

const centre = new THREE.Vector3()

/**
 * The animal that a ray passes through, or null. Each animal is a ball around the middle of its body, which is
 * easier to hit than its outline, and the nearest one along the ray wins.
 */
function animalOnRay(ray: THREE.Ray, handles: THREE.Object3D[]) {
  let found: THREE.Mesh | null = null, nearest = Infinity
  for (const handle of handles) {
    if (handle.userData.hidden) continue
    centre.copy(handle.position)
    centre.y += handle.userData.lift ?? 0
    const along = centre.sub(ray.origin).dot(ray.direction)
    if (along <= 0 || along >= nearest) continue
    const radius = Math.max(handle.userData.reach ?? .5, along * MIN_TARGET)
    if (centre.lengthSq() - along * along < radius * radius) {
      nearest = along
      found = handle as THREE.Mesh
    }
  }
  return found
}

/**
 * Lets the visitor handle the animals while sculpting. A tap pets the animal under the pointer. A press that is
 * held, or dragged, picks it up: it then follows the pointer on a horizontal plane at its lifted height, and the
 * next press sets it down on the terrain under the pointer. An animal that was dragged is set down on release.
 *
 * The animal under the pointer has `userData.hovered` set, which Animals.tsx reads to turn its head to the camera.
 * A pet sets `userData.pet`, and a drop leaves the place in `userData.basePosition`.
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
  // A press on an animal that has not yet become a pet or a pick-up, and the carry that a held press began.
  const press = useRef({ mesh: null as THREE.Mesh | null, pointerId: -1, x: 0, y: 0, timer: 0 })
  const drag = useRef({ pointerId: -1, x: 0, y: 0, moved: false })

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
    return animalOnRay(raycaster.ray, animalsRef.current.children)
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
    window.clearTimeout(press.current.timer)
    press.current.mesh = null
    drag.current.pointerId = -1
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

    const mesh = animalOnRay(raycaster.ray, animalsRef.current.children)
    if (mesh) {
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
    const pending = press.current, carry = drag.current

    const pickUp = (mesh: THREE.Mesh, clientX: number, clientY: number, pointerId: number) => {
      window.clearTimeout(pending.timer)
      pending.mesh = null
      hoveredRef.current = mesh
      mesh.userData.hovered = false
      carriedRef.current = mesh
      carryHeight.current = mesh.position.y + LIFT_OFFSET
      carry.pointerId = pointerId
      carry.x = clientX
      carry.y = clientY
      carry.moved = false
      onCursorChange('grabbing')
      onInteraction('pick', clientX, clientY)
    }

    const setDown = (clientX: number, clientY: number) => {
      const carried = carriedRef.current
      if (!carried) return
      const hit = getTerrainPointAtPoint(clientX, clientY) ?? terrainHitRef.current
      if (hit) {
        // Animals.tsx adopts userData.basePosition as the animal's new home on its next frame.
        const dropped = new THREE.Vector3(hit.x, hit.y + 0.35, hit.z)
        focus.current = carried
        carried.position.copy(dropped)
        carried.userData.basePosition = dropped.clone()
      }
      carriedRef.current = null
      carry.pointerId = -1
      if (hoveredRef.current) hoveredRef.current.userData.hovered = false
      hoveredRef.current = null
      onCursorChange('default')
      onInteraction('drop', clientX, clientY)
    }

    const onPointerDown = (event: PointerEvent) => {
      const element = event.target as HTMLElement
      if (element.closest('.sketch-ui-surface') || element.closest('.sketch-back-btn')) return

      if (!event.isPrimary || event.button !== 0) return
      if (carriedRef.current) {
        event.preventDefault()
        setDown(event.clientX, event.clientY)
        return
      }
      const directHit = getAnimalAtPoint(event.clientX, event.clientY) ?? hoveredRef.current
      if (!directHit) return
      // The press belongs to the animal, so the brush leaves the ground alone. Whether it is a pet or a pick-up
      // depends on how long it lasts.
      event.preventDefault()
      window.clearTimeout(pending.timer)
      pending.mesh = directHit
      pending.pointerId = event.pointerId
      pending.x = event.clientX
      pending.y = event.clientY
      pending.timer = window.setTimeout(() => {
        if (pending.mesh) pickUp(pending.mesh, pending.x, pending.y, pending.pointerId)
      }, HOLD_MS)
    }

    const onPointerMove = (event: PointerEvent) => {
      if (pending.mesh && event.pointerId === pending.pointerId) {
        if (Math.hypot(event.clientX - pending.x, event.clientY - pending.y) > DRAG_SLOP) {
          pickUp(pending.mesh, pending.x, pending.y, pending.pointerId)
        }
      } else if (carry.pointerId === event.pointerId && !carry.moved) {
        carry.moved = Math.hypot(event.clientX - carry.x, event.clientY - carry.y) > DRAG_SLOP * 2
      }
    }

    const onPointerUp = (event: PointerEvent) => {
      if (pending.mesh && event.pointerId === pending.pointerId) {
        // Released before the hold: a pet.
        window.clearTimeout(pending.timer)
        if (event.type === 'pointerup') {
          pending.mesh.userData.pet = true
          onInteraction('pet', event.clientX, event.clientY)
        }
        pending.mesh = null
      } else if (carry.pointerId === event.pointerId) {
        // An animal that was dragged is set down where the drag ends. One that was only held stays in the air
        // until the next press.
        if (carry.moved && event.type === 'pointerup') setDown(event.clientX, event.clientY)
        carry.pointerId = -1
      }
    }

    target.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerUp)
    return () => {
      window.clearTimeout(pending.timer)
      pending.mesh = null
      target.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerUp)
    }
  }, [focus, carriedRef, enabled, eventTargetRef, getAnimalAtPoint, getTerrainPointAtPoint, onCursorChange, onInteraction])

  return null
}
