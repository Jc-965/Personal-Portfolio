import { memo, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { atmosphereFor } from '../atmosphere.ts'
import type { PlacedObject } from '../placement.ts'
import { seededRandom } from '../seededRandom.ts'
import { activeWorld, groundHeight, terrainGrid } from '../terrainCache.ts'
import { TERRAIN_HALF_SIZE, sampleGrid } from '../terrainField.ts'
import { WATER_LEVEL } from '../worlds.ts'
import { emitCall, hearAnimal, signals } from '../worldSignals.ts'
import { createAnimalGeometry } from './animalDefinitions.ts'
import { createAnimalMaterial } from './animalMaterial.ts'
import { placeAnimals } from './animalPlacement.ts'
import { createPose, measurePostures, type Postures } from './animalRig.ts'
import { createAgent, introduce, setDown, think, type World } from './behaviour.ts'
import Flock from './Flock'
import { animate, dangle, move } from './locomotion.ts'
import { sunAt, surveyTrees } from './surroundings.ts'

interface AnimalsProps {
  isMobile: boolean
  /** Receives the group whose children are the animals, one mesh each, named after their species. */
  animalsRef: RefObject<THREE.Group | null>
  /** The animal the visitor is carrying. The simulation leaves it alone until it is set down. */
  carriedRef: RefObject<THREE.Mesh | null>
  getDeformOffset: (worldX: number, worldZ: number) => number
  trees: PlacedObject[]
}

/** A camera move longer than this in one frame is a cut to another viewpoint and not the visitor walking. */
const CUT = 6

/**
 * The animals of the valley. behaviour.ts decides what each one does and locomotion.ts moves and poses it. This
 * component builds the models, feeds the simulation what the scene knows, and copies the results onto the meshes.
 *
 * Each mesh reports its animal's current action in `userData.action`.
 */
function Animals({ isMobile, animalsRef, carriedRef, getDeformOffset, trees }: AnimalsProps) {
  const herd = useMemo(() => {
    const { kind, seed } = activeWorld()
    const random = seededRandom(seed * 9323 + 77)
    const models = new Map<string, { geometry: THREE.BufferGeometry; postures: Postures }>()
    const placed = placeAnimals(isMobile)
    const leader = placed.findIndex(animal => animal.type === 'deer')
    const animals = placed.map((animal, index) => {
      // One model per species, plus the antlered deer that leads the herd.
      const key = index === leader ? 'stag' : animal.type
      let model = models.get(key)
      if (!model) {
        const geometry = createAnimalGeometry(animal.type, kind, index === leader)
        geometry.computeBoundingBox()
        // A pose reaches a little past the resting model, and culling tests the resting model's sphere.
        geometry.computeBoundingSphere()
        geometry.boundingSphere!.radius *= 1.3
        model = { geometry, postures: measurePostures(animal.type, geometry.attributes.position.array, geometry.attributes.rig.array) }
        models.set(key, model)
      }
      const clearance = -model.geometry.boundingBox!.min.y * animal.scale
      const agent = createAgent(index, animal.type, animal.scale, animal.position.x, animal.position.y + clearance,
        animal.position.z, animal.rotation, clearance, random)
      if (animal.isFlying) {
        agent.flying = true
        agent.airborne = false
        agent.action = 'soar'
      }
      const pose = createPose(animal.type)
      return { ...model, type: animal.type, scale: animal.scale, agent, pose, material: createAnimalMaterial(pose) }
    })
    const agents = animals.map(animal => animal.agent)
    introduce(agents)
    return { animals, agents, random, geometries: [...models.values()].map(model => model.geometry) }
  }, [isMobile])

  // What the animals can sense. The frame loop refreshes the fields that change.
  const world = useMemo<World>(() => {
    const grid = terrainGrid()
    return {
      now: 0,
      mode: signals.mode,
      mood: atmosphereFor(activeWorld()).mood,
      waterLevel: WATER_LEVEL,
      limit: TERRAIN_HALF_SIZE - 6,
      ground: (x, z) => groundHeight(x, z) + getDeformOffset(x, z),
      meadow: (x, z) => grid ? sampleGrid(grid, x, z, 3) : 0,
      visitor: { present: false, x: 0, y: 0, z: 0, forwardX: 0, forwardZ: -1, speed: 0 },
      eye: { x: 0, y: 0, z: 0 },
      brush: signals.brush,
      whistleAt: signals.whistleAt,
      wind: signals.wind,
      fire: signals.fire,
      agents: herd.agents,
      trees: surveyTrees(trees, activeWorld().kind),
      random: herd.random,
      call: (agent, mood) => emitCall(agent.type, mood, agent.x, agent.y, agent.z),
    }
  }, [herd, trees, getDeformOffset])

  const shadows = useRef<THREE.InstancedMesh>(null)
  const shadow = useMemo(() => ({
    geometry: new THREE.CircleGeometry(1, 12).rotateX(-Math.PI / 2),
    material: new THREE.MeshBasicMaterial({
      color: '#1d2130', transparent: true, opacity: .3, depthWrite: false, fog: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }),
  }), [])
  const scratch = useMemo(() => {
    const footprint = new THREE.Object3D()
    footprint.rotation.order = 'YZX'
    // `settled` is when the camera last stopped cutting between viewpoints.
    return { footprint, forward: new THREE.Vector3(), settled: 0 }
  }, [])

  useEffect(() => () => {
    for (const animal of herd.animals) animal.material.dispose()
    for (const geometry of herd.geometries) geometry.dispose()
  }, [herd])
  useEffect(() => () => {
    shadow.geometry.dispose()
    shadow.material.dispose()
  }, [shadow])

  // Yaw first, then pitch, then roll, so an animal leans with the slope in its own frame.
  useLayoutEffect(() => {
    animalsRef.current?.children.forEach((child, i) => {
      const { agent } = herd.animals[i]
      child.rotation.order = 'YZX'
      child.position.set(agent.x, agent.y, agent.z)
      child.rotation.set(0, agent.heading, 0)
      child.userData.action = agent.action
    })
  }, [animalsRef, herd])

  useFrame(({ camera }, delta) => {
    const children = animalsRef.current?.children
    const pool = shadows.current
    if (!children || !pool) return
    const dt = Math.min(.07, delta)
    const { animals } = herd
    const { footprint, forward } = scratch
    world.now += dt
    world.mode = signals.mode
    world.whistleAt = signals.whistleAt
    world.brush = signals.brush
    world.wind = signals.wind
    world.fire = signals.fire

    // In explore mode the camera is the visitor on foot. A cut to another viewpoint, such as a change of perch or
    // the framing of a photo, is not the visitor moving, so the animals ignore the camera until it settles.
    const { eye, visitor } = world
    const moved = Math.hypot(camera.position.x - eye.x, camera.position.z - eye.z)
    eye.x = camera.position.x
    eye.y = camera.position.y
    eye.z = camera.position.z
    if (moved > CUT) scratch.settled = world.now + .3
    visitor.present = world.mode === 'explore' && world.now >= scratch.settled
    if (visitor.present) {
      camera.getWorldDirection(forward)
      const flat = Math.hypot(forward.x, forward.z) || 1
      visitor.x = eye.x
      visitor.y = eye.y
      visitor.z = eye.z
      visitor.forwardX = forward.x / flat
      visitor.forwardZ = forward.z / flat
      visitor.speed += (moved / dt - visitor.speed) * Math.min(1, dt * 6)
    } else visitor.speed = 0

    for (let i = 0; i < children.length; i++) {
      const child = children[i], animal = animals[i]
      const a = animal.agent
      if (carriedRef.current === child) {
        // The visitor holds this one. AnimalInteraction moves the mesh, and the animal paddles the air.
        if (!a.carried) {
          a.carried = true
          a.action = child.userData.action = 'carried'
        }
        a.x = child.position.x
        a.y = child.position.y
        a.z = child.position.z
        dangle(a, world, dt, animal.pose)
        child.rotation.x *= .9
        child.rotation.z *= .9
        pool.setMatrixAt(i, footprint.matrix.makeScale(0, 0, 0))
        continue
      }
      // AnimalInteraction leaves the place an animal was set down in userData.basePosition.
      const dropped = child.userData.basePosition as THREE.Vector3 | undefined
      if (dropped) {
        setDown(a, world, dropped.x, dropped.y, dropped.z)
        child.userData.basePosition = undefined
      } else if (a.carried) setDown(a, world, child.position.x, child.position.y, child.position.z)
      // The animal under the pointer stops and looks up, unless it is running from something.
      a.hovered = world.mode === 'sculpt' && child.userData.hovered === true && a.action !== 'flee'

      if (world.now >= a.nextThink) {
        think(a, world)
        a.sun += (sunAt(a.x, a.z) - a.sun) * .35
      }
      move(a, world, dt)
      animate(a, world, dt, animal.pose, animal.postures)

      child.position.set(a.x, a.y, a.z)
      child.rotation.set(a.roll + a.lean, a.heading, a.pitch)
      if (child.userData.action !== a.action) child.userData.action = a.action

      // A soft shadow on the ground under the animal. It shrinks under a bird as the bird climbs.
      const aloft = a.flying || a.airborne
      if (a.perched || a.afloat) footprint.scale.set(0, 0, 0)
      else if (aloft) {
        const floor = Math.max(world.ground(a.x, a.z), WATER_LEVEL)
        const fade = Math.max(.25, 1 - (a.y - floor) / 26)
        footprint.position.set(a.x, floor + .07, a.z)
        footprint.rotation.set(0, a.heading, 0)
        footprint.scale.set(a.halfLength * 1.5 * fade, 1, (a.halfWidth * 1.9 + (a.flying ? a.scale * .2 : 0)) * fade)
      } else {
        footprint.position.set(a.x, a.y - a.clearance + a.drop + .07, a.z)
        footprint.rotation.set(a.roll, a.heading, a.pitch)
        footprint.scale.set(a.halfLength * 1.5, 1, a.halfWidth * 1.9)
      }
      footprint.updateMatrix()
      pool.setMatrixAt(i, footprint.matrix)
    }
    pool.instanceMatrix.needsUpdate = true

    // The soundscape follows each animal through a copy of its state, made only while the sound is on.
    if (signals.listening) {
      for (let i = 0; i < animals.length; i++) hearAnimal(i, animals[i].agent)
      signals.animalCount = Math.min(animals.length, signals.animals.length)
    }
  })

  return (
    <>
      <instancedMesh ref={shadows} args={[shadow.geometry, shadow.material, herd.animals.length]} frustumCulled={false} />
      <group ref={animalsRef}>
        {herd.animals.map((animal, i) => (
          <mesh key={i} name={animal.type} geometry={animal.geometry} material={animal.material} scale={animal.scale} />
        ))}
      </group>
      <Flock isMobile={isMobile} />
    </>
  )
}

export default memo(Animals)
