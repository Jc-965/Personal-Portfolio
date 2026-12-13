import { useRef, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { clamp } from './terrainField.ts'
import {
  EXPLORE_EYE_HEIGHT,
  EXPLORE_MARGIN,
  EXPLORE_MAX_ELEVATION_OFFSET,
  EXPLORE_MIN_ELEVATION_OFFSET,
  EXPLORE_MOVE_SPEED,
  EXPLORE_ROTATE_SPEED,
  EXPLORE_STEP_HEIGHT,
  EXPLORE_VERTICAL_SPEED,
  SURVEY_LOOK_DISTANCE,
  SURVEY_ROTATE_SPEED,
  SURVEY_VIEWS,
  clampExplorePitch,
  clampSurveyPitch,
  clampTerrainBounds,
  type CameraOverride,
  type ExploreState,
  type SketchbookInteractionMode,
  type TerrainHeightSampler,
} from './sketchbookCamera.ts'
import { RESOLVED_EXPLORE_PERCHES } from './scenicViews.ts'

const UP = new THREE.Vector3(0, 1, 0)

const canStep = (sampleTerrainHeight: TerrainHeightSampler, fromHeight: number, x: number, z: number) =>
  Math.abs(sampleTerrainHeight(x, z) - fromHeight) <= EXPLORE_STEP_HEIGHT

interface CameraControllerProps {
  gyroRef: RefObject<{ x: number; y: number }>
  /** Lower-case names of the keys that are held down. */
  keysRef: RefObject<Set<string>>
  /** Yaw and pitch that the visitor has added to the current survey view. */
  surveyOrbitRef: RefObject<{ yaw: number; pitch: number }>
  cameraOverrideRef: RefObject<CameraOverride | null>
  exploreStateRef: RefObject<ExploreState>
  sampleTerrainHeight: TerrainHeightSampler
  interactionMode: SketchbookInteractionMode
  isMobile: boolean
  viewIndex: number
  zoom: number
  perchIndex: number
}

/**
 * Drives the camera every frame. Each mode computes a target position and look point from the input state, and
 * the camera eases toward them. A mode switch snaps instead, so the camera does not fly between the two rigs.
 */
export default function CameraController({
  gyroRef,
  keysRef,
  surveyOrbitRef,
  cameraOverrideRef,
  exploreStateRef,
  sampleTerrainHeight,
  interactionMode,
  isMobile,
  viewIndex,
  zoom,
  perchIndex,
}: CameraControllerProps) {
  const { camera } = useThree()
  const target = useRef(new THREE.Vector3())
  const current = useRef(new THREE.Vector3(...SURVEY_VIEWS[0].pos))
  const lookTarget = useRef(new THREE.Vector3())
  const currentLook = useRef(new THREE.Vector3(...SURVEY_VIEWS[0].look))
  // Survey panning from the movement keys. It persists across views.
  const surveyOffset = useRef(new THREE.Vector3(0, 0, 0))
  const surveyBasePosition = useRef(new THREE.Vector3())
  const surveyRawLook = useRef(new THREE.Vector3())
  const surveyBaseDirection = useRef(new THREE.Vector3())
  const surveyLookDirection = useRef(new THREE.Vector3())
  const lastModeRef = useRef<SketchbookInteractionMode>(interactionMode)
  const forward = useRef(new THREE.Vector3())
  const right = useRef(new THREE.Vector3())
  const move = useRef(new THREE.Vector3())

  useFrame(({ clock }, delta) => {
    const override = cameraOverrideRef.current
    if (override) {
      camera.position.copy(override.position)
      camera.lookAt(override.lookAt)
      return
    }

    const modeChanged = lastModeRef.current !== interactionMode
    lastModeRef.current = interactionMode
    const keys = keysRef.current

    if (interactionMode === 'explore') {
      const state = exploreStateRef.current
      const perch = RESOLVED_EXPLORE_PERCHES[perchIndex % RESOLVED_EXPLORE_PERCHES.length]

      if (!state.initialized || state.perchIndex !== perchIndex) {
        state.x = perch.x
        state.z = perch.z
        state.yaw = perch.yaw
        state.pitch = perch.pitch
        state.elevationOffset = 0
        state.initialized = true
        state.perchIndex = perchIndex
      }

      if (keys.has('q') || keys.has('arrowleft')) state.yaw += EXPLORE_ROTATE_SPEED * delta
      if (keys.has('e') || keys.has('arrowright')) state.yaw -= EXPLORE_ROTATE_SPEED * delta
      if (keys.has('r')) {
        state.elevationOffset = clamp(
          state.elevationOffset + EXPLORE_VERTICAL_SPEED * delta,
          EXPLORE_MIN_ELEVATION_OFFSET,
          EXPLORE_MAX_ELEVATION_OFFSET,
        )
      }
      if (keys.has('c')) {
        state.elevationOffset = clamp(
          state.elevationOffset - EXPLORE_VERTICAL_SPEED * delta,
          EXPLORE_MIN_ELEVATION_OFFSET,
          EXPLORE_MAX_ELEVATION_OFFSET,
        )
      }

      let moveForward = 0
      let moveStrafe = 0

      if (keys.has('w') || keys.has('arrowup')) moveForward += 1
      if (keys.has('s') || keys.has('arrowdown')) moveForward -= 1
      if (keys.has('a')) moveStrafe -= 1
      if (keys.has('d')) moveStrafe += 1

      const movementMagnitude = Math.hypot(moveForward, moveStrafe)
      const speed = (keys.has('shift') ? EXPLORE_MOVE_SPEED * 1.45 : EXPLORE_MOVE_SPEED) * delta
      const facingYaw = state.yaw
      const forwardX = Math.sin(facingYaw)
      const forwardZ = -Math.cos(facingYaw)
      const rightX = Math.cos(facingYaw)
      const rightZ = Math.sin(facingYaw)

      if (movementMagnitude > 0.001) {
        const normalizedForward = moveForward / movementMagnitude
        const normalizedStrafe = moveStrafe / movementMagnitude
        const nextX = clampTerrainBounds(
          state.x + (forwardX * normalizedForward + rightX * normalizedStrafe) * speed,
          EXPLORE_MARGIN,
        )
        const nextZ = clampTerrainBounds(
          state.z + (forwardZ * normalizedForward + rightZ * normalizedStrafe) * speed,
          EXPLORE_MARGIN,
        )
        const currentGround = sampleTerrainHeight(state.x, state.z)

        if (canStep(sampleTerrainHeight, currentGround, nextX, nextZ)) {
          state.x = nextX
          state.z = nextZ
        } else {
          // The step ahead is too tall. Slide along each axis that is still walkable on its own.
          const canStepX = canStep(sampleTerrainHeight, currentGround, nextX, clampTerrainBounds(state.z, EXPLORE_MARGIN))
          const canStepZ = canStep(sampleTerrainHeight, currentGround, clampTerrainBounds(state.x, EXPLORE_MARGIN), nextZ)
          if (canStepX) state.x = nextX
          if (canStepZ) state.z = nextZ
        }
      }

      const groundY = sampleTerrainHeight(state.x, state.z)
      const headBob = movementMagnitude > 0.001 ? Math.sin(clock.getElapsedTime() * 7.5) * 0.055 : 0
      target.current.set(state.x, groundY + EXPLORE_EYE_HEIGHT + state.elevationOffset + headBob, state.z)

      const gyroYawBias = isMobile ? gyroRef.current.x * 0.14 : 0
      const gyroPitchBias = isMobile ? -gyroRef.current.y * 0.08 : 0
      const lookYaw = state.yaw + gyroYawBias
      const lookPitch = clampExplorePitch(state.pitch + gyroPitchBias)
      const lookDistance = 18
      lookTarget.current.set(
        target.current.x + Math.sin(lookYaw) * Math.cos(lookPitch) * lookDistance,
        target.current.y + Math.sin(lookPitch) * lookDistance,
        target.current.z - Math.cos(lookYaw) * Math.cos(lookPitch) * lookDistance,
      )

      if (modeChanged) {
        current.current.copy(target.current)
        currentLook.current.copy(lookTarget.current)
      } else {
        current.current.lerp(target.current, 0.18)
        currentLook.current.lerp(lookTarget.current, 0.26)
      }

      camera.position.copy(current.current)
      camera.lookAt(currentLook.current)
      return
    }

    const surveyView = SURVEY_VIEWS[viewIndex % SURVEY_VIEWS.length]
    const moveSpeed = 35 * delta
    const rotateSpeed = SURVEY_ROTATE_SPEED * delta

    // The movement keys pan relative to where the camera faces, flattened onto the ground plane.
    if (keys.size > 0) {
      camera.getWorldDirection(forward.current)
      forward.current.y = 0
      forward.current.normalize()
      right.current.crossVectors(forward.current, UP).normalize()

      if (keys.has('w') || keys.has('arrowup')) {
        move.current.copy(forward.current).multiplyScalar(moveSpeed)
        surveyOffset.current.add(move.current)
      }
      if (keys.has('s') || keys.has('arrowdown')) {
        move.current.copy(forward.current).multiplyScalar(-moveSpeed)
        surveyOffset.current.add(move.current)
      }
      if (keys.has('a') || keys.has('arrowleft')) {
        move.current.copy(right.current).multiplyScalar(-moveSpeed)
        surveyOffset.current.add(move.current)
      }
      if (keys.has('d') || keys.has('arrowright')) {
        move.current.copy(right.current).multiplyScalar(moveSpeed)
        surveyOffset.current.add(move.current)
      }
      if (keys.has('q')) surveyOrbitRef.current.yaw -= rotateSpeed
      if (keys.has('e')) surveyOrbitRef.current.yaw += rotateSpeed
      if (keys.has('r')) {
        surveyOffset.current.y += moveSpeed * 0.6
      }
      if (keys.has('c')) {
        surveyOffset.current.y -= moveSpeed * 0.6
      }
    }

    // Zoom slides the viewpoint along the line through the view's look point.
    surveyRawLook.current.set(
      surveyView.look[0],
      surveyView.look[1],
      surveyView.look[2],
    )
    const zoomFactor = 1 / zoom
    surveyBasePosition.current.set(
      surveyRawLook.current.x + (surveyView.pos[0] - surveyRawLook.current.x) * zoomFactor,
      surveyRawLook.current.y + (surveyView.pos[1] - surveyRawLook.current.y) * zoomFactor,
      surveyRawLook.current.z + (surveyView.pos[2] - surveyRawLook.current.z) * zoomFactor,
    )
    surveyBaseDirection.current.copy(surveyRawLook.current).sub(surveyBasePosition.current).normalize()

    // Turn the view's own direction by what the visitor has added with drags, keys, and device tilt.
    const baseYaw = Math.atan2(surveyBaseDirection.current.x, -surveyBaseDirection.current.z)
    const basePitch = Math.asin(clamp(surveyBaseDirection.current.y, -1, 1))
    const lookYaw = baseYaw + surveyOrbitRef.current.yaw + (isMobile ? gyroRef.current.x * 0.18 : 0)
    const lookPitch = clampSurveyPitch(
      basePitch + surveyOrbitRef.current.pitch + (isMobile ? -gyroRef.current.y * 0.08 : 0),
    )

    surveyLookDirection.current.set(
      Math.sin(lookYaw) * Math.cos(lookPitch),
      Math.sin(lookPitch),
      -Math.cos(lookYaw) * Math.cos(lookPitch),
    )

    target.current.copy(surveyBasePosition.current).add(surveyOffset.current)
    lookTarget.current.copy(target.current).addScaledVector(surveyLookDirection.current, SURVEY_LOOK_DISTANCE)

    if (modeChanged) {
      current.current.copy(target.current)
      currentLook.current.copy(lookTarget.current)
    } else {
      current.current.lerp(target.current, 0.08)
      currentLook.current.lerp(lookTarget.current, 0.08)
    }

    camera.position.copy(current.current)
    camera.lookAt(currentLook.current)
  })

  return null
}
