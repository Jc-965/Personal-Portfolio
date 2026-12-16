import { useCallback, useEffect, useMemo, useRef, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import useMediaQuery from '../../hooks/useMediaQuery'
import { activity, resetActivity } from './activity.ts'
import { boats, landing, stepCanoe } from './boats.ts'
import { deckHeight, decksOf } from './siteParts.ts'
import { clamp } from './terrainField.ts'
import { CAMPUS } from './campus/gate.ts'
import { activeWorld, worldLayout } from './terrainCache.ts'
import { WATER_LEVEL } from './worlds.ts'
import { cue, signals } from './worldSignals.ts'
import {
  DEFAULT_SURVEY_ZOOM,
  EXPLORE_EYE_HEIGHT,
  EXPLORE_MARGIN,
  EXPLORE_ROTATE_SPEED,
  EXPLORE_STEP_HEIGHT,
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
import {
  AIR_CONTROL,
  EXPLORE_AIM_FOLLOW,
  EXPLORE_FOLLOW,
  EXPLORE_FOLLOW_HEIGHT,
  EXPLORE_KEY_EASE,
  EXPLORE_KEY_PITCH_SPEED,
  EXPLORE_LOOK_DISTANCE,
  GRAVITY,
  HEAD_BOB_HEIGHT,
  JUMP_BUFFER_MS,
  JUMP_SPEED,
  LANDING_DIP,
  LANDING_SPRING,
  REDUCED_MOTION_JUMP,
  RUN_SPEED,
  RUN_STRIDE,
  SURFACE_INTERVAL,
  SURVEY_CEILING,
  SURVEY_CLEARANCE,
  SURVEY_FOLLOW,
  SURVEY_KEY_EASE,
  SURVEY_KEY_PITCH_SPEED,
  SURVEY_LIFT_SPEED,
  SURVEY_PAN_SPEED,
  SURVEY_ZOOM_EASE,
  VIEW_BLEND_SECONDS,
  WADE_DEPTH,
  WADE_SINK,
  WADE_SLOWDOWN,
  WALK_ACCELERATION,
  WALK_DECELERATION,
  WALK_SPEED,
  WALK_STRIDE,
  approach,
  classifySurface,
  easeInOut,
  resolveTrunks,
  type GroundMotion,
  type Obstacle,
} from './controls.ts'

const UP = new THREE.Vector3(0, 1, 0)
/** Natural frequency of the landing spring. It is critically damped, so it settles without a bounce. */
const LANDING_FREQUENCY = Math.sqrt(LANDING_SPRING)
/** The lens stays at least this far above the ground while walking, even when the land rises under it. */
const EXPLORE_CLEARANCE = 1.1
/** A frame that arrives this long after the last one follows a pause, and nothing should carry over it. */
const PAUSE_SECONDS = 0.25
/** How long the eye takes to settle into a seat or a boat and to rise from one, and how closely it follows then. */
const SETTLE_SECONDS = 0.75
const SETTLE_FOLLOW = 6
/** The paddler's eye above the water, and how far aft of the middle of the canoe they sit. */
const CANOE_EYE = 1.18
const CANOE_SEAT = 0.55

const wrapAngle = (angle: number) => angle - Math.PI * 2 * Math.round(angle / (Math.PI * 2))

const canStep = (sampleTerrainHeight: TerrainHeightSampler, fromHeight: number, x: number, z: number) =>
  Math.abs(sampleTerrainHeight(x, z) - fromHeight) <= EXPLORE_STEP_HEIGHT

interface CameraControllerProps {
  gyroRef: RefObject<{ x: number; y: number }>
  /** Names of the keys that are held down, as `keyName` in controls.ts spells them. */
  keysRef: RefObject<Set<string>>
  /** Yaw and pitch that the visitor has added to the current survey view. */
  surveyOrbitRef: RefObject<{ yaw: number; pitch: number }>
  cameraOverrideRef: RefObject<CameraOverride | null>
  exploreStateRef: RefObject<ExploreState>
  /** Changes whenever the walker is placed somewhere new. The camera cuts to the new place. */
  exploreSnapRef: RefObject<number>
  /** When jump was last pressed, from performance.now(). The walker clears it. */
  jumpRef: RefObject<number>
  /** The trunks and the landmarks that the walker cannot pass through. */
  trees: readonly Obstacle[]
  sampleTerrainHeight: TerrainHeightSampler
  /** The sculpted ground with no floor at the water level, which tells the canoe how deep the water is. */
  bedHeight: TerrainHeightSampler
  interactionMode: SketchbookInteractionMode
  isMobile: boolean
  viewIndex: number
  zoomRef: RefObject<number>
  markerRef: RefObject<SVGGElement | null>
}

/**
 * Drives the camera every frame, and reports the walker to the shared world signals. Each mode computes a target
 * position and aim from the input state, and the camera eases toward them. A mode switch or a jump to a new perch
 * cuts instead, so the camera never flies across the valley.
 *
 * In explore the visitor walks, sits where a landmark seats them, or paddles the canoe. activity.ts says which.
 */
export default function CameraController({
  gyroRef,
  keysRef,
  surveyOrbitRef,
  cameraOverrideRef,
  exploreStateRef,
  exploreSnapRef,
  jumpRef,
  trees,
  sampleTerrainHeight,
  bedHeight,
  interactionMode,
  isMobile,
  viewIndex,
  zoomRef,
  markerRef,
}: CameraControllerProps) {
  const { camera } = useThree()
  const target = useRef(new THREE.Vector3())
  const current = useRef(new THREE.Vector3())
  const lookTarget = useRef(new THREE.Vector3())
  const currentLook = useRef(new THREE.Vector3())
  const initial = useRef(true)
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  const descent = useRef(1)
  const lastView = useRef(viewIndex)
  // Pan is relative to the selected viewpoint.
  const surveyOffset = useRef(new THREE.Vector3(0, 0, 0))
  const surveyBasePosition = useRef(new THREE.Vector3())
  const surveyRawLook = useRef(new THREE.Vector3())
  const surveyBaseDirection = useRef(new THREE.Vector3())
  const surveyLookDirection = useRef(new THREE.Vector3())
  const lastModeRef = useRef<SketchbookInteractionMode>(interactionMode)
  const forward = useRef(new THREE.Vector3())
  const right = useRef(new THREE.Vector3())
  const move = useRef(new THREE.Vector3())
  // The survey rig. The key axes run from -1 to 1 and ease toward the held keys. `crest` is the height added to
  // see over a ridge in front of the opening view, and `blend` runs from 0 to 1 during a change of viewpoint.
  const survey = useRef({
    forward: 0, strafe: 0, turn: 0, tilt: 0, lift: 0,
    zoom: DEFAULT_SURVEY_ZOOM, crest: 0, crestSettled: false, pristine: true, blend: 1,
  })
  const blendFrom = useRef(new THREE.Vector3())
  const blendLookFrom = useRef(new THREE.Vector3())
  // The walker. `feet` leaves the ground only during a jump. `stride` is the progress toward the next footfall
  // and `step` alternates with each one. `bob` is the strength of the head bob and `dip` absorbs a landing.
  const walker = useRef({
    vx: 0, vz: 0, feet: 0, vy: 0, airborne: false,
    stride: 0, step: 0, bob: 0, dip: 0, dipSpeed: 0, wade: 0, turn: 0, look: 0,
  })
  const body = useRef<GroundMotion>({ x: 0, z: 0, vx: 0, vz: 0 })
  const aim = useRef(new THREE.Vector3())
  const aimTarget = useRef(new THREE.Vector3())
  const lastSnap = useRef(-1)
  const surfaceAt = useRef(-1)
  const marker = useRef<{ element: SVGGElement | null; x: number; z: number; yaw: number }>({
    element: null, x: 0, z: 0, yaw: 0,
  })
  // What the visitor was doing on the last frame, and the progress from 0 to 1 of the eye settling into a change.
  const pastime = useRef({ kind: activity.kind, settle: 1 })
  // A walker stands on the deck of a jetty where one runs out over the water.
  const eyeHeight = activeWorld().kind === CAMPUS ? 1.38 : EXPLORE_EYE_HEIGHT
  const decks = useMemo(() => decksOf(worldLayout().sites), [])
  const walkHeight = useCallback((x: number, z: number) =>
    Math.max(sampleTerrainHeight(x, z), deckHeight(decks, x, z, bedHeight)), [sampleTerrainHeight, bedHeight, decks])

  // The frame loop stops in ridge mode and under a dialog, so the mode is reported from here. Leaving explore
  // puts the visitor back on their feet.
  useEffect(() => {
    signals.mode = interactionMode
    const rest = () => {
      signals.walkSpeed = 0
      signals.airborne = false
      signals.seated = signals.boating = false
      resetActivity()
    }
    if (interactionMode !== 'explore') rest()
    return rest
  }, [interactionMode])

  useFrame(({ clock }, elapsed) => {
    // Tab resumes and shader setup should never launch the walker across the valley.
    const delta = Math.min(.05, elapsed)
    const walk = walker.current
    const rig = survey.current
    if (elapsed > PAUSE_SECONDS) {
      walk.vx = walk.vz = walk.turn = walk.look = 0
      rig.forward = rig.strafe = rig.turn = rig.tilt = rig.lift = 0
    }

    const override = cameraOverrideRef.current
    if (override) {
      descent.current = 0
      walk.vx = walk.vz = 0
      signals.walkSpeed = 0
      camera.position.copy(override.position)
      camera.lookAt(override.lookAt)
      return
    }

    const modeChanged = lastModeRef.current !== interactionMode
    lastModeRef.current = interactionMode
    const keys = keysRef.current
    const turn = Number(keys.has('e') || keys.has('arrowright')) - Number(keys.has('q') || keys.has('arrowleft'))
    const rise = Number(keys.has('arrowup')) - Number(keys.has('arrowdown'))
    const moveForward = Number(keys.has('w') || keys.has('walk')) - Number(keys.has('s'))
    const moveStrafe = Number(keys.has('d')) - Number(keys.has('a'))
    const movementMagnitude = Math.hypot(moveForward, moveStrafe)
    const now = clock.elapsedTime

    if (interactionMode === 'explore') {
      descent.current = 0
      const state = exploreStateRef.current
      const snap = modeChanged || lastSnap.current !== exploreSnapRef.current
      lastSnap.current = exploreSnapRef.current
      if (snap) {
        walk.vx = walk.vz = walk.vy = walk.dip = walk.dipSpeed = walk.bob = walk.turn = walk.look = 0
        walk.airborne = false
        jumpRef.current = 0
        // A new perch puts the visitor on their feet there.
        resetActivity()
      }

      // Turn and look with the arrow keys. The axes ease in and out, so a tap does not jerk the view.
      const keyEase = approach(EXPLORE_KEY_EASE, delta)
      walk.turn += (Number(keys.has('arrowright')) - Number(keys.has('arrowleft')) - walk.turn) * keyEase
      walk.look += (rise - walk.look) * keyEase
      state.yaw += walk.turn * EXPLORE_ROTATE_SPEED * delta
      state.pitch = clampExplorePitch(state.pitch + walk.look * EXPLORE_KEY_PITCH_SPEED * delta)

      // Sitting down and boarding start with the walker at rest. After that the visitor stands up or steps out
      // through the prompt or with the jump key, and walking off also leaves a seat.
      const doing = pastime.current
      let cut = snap
      if (activity.kind !== doing.kind && activity.kind !== 'walk') {
        walk.vx = walk.vz = walk.vy = walk.bob = 0
        walk.airborne = false
        jumpRef.current = 0
      } else if (activity.kind !== 'walk'
        && (activity.leaving || jumpRef.current !== 0 || (activity.kind === 'sit' && movementMagnitude > 0.001))) {
        const boat = activity.kind === 'canoe' ? boats[activity.boat] : undefined
        if (boat) {
          landing(boat, state.yaw, walkHeight, state)
          boat.speed = boat.steer = boat.roll = boat.stroke = 0
          boat.revision++
          cue('hull', boat.x, WATER_LEVEL, boat.z, .6)
        }
        resetActivity()
        jumpRef.current = 0
      }
      if (activity.kind !== doing.kind) {
        doing.kind = activity.kind
        doing.settle = 0
        if (reduced) cut = true
      }
      signals.seated = activity.kind === 'sit'
      signals.boating = activity.kind === 'canoe'
      const settling = doing.settle < 1
      if (settling) doing.settle = cut ? 1 : Math.min(1, doing.settle + delta / SETTLE_SECONDS)

      let groundY: number
      const boat = activity.kind === 'canoe' ? boats[activity.boat] : undefined
      if (activity.kind === 'sit') {
        // The eye rests at the seat and turns to face the way the seat does. The walker stays where they stood.
        const seat = activity.seat
        if (settling) {
          const turn = cut ? 1 : approach(5, delta)
          state.yaw += wrapAngle(seat.yaw - state.yaw) * turn
          state.pitch += (seat.pitch - state.pitch) * turn
        }
        groundY = sampleTerrainHeight(seat.x, seat.z)
        target.current.set(seat.x, groundY + seat.eye, seat.z)
        signals.walkSpeed = 0
        signals.airborne = false
      } else if (boat) {
        // The walk keys paddle and steer the canoe, and the walker rides in it. The steering turns the view too.
        state.yaw += stepCanoe(boat, moveForward, moveStrafe, state.yaw, delta, bedHeight)
        state.x = boat.x
        state.z = boat.z
        groundY = WATER_LEVEL
        target.current.set(
          boat.x - Math.sin(boat.heading) * CANOE_SEAT,
          WATER_LEVEL + CANOE_EYE + (reduced ? 0 : .02 * Math.sin(now * 1.7)),
          boat.z + Math.cos(boat.heading) * CANOE_SEAT,
        )
        signals.walkSpeed = Math.abs(boat.speed)
        signals.airborne = false
        signals.surface = 'water'
      } else {
        // Ease the velocity toward what the keys ask for. Wading is slower, and steering is weak in the air.
        const startX = state.x
        const startZ = state.z
        const startGround = walkHeight(startX, startZ)
        const wading = !walk.airborne && startGround <= WATER_LEVEL + WADE_DEPTH
        walk.wade = snap ? Number(wading) : walk.wade + (Number(wading) - walk.wade) * approach(6, delta)
        const topSpeed = (keys.has('shift') ? RUN_SPEED : WALK_SPEED) * (1 - (1 - WADE_SLOWDOWN) * walk.wade)
        let wishX = 0
        let wishZ = 0
        if (movementMagnitude > 0.001) {
          const along = moveForward / movementMagnitude
          const across = moveStrafe / movementMagnitude
          wishX = (Math.sin(state.yaw) * along + Math.cos(state.yaw) * across) * topSpeed
          wishZ = (-Math.cos(state.yaw) * along + Math.sin(state.yaw) * across) * topSpeed
        }
        const response = approach(
          walk.airborne ? AIR_CONTROL : movementMagnitude > 0.001 ? WALK_ACCELERATION : WALK_DECELERATION,
          delta,
        )
        walk.vx += (wishX - walk.vx) * response
        walk.vz += (wishZ - walk.vz) * response
        if (movementMagnitude <= 0.001 && Math.abs(walk.vx) + Math.abs(walk.vz) < 0.02) walk.vx = walk.vz = 0

        if (walk.vx !== 0 || walk.vz !== 0) {
          const nextX = clampTerrainBounds(state.x + walk.vx * delta, EXPLORE_MARGIN)
          const nextZ = clampTerrainBounds(state.z + walk.vz * delta, EXPLORE_MARGIN)
          if (canStep(walkHeight, startGround, nextX, nextZ)) {
            state.x = nextX
            state.z = nextZ
          } else {
            // The step ahead is too tall. Slide along each axis that is still walkable on its own.
            if (canStep(walkHeight, startGround, nextX, state.z)) state.x = nextX
            else walk.vx = 0
            if (canStep(walkHeight, startGround, state.x, nextZ)) state.z = nextZ
            else walk.vz = 0
          }
        }

        // Slide around tree trunks.
        const feet = body.current
        feet.x = state.x
        feet.z = state.z
        feet.vx = walk.vx
        feet.vz = walk.vz
        if (resolveTrunks(feet, trees)) {
          state.x = clampTerrainBounds(feet.x, EXPLORE_MARGIN)
          state.z = clampTerrainBounds(feet.z, EXPLORE_MARGIN)
          walk.vx = feet.vx
          walk.vz = feet.vz
        }

        const moved = snap ? 0 : Math.hypot(state.x - startX, state.z - startZ)
        const speed = delta > 0 ? moved / delta : 0
        const land = sampleTerrainHeight(state.x, state.z)
        const deck = deckHeight(decks, state.x, state.z, bedHeight)
        groundY = Math.max(land, deck)

        // Jump, fall, and land. A press shortly before touching down still counts.
        if (walk.airborne) {
          walk.vy -= GRAVITY * delta
          walk.feet += walk.vy * delta
          if (walk.feet <= groundY) {
            walk.feet = groundY
            walk.airborne = false
            signals.landings++
            if (!reduced) walk.dipSpeed = Math.min(0, walk.vy) * LANDING_DIP
            walk.vy = 0
          }
        } else {
          walk.feet = groundY
          if (jumpRef.current) {
            if (performance.now() - jumpRef.current < JUMP_BUFFER_MS) {
              walk.airborne = true
              walk.vy = JUMP_SPEED
            }
            jumpRef.current = 0
          }
        }
        if (walk.dip !== 0 || walk.dipSpeed !== 0) {
          // The exact step of a critically damped spring, which gives the same dip at every frame rate.
          const decay = Math.exp(-LANDING_FREQUENCY * delta)
          const pull = walk.dipSpeed + LANDING_FREQUENCY * walk.dip
          walk.dip = (walk.dip + pull * delta) * decay
          walk.dipSpeed = (walk.dipSpeed - LANDING_FREQUENCY * pull * delta) * decay
          if (Math.abs(walk.dip) < 1e-4 && Math.abs(walk.dipSpeed) < 1e-3) walk.dip = walk.dipSpeed = 0
        }

        // Count footfalls by distance, with a longer stride at a run. They are counted with reduced motion too,
        // because the soundscape plays them. Only the visible bob is switched off.
        if (!walk.airborne && moved > 0) {
          const pace = clamp((speed - WALK_SPEED) / (RUN_SPEED - WALK_SPEED), 0, 1)
          walk.stride += moved / (WALK_STRIDE + (RUN_STRIDE - WALK_STRIDE) * pace)
          if (walk.stride >= 1) {
            walk.stride %= 1
            walk.step = 1 - walk.step
            signals.footfalls++
          }
          // The raised eye of the ridge perch settles to walking height over the first few steps.
          if (state.elevationOffset !== 0) {
            state.elevationOffset *= Math.exp(-moved * .3)
            if (Math.abs(state.elevationOffset) < .005) state.elevationOffset = 0
          }
        }
        const bobStrength = reduced || walk.airborne ? 0 : clamp(speed / WALK_SPEED, 0, 1.25)
        walk.bob += (bobStrength - walk.bob) * approach(7, delta)
        const headBob = HEAD_BOB_HEIGHT * walk.bob * Math.sin(Math.PI * (walk.step + walk.stride))

        signals.walkSpeed = speed
        signals.airborne = walk.airborne
        if (snap || now - surfaceAt.current > SURFACE_INTERVAL) {
          surfaceAt.current = now
          // The planks of a jetty knock underfoot like stone.
          signals.surface = deck > land ? 'rock' : classifySurface(state.x, state.z, groundY, activeWorld().kind)
        }

        // With reduced motion the eye follows only part of a jump, and the landing does not dip.
        const hop = (walk.feet - groundY) * (reduced ? REDUCED_MOTION_JUMP : 1)
        target.current.set(
          state.x,
          groundY + hop + eyeHeight + state.elevationOffset + headBob + walk.dip - WADE_SINK * walk.wade,
          state.z,
        )
      }

      // Move the arrow on the trail map only when the walker has moved or turned.
      const arrow = marker.current
      const element = markerRef.current
      if (element && (element !== arrow.element || Math.abs(state.x - arrow.x) > .12
        || Math.abs(state.z - arrow.z) > .12 || Math.abs(state.yaw - arrow.yaw) > .015)) {
        arrow.x = state.x
        arrow.z = state.z
        arrow.yaw = state.yaw
        element.setAttribute('transform', 'translate(' + state.x.toFixed(2) + ' ' + state.z.toFixed(2) + ') rotate('
          + (state.yaw * 180 / Math.PI).toFixed(1) + ')')
      }
      arrow.element = element

      const lookYaw = state.yaw + (isMobile ? gyroRef.current.x * 0.14 : 0)
      const lookPitch = clampExplorePitch(state.pitch + (isMobile ? -gyroRef.current.y * 0.08 : 0))
      aimTarget.current.set(
        Math.sin(lookYaw) * Math.cos(lookPitch),
        Math.sin(lookPitch),
        -Math.cos(lookYaw) * Math.cos(lookPitch),
      ).multiplyScalar(EXPLORE_LOOK_DISTANCE)

      // The aim is kept as a direction from the eye, so a sidestep does not swing the view. The eye moves more
      // slowly while it settles into a seat or a boat, or rises from one.
      const eye = current.current
      if (cut) {
        eye.copy(target.current)
        aim.current.copy(aimTarget.current)
      } else {
        const follow = approach(settling ? SETTLE_FOLLOW : EXPLORE_FOLLOW, delta)
        eye.x += (target.current.x - eye.x) * follow
        eye.z += (target.current.z - eye.z) * follow
        eye.y += (target.current.y - eye.y) * approach(settling ? SETTLE_FOLLOW : EXPLORE_FOLLOW_HEIGHT, delta)
        aim.current.lerp(aimTarget.current, approach(EXPLORE_AIM_FOLLOW, delta))
      }
      if (eye.y < groundY + EXPLORE_CLEARANCE) eye.y = groundY + EXPLORE_CLEARANCE

      camera.position.copy(eye)
      camera.lookAt(eye.x + aim.current.x, eye.y + aim.current.y, eye.z + aim.current.z)
      return
    }

    signals.walkSpeed = 0
    signals.airborne = false
    const surveyView = SURVEY_VIEWS[viewIndex % SURVEY_VIEWS.length]
    let cut = initial.current || modeChanged
    if (viewIndex !== lastView.current) {
      descent.current = 0
      lastView.current = viewIndex
      surveyOffset.current.set(0, 0, 0)
      surveyOrbitRef.current.yaw = surveyOrbitRef.current.pitch = 0
      zoomRef.current = rig.zoom = DEFAULT_SURVEY_ZOOM
      rig.crest = 0
      rig.crestSettled = false
      rig.pristine = true
      // Ease from where the camera is to the new viewpoint. Reduced motion cuts instead.
      if (reduced) cut = true
      else {
        rig.blend = 0
        blendFrom.current.copy(current.current)
        blendLookFrom.current.copy(currentLook.current)
      }
    }

    // The key axes ease toward the held keys, so the camera starts and stops gently.
    const keyEase = approach(SURVEY_KEY_EASE, delta)
    rig.forward += (moveForward - rig.forward) * keyEase
    rig.strafe += (moveStrafe - rig.strafe) * keyEase
    rig.turn += (turn - rig.turn) * keyEase
    rig.tilt += (rise - rig.tilt) * keyEase
    rig.lift += (Number(keys.has('r')) - Number(keys.has('c')) - rig.lift) * keyEase

    // Pan along the ground relative to the lens. Diagonals keep the same speed.
    const panLength = Math.hypot(rig.forward, rig.strafe)
    const panning = panLength > 0.002
    if (panning) {
      camera.getWorldDirection(forward.current)
      forward.current.y = 0
      if (forward.current.lengthSq() > 1e-6) {
        forward.current.normalize()
        right.current.crossVectors(forward.current, UP).normalize()
        move.current.copy(forward.current).multiplyScalar(rig.forward).addScaledVector(right.current, rig.strafe)
        surveyOffset.current.addScaledVector(move.current, SURVEY_PAN_SPEED * delta / Math.max(1, panLength))
      }
    }
    surveyOrbitRef.current.yaw += rig.turn * SURVEY_ROTATE_SPEED * delta
    surveyOrbitRef.current.pitch = clampSurveyPitch(surveyOrbitRef.current.pitch + rig.tilt * SURVEY_KEY_PITCH_SPEED * delta)
    const lifting = Math.abs(rig.lift) > 0.002
    surveyOffset.current.y += rig.lift * SURVEY_LIFT_SPEED * delta

    // Zoom slides the viewpoint along the line through the view's look point. The zoom itself eases, so one notch
    // of a mouse wheel is a short glide.
    if (rig.zoom !== zoomRef.current) {
      rig.zoom += (zoomRef.current - rig.zoom) * approach(SURVEY_ZOOM_EASE, delta)
      if (cut || Math.abs(zoomRef.current - rig.zoom) < 1e-4) rig.zoom = zoomRef.current
    }
    if (panning || lifting || zoomRef.current !== DEFAULT_SURVEY_ZOOM) rig.pristine = false
    surveyRawLook.current.set(
      surveyView.look[0],
      surveyView.look[1],
      surveyView.look[2],
    )
    const zoomFactor = 1 / rig.zoom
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
    target.current.x = clampTerrainBounds(target.current.x, EXPLORE_MARGIN)
    target.current.z = clampTerrainBounds(target.current.z, EXPLORE_MARGIN)
    const floor = sampleTerrainHeight(target.current.x, target.current.z) + EXPLORE_EYE_HEIGHT
    // Start above any intervening crest on steeper, newly seeded maps. The lift follows the land until the
    // visitor moves the camera, and then it is kept, so the first pan or zoom does not drop the view.
    if (rig.pristine && viewIndex === 0) {
      let wanted = 0
      for (let i = 1; i <= 5; i++) {
        const x = target.current.x + surveyLookDirection.current.x * i * 4
        const z = target.current.z + surveyLookDirection.current.z * i * 4
        wanted = Math.max(wanted, sampleTerrainHeight(x, z) + 2 + i * 1.25 - target.current.y)
      }
      rig.crest = rig.crestSettled ? rig.crest + (wanted - rig.crest) * approach(4, delta) : wanted
      rig.crestSettled = true
    }
    target.current.y = clamp(target.current.y + rig.crest, floor, SURVEY_CEILING)
    if (panning || lifting) {
      // Keep the height that the ground or the ceiling forced, so the camera does not sink back afterwards.
      surveyOffset.current.subVectors(target.current, surveyBasePosition.current)
      surveyOffset.current.y -= rig.crest
    }
    lookTarget.current.copy(target.current).addScaledVector(surveyLookDirection.current, SURVEY_LOOK_DISTANCE)

    // Ease out the opening offset independently of gestures so the first
    // fractional wheel event can't jump the camera to the end of the descent.
    if (reduced) descent.current = 0
    if (descent.current > 0) {
      const t = descent.current
      const amount = t * t * (3 - 2 * t)
      target.current.x -= 3.8 * amount
      target.current.y += 5.4 * amount
      target.current.z += 5.2 * amount
      lookTarget.current.y += 4.8 * amount
      descent.current = Math.max(0, t - delta / 1.15)
    }

    const lens = current.current
    if (cut) {
      initial.current = false
      rig.blend = 1
      lens.copy(target.current)
      currentLook.current.copy(lookTarget.current)
    } else if (rig.blend < 1) {
      // A change of viewpoint starts and ends at rest.
      rig.blend = Math.min(1, rig.blend + delta / VIEW_BLEND_SECONDS)
      const progress = easeInOut(rig.blend)
      lens.lerpVectors(blendFrom.current, target.current, progress)
      currentLook.current.lerpVectors(blendLookFrom.current, lookTarget.current, progress)
    } else {
      // Stay close to the fingers during a drag. The keys and the zoom are already eased.
      const follow = approach(SURVEY_FOLLOW, delta)
      lens.lerp(target.current, follow)
      currentLook.current.lerp(lookTarget.current, follow)
    }
    // The lens never goes under the land, even when a hill is raised beneath it or a move crosses a ridge.
    const ground = sampleTerrainHeight(lens.x, lens.z)
    if (lens.y < ground + SURVEY_CLEARANCE) lens.y = ground + SURVEY_CLEARANCE

    if (now - surfaceAt.current > SURFACE_INTERVAL) {
      surfaceAt.current = now
      signals.surface = classifySurface(lens.x, lens.z, ground, activeWorld().kind)
    }

    camera.position.copy(lens)
    camera.lookAt(currentLook.current)
  })

  return null
}
