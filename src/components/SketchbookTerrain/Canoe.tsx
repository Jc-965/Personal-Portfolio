import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { activity, board, leave, resetActivity } from './activity.ts'
import { STROKE_CATCH, boats, createBoat, launch } from './boats.ts'
import { canoe, paddle } from './fieldModels.ts'
import { provideInteraction, type Interaction } from './interact.ts'
import { sunlightAt } from './population.ts'
import type { TerrainHeightSampler } from './sketchbookCamera.ts'
import { BEACH, mooringAt, siteYaw } from './siteParts.ts'
import { worldLayout } from './terrainCache.ts'
import { nearness } from './useAction.ts'
import { plantMaterial } from './vegetation.ts'
import { beside } from './worldLayout.ts'
import { cue } from './worldSignals.ts'
import { WATER_LEVEL } from './worlds.ts'

/** How far from a canoe the visitor can board it. */
const BOARD_REACH = 3.4
/** How deep the keel rides under the surface. */
const KEEL_DEPTH = .08
/** Where the paddler's hands hold the paddle while it rests: to the right, above the keel, and ahead. */
const REST = [0, .56, .5] as const
/** Far below the world, where the paddle waits while nobody is paddling. The camera never sees that far. */
const AWAY = -9000

/**
 * The canoe of every dock and river landing, and the paddle of the one the visitor is in. A canoe floats at the
 * end of its jetty or lies on the shore until the visitor boards it. boats.ts moves the boat that is being
 * paddled, and the camera controller seats the visitor in it. A canoe stays where the visitor leaves it.
 *
 * `bed` is the sculpted ground with no floor at the water level.
 */
export default function Canoe({ bed }: { bed: TerrainHeightSampler }) {
  const hulls = useRef<THREE.InstancedMesh>(null)
  const blade = useRef<THREE.Mesh>(null)
  const fleet = useMemo(() => {
    boats.length = 0
    for (const site of worldLayout().sites) {
      const yaw = siteYaw(site)
      if (site.kind === 'dock') {
        const mooring = mooringAt(site)
        boats.push(createBoat(mooring.x, mooring.z, yaw - .2, false))
      } else if (site.kind === 'boat') {
        const shore = beside(site, BEACH[0], BEACH[1])
        boats.push(createBoat(shore.x, shore.z, yaw - 1.1, true))
      }
    }
    const hull = canoe()
    hull.setAttribute('lit', new THREE.InstancedBufferAttribute(Float32Array.from(boats, boat => sunlightAt(boat.x, boat.z)), 1))
    return {
      hull,
      paddle: paddle(),
      material: plantMaterial(0, true),
      paddleMaterial: plantMaterial(0, true),
      // The revision of each boat that its instance was last written from.
      seen: boats.map(() => -1),
      matrix: new THREE.Matrix4(),
      position: new THREE.Vector3(),
      turn: new THREE.Quaternion(),
      lean: new THREE.Euler(),
      scale: new THREE.Vector3(1, 1, 1),
    }
  }, [])
  useEffect(() => () => {
    boats.length = 0
    resetActivity()
    fleet.hull.dispose()
    fleet.paddle.dispose()
    fleet.material.dispose()
    fleet.paddleMaterial.dispose()
  }, [fleet])

  // Board the nearest canoe, or step out of the one the visitor is in.
  useEffect(() => {
    const offer: Interaction = { id: '', label: '', distance: 0, act: leave }
    const acts = boats.map((boat, index) => () => {
      if (boat.beached && !launch(boat, bed)) return
      board(index)
      cue('hull', boat.x, WATER_LEVEL, boat.z, .7)
    })
    return provideInteraction(view => {
      if (activity.kind === 'canoe') {
        // Stepping out ranks ahead of everything, so the visitor can always leave the boat.
        offer.id = 'canoe:out'
        offer.label = 'Step out'
        offer.distance = -1
        offer.act = leave
        return offer
      }
      if (activity.kind !== 'walk') return null
      offer.distance = Infinity
      for (let i = 0; i < boats.length; i++) {
        const rank = nearness(view, boats[i].x, WATER_LEVEL + .25, boats[i].z, BOARD_REACH)
        if (rank >= offer.distance) continue
        offer.distance = rank
        offer.id = 'canoe:' + i
        offer.label = boats[i].beached ? 'Launch the canoe' : 'Take the canoe out'
        offer.act = acts[i]
      }
      return offer.distance === Infinity ? null : offer
    })
  }, [bed])

  useFrame(({ clock }) => {
    const instances = hulls.current
    if (!instances) return
    const { seen, matrix, position, turn, lean, scale } = fleet
    let wrote = false
    for (let i = 0; i < boats.length; i++) {
      const boat = boats[i]
      if (seen[i] === boat.revision) continue
      seen[i] = boat.revision
      // A beached canoe lies over on one side of its keel. A floating one rides just under the surface.
      const crewed = activity.kind === 'canoe' && activity.boat === i
      const y = boat.beached ? bed(boat.x, boat.z) + .12
        : WATER_LEVEL - KEEL_DEPTH + (crewed ? .015 * Math.sin(clock.elapsedTime * 1.7) : 0)
      position.set(boat.x, y, boat.z)
      turn.setFromEuler(lean.set(0, Math.PI - boat.heading, boat.beached ? .3 : boat.roll, 'YXZ'))
      instances.setMatrixAt(i, matrix.compose(position, turn, scale))
      wrote = true
    }
    if (wrote) instances.instanceMatrix.needsUpdate = true

    // The paddle follows the canoe that is being paddled. It rests across the gunwales between strokes, and a
    // stroke dips the blade on one side, sweeps it back, and lifts it forward again.
    const held = blade.current
    if (!held) return
    const boat = activity.kind === 'canoe' ? boats[activity.boat] : undefined
    if (!boat) {
      if (held.position.y !== AWAY) held.position.set(0, AWAY, 0)
      return
    }
    const pull = boat.stroke
    const working = pull > 0
    // `dip` is 1 while the blade is under water, and `sweep` runs from the catch ahead to the release astern.
    const dip = working ? THREE.MathUtils.smoothstep(pull, STROKE_CATCH - .12, STROKE_CATCH + .04)
      * (1 - THREE.MathUtils.smoothstep(pull, .62, .8)) : 0
    const sweep = working ? THREE.MathUtils.smoothstep(pull, STROKE_CATCH, .7) : 0
    const side = boat.side
    const across = REST[0] + side * .5 * (working ? 1 : 0)
    const up = REST[1] + .22 * (working ? 1 - dip : 0) - .1 * dip
    const along = REST[2] + (working ? .35 - .9 * sweep : 0)
    const sin = Math.sin(boat.heading), cos = Math.cos(boat.heading)
    held.position.set(boat.x + cos * across + sin * along, WATER_LEVEL - KEEL_DEPTH + up, boat.z + sin * across - cos * along)
    // At rest the shaft lies across the boat. In a stroke it stands up with the blade outboard on the working
    // side, and tips from blade-forward at the catch to blade-aft at the release. The model's +x is the port side.
    lean.set(working ? 1.1 * sweep - .5 : 0, Math.PI - boat.heading, working ? -side * (.25 + .2 * dip) : Math.PI / 2 - .08, 'YXZ')
    held.quaternion.setFromEuler(lean)
  })

  if (!boats.length) return null
  return (
    <>
      <instancedMesh ref={hulls} args={[fleet.hull, fleet.material, boats.length]} frustumCulled={false} />
      <mesh ref={blade} geometry={fleet.paddle} material={fleet.paddleMaterial} position-y={AWAY} />
    </>
  )
}
