import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { activity } from './activity.ts'
import { approach } from './controls.ts'
import { paperBoat, skippingStone } from './fieldModels.ts'
import { provideInteraction, type Interaction } from './interact.ts'
import { ripple } from './ripples.ts'
import type { TerrainHeightSampler } from './sketchbookCamera.ts'
import { deckHeight, decksOf } from './siteParts.ts'
import { worldLayout } from './terrainCache.ts'
import { clamp } from './terrainField.ts'
import { plantMaterial } from './vegetation.ts'
import { cue, signals } from './worldSignals.ts'
import { WATER_LEVEL } from './worlds.ts'

// A skipping stone. It leaves the hand at THROW_SPEED and falls under GRAVITY, both in world units and seconds.
const THROW_SPEED = 15
const GRAVITY = 20
/** A stone skips while it still travels this fast across the water and comes down at a shallow angle. */
const SKIP_SPEED = 5.5
const SKIP_SLOPE = .9
/** Share of its fall that a skip turns into the next hop, and the most that hop can rise at. */
const SKIP_BOUNCE = .42
const SKIP_RISE = 3.2
const MAX_SKIPS = 8
/** The visitor skips a stone at water this far ahead at most, from an eye no higher than this above it. */
const THROW_RANGE = 12
const THROW_HEIGHT = 5.5

// Paper boats. The oldest is taken off the water when a new one would be one too many.
const BOATS = 6
/** Seconds a boat sails before it takes on water, and seconds it takes to go under. */
const BOAT_SECONDS = 150
const SINK_SECONDS = 2.5
const LAUNCH_INTERVAL = .6
/** A boat is set down this far from the visitor, who stands in water no deeper than SHALLOWS above the bed. */
const LAUNCH_REACH = 1.3
const SHALLOWS = .12
/** Where to set a boat down, as turns from the way the visitor looks, and where it sails, as turns off the wind. */
const LAUNCH_TURNS = [0, .7, -.7, 1.4, -1.4, 2.3, -2.3, Math.PI]
const SAIL_TURNS = [0, .5, -.5, 1, -1, 1.57, -1.57, 2.3, -2.3]
/** Far below the world, where the stone and the boats wait while none is in use. The camera never sees that far. */
const AWAY = -9000

/**
 * Two things to do at the water. From dry ground the visitor skips a stone across it, and each touch leaves a
 * ring. Standing in the shallows or on a jetty they launch a paper boat, which the wind carries along the open
 * water until it takes on water and sinks.
 *
 * `bed` is the sculpted ground with no floor at the water level. Nothing here runs while no stone is in the air
 * and no boat is afloat.
 */
export default function WaterPlay({ bed }: { bed: TerrainHeightSampler }) {
  const { camera } = useThree()
  const pebble = useRef<THREE.Mesh>(null)
  const paper = useRef<THREE.InstancedMesh>(null)
  const play = useMemo(() => {
    const boat = paperBoat()
    boat.setAttribute('lit', new THREE.InstancedBufferAttribute(new Float32Array(BOATS).fill(1), 1))
    return {
      stone: skippingStone(),
      boat,
      stoneMaterial: plantMaterial(0),
      boatMaterial: plantMaterial(0, true),
      decks: decksOf(worldLayout().sites),
      flight: { flying: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, skips: 0, age: 0 },
      // `heading` is where the bow points and `course` is where the wind and the banks let the boat go.
      fleet: Array.from({ length: BOATS }, () => ({
        afloat: false, x: 0, z: 0, vx: 0, vz: 0, heading: 0, course: 0, pace: 0, age: 0, steerAt: 0,
      })),
      sailing: 0,
      launchedAt: -LAUNCH_INTERVAL,
      // The whole valley, so the boats are drawn wherever they have drifted.
      bounds: new THREE.Sphere(new THREE.Vector3(), 400),
      look: new THREE.Vector3(),
      matrix: new THREE.Matrix4(),
      position: new THREE.Vector3(),
      turn: new THREE.Quaternion(),
      lean: new THREE.Euler(),
      scale: new THREE.Vector3(),
    }
  }, [])
  useEffect(() => () => {
    play.stone.dispose()
    play.boat.dispose()
    play.stoneMaterial.dispose()
    play.boatMaterial.dispose()
    signals.thrown.flying = false
  }, [play])

  /** Whether a point is on water that a paper boat can sail: deep enough, and not under a jetty. */
  const open = useCallback((x: number, z: number) =>
    bed(x, z) < WATER_LEVEL - .04 && deckHeight(play.decks, x, z, bed) === -Infinity, [bed, play])

  // Both meshes wait far below the world, where the first frame still builds their pipelines. One boat keeps its
  // size until the first launch, so that frame has something to draw.
  useLayoutEffect(() => {
    const boats = paper.current
    if (!boats) return
    boats.boundingSphere = play.bounds
    play.matrix.makeScale(0, 0, 0)
    for (let i = 1; i < BOATS; i++) boats.setMatrixAt(i, play.matrix)
    boats.setMatrixAt(0, play.matrix.identity())
    boats.instanceMatrix.needsUpdate = true
  }, [play])

  useEffect(() => {
    const { flight, fleet, look } = play
    const throwStone = () => {
      camera.getWorldDirection(look)
      const flat = Math.hypot(look.x, look.z) || 1
      const aheadX = look.x / flat, aheadZ = look.z / flat
      // The stone leaves the right hand, a little below the eye. Looking up lobs it, and a lob comes down too
      // steeply to skip.
      flight.x = camera.position.x + aheadX * .5 - aheadZ * .3
      flight.y = camera.position.y - .35
      flight.z = camera.position.z + aheadZ * .5 + aheadX * .3
      // A throw at the ground in front of the visitor does not carry as far.
      const reach = THROW_SPEED * Math.max(.4, flat)
      flight.vx = aheadX * reach
      flight.vz = aheadZ * reach
      flight.vy = 2.2 + clamp(look.y, -.25, .5) * 9
      flight.skips = flight.age = 0
      flight.flying = true
      const thrown = signals.thrown
      thrown.kind = 'stone'
      thrown.count++
      thrown.flying = true
      thrown.wet = false
      thrown.landedAt = 0
    }
    const launchBoat = () => {
      const now = performance.now() / 1000
      if (now - play.launchedAt < LAUNCH_INTERVAL) return
      camera.getWorldDirection(look)
      const yaw = Math.atan2(look.x, -look.z)
      // Set the boat on open water a step ahead, or to one side where the way ahead is dry or under a jetty.
      for (const turn of LAUNCH_TURNS) {
        const x = camera.position.x + Math.sin(yaw + turn) * LAUNCH_REACH
        const z = camera.position.z - Math.cos(yaw + turn) * LAUNCH_REACH
        if (!open(x, z)) continue
        let boat = fleet[0]
        for (const other of fleet) {
          if (!other.afloat) { boat = other; break }
          if (other.age > boat.age) boat = other
        }
        if (!boat.afloat) play.sailing++
        boat.afloat = true
        boat.x = x
        boat.z = z
        boat.vx = Math.sin(yaw + turn) * .5
        boat.vz = -Math.cos(yaw + turn) * .5
        boat.heading = boat.course = yaw + turn
        boat.pace = boat.age = boat.steerAt = 0
        play.launchedAt = now
        ripple(x, z, .35)
        cue('paper', x, WATER_LEVEL, z)
        return
      }
    }
    const offer: Interaction = { id: '', label: '', distance: 0, act: throwStone }
    return provideInteraction(view => {
      if (activity.kind !== 'walk') return null
      const x = view.position.x, z = view.position.z
      if (bed(x, z) < WATER_LEVEL + SHALLOWS) {
        offer.id = 'paper-boat'
        offer.label = 'Launch a paper boat'
        // A canoe within reach that the visitor faces is offered first.
        offer.distance = 3.2
        offer.act = launchBoat
        return offer
      }
      const flat = Math.hypot(view.direction.x, view.direction.z)
      if (flight.flying || flat < .35 || view.position.y - WATER_LEVEL > THROW_HEIGHT) return null
      for (let reach = 3; reach <= THROW_RANGE; reach += 3) {
        if (bed(x + view.direction.x / flat * reach, z + view.direction.z / flat * reach) > WATER_LEVEL - .05) continue
        offer.id = 'stone'
        offer.label = 'Skip a stone'
        // Anything closer than the water is offered first.
        offer.distance = reach + 2
        offer.act = throwStone
        return offer
      }
      return null
    })
  }, [bed, camera, open, play])

  useFrame(({ clock }, elapsed) => {
    const { flight, fleet } = play
    if (!flight.flying && !play.sailing) return
    const delta = Math.min(.05, elapsed)

    const stone = pebble.current
    if (flight.flying && stone) {
      flight.vy -= GRAVITY * delta
      flight.x += flight.vx * delta
      flight.y += flight.vy * delta
      flight.z += flight.vz * delta
      flight.age += delta
      const floor = bed(flight.x, flight.z)
      let landed = flight.age > 8, wet = false
      if (floor >= WATER_LEVEL) {
        if (flight.y <= floor + .04) {
          landed = true
          cue('thud', flight.x, floor, flight.z)
        }
      } else if (flight.y <= WATER_LEVEL) {
        const run = Math.hypot(flight.vx, flight.vz)
        if (run > SKIP_SPEED && -flight.vy < run * SKIP_SLOPE && flight.skips < MAX_SKIPS) {
          // The stone glances off and loses some of its run. Each hop is shorter than the one before.
          const keep = .74 + Math.random() * .1
          flight.skips++
          flight.y = WATER_LEVEL + .01
          flight.vy = Math.min(-flight.vy * SKIP_BOUNCE, SKIP_RISE)
          flight.vx *= keep
          flight.vz *= keep
          ripple(flight.x, flight.z, .55)
          cue('skip', flight.x, WATER_LEVEL, flight.z, Math.max(.35, 1 - flight.skips * .1))
        } else {
          landed = wet = true
          ripple(flight.x, flight.z, 1)
          cue('plop', flight.x, WATER_LEVEL, flight.z)
        }
      }
      const thrown = signals.thrown
      thrown.x = flight.x
      thrown.y = flight.y
      thrown.z = flight.z
      if (landed) {
        flight.flying = thrown.flying = false
        thrown.wet = wet
        thrown.landedAt = performance.now() / 1000
        stone.position.set(0, AWAY, 0)
      } else {
        stone.position.set(flight.x, flight.y, flight.z)
        stone.rotation.y = flight.age * 14
      }
    }

    const boats = paper.current
    if (!play.sailing || !boats) return
    const { matrix, position, turn, lean, scale } = play
    const now = clock.elapsedTime
    const wind = signals.wind
    const downwind = Math.atan2(wind.x, -wind.z)
    for (let i = 0; i < fleet.length; i++) {
      const boat = fleet[i]
      if (!boat.afloat) continue
      boat.age += delta
      if (now >= boat.steerAt) {
        // A few times a second, take the course nearest the wind that stays on open water. A boat against a bank
        // slides along it, and one with no open water around it stays where it is.
        boat.steerAt = now + .3
        boat.pace = 0
        for (let k = 0; k < SAIL_TURNS.length; k++) {
          const off = SAIL_TURNS[k]
          if (!open(boat.x + Math.sin(downwind + off) * .9, boat.z - Math.cos(downwind + off) * .9)) continue
          boat.course = downwind + off
          boat.pace = (.5 + .9 * wind.strength + .8 * wind.gust) * (1 - Math.abs(off) / 3.4)
          break
        }
      }
      const ease = approach(.9, delta)
      boat.vx += (Math.sin(boat.course) * boat.pace - boat.vx) * ease
      boat.vz += (-Math.cos(boat.course) * boat.pace - boat.vz) * ease
      boat.x += boat.vx * delta
      boat.z += boat.vz * delta
      if (Math.abs(boat.vx) + Math.abs(boat.vz) > .08) {
        const toward = Math.atan2(boat.vx, -boat.vz) - boat.heading
        boat.heading += (toward - Math.PI * 2 * Math.round(toward / (Math.PI * 2))) * approach(1.6, delta)
      }
      // At the end of its time the boat settles lower and goes under.
      const sinking = clamp((boat.age - BOAT_SECONDS) / SINK_SECONDS, 0, 1)
      if (sinking >= 1) {
        boat.afloat = false
        play.sailing--
        ripple(boat.x, boat.z, .3)
        scale.setScalar(0)
      } else scale.setScalar(1 - .6 * sinking)
      position.set(boat.x, WATER_LEVEL + .02 + .012 * Math.sin(now * 2.3 + i * 1.9) - .12 * sinking, boat.z)
      lean.set(.05 * Math.sin(now * 1.7 + i) + .5 * sinking, Math.PI - boat.heading, .07 * Math.sin(now * 2.1 + i * 2.6), 'YXZ')
      boats.setMatrixAt(i, matrix.compose(position, turn.setFromEuler(lean), scale))
    }
    boats.instanceMatrix.needsUpdate = true
    boats.position.y = play.sailing ? 0 : AWAY
  })

  return (
    <>
      <mesh ref={pebble} geometry={play.stone} material={play.stoneMaterial} position-y={AWAY} />
      <instancedMesh ref={paper} args={[play.boat, play.boatMaterial, BOATS]} position-y={AWAY} />
    </>
  )
}
