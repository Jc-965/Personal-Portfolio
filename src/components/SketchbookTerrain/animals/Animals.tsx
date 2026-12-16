import { memo, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { atmosphereFor } from '../atmosphere.ts'
import { provideInteraction, type Interaction } from '../interact.ts'
import type { PlacedObject } from '../placement.ts'
import { ripple } from '../ripples.ts'
import { seededRandom } from '../seededRandom.ts'
import { activeWorld, groundHeight, terrainGrid, worldLayout } from '../terrainCache.ts'
import { TERRAIN_HALF_SIZE, sampleGrid } from '../terrainField.ts'
import { nearness } from '../useAction.ts'
import { footings } from '../worldLayout.ts'
import { campusFor } from '../campus/gate.ts'
import { WATER_LEVEL } from '../worlds.ts'
import { cue, emitCall, hearAnimal, signals } from '../worldSignals.ts'
import { createAnimalBatch } from './animalBatch.ts'
import { createAnimalGeometry, createPropGeometry } from './animalDefinitions.ts'
import { placeFauna } from './animalPlacement.ts'
import { POSE, createPose, measurePostures, type Postures } from './animalRig.ts'
import { PET, createAgent, hide, introduce, noticeThrow, pet, pickedUp, setDown, think, type Agent, type World } from './behaviour.ts'
import { nameOf } from './fieldNotes.ts'
import Flock from './Flock'
import { animate, dangle, move } from './locomotion.ts'
import { LANDED, STICK, createStick, restStick, stepStick, throwStick } from './stick.ts'
import { sunAt, surveyTrees } from './surroundings.ts'

interface AnimalsProps {
  isMobile: boolean
  /**
   * Receives a group with one child per animal. The children are handles and are never drawn: each carries the
   * animal's species in `name`, its place in `position`, and its current action in `userData.action`.
   */
  animalsRef: RefObject<THREE.Group | null>
  /** The handle of the animal the visitor is carrying. The simulation leaves it alone until it is set down. */
  carriedRef: RefObject<THREE.Mesh | null>
  getDeformOffset: (worldX: number, worldZ: number) => number
  trees: PlacedObject[]
}

/** A camera move longer than this in one frame is a cut to another viewpoint and not the visitor walking. */
const CUT = 6
/** The most hearts in the air at once. */
const HEARTS = 4
/** How far the visitor reaches to pet an animal, beyond its own radius, and to pick up the stick. */
const PET_REACH = 3.1
const STICK_REACH = 3.4
/**
 * An animal or the stick ranks this much nearer than it is among the things in reach. Both are small, and the
 * visitor walked up to them, so they come before an offer that holds anywhere on a shore.
 */
const FAVOUR = .7
/** The cosine of the widest angle from the middle of the view at which an animal is posed. Wider than any screen. */
const POSED_WITHIN = .5
const STICK_SCALE = 1.5

// A handle is a mesh so that the rest of the scene can keep a reference to it, and it shares one empty geometry
// and one material with every other handle. None of them is ever added to the scene.
const HANDLE_GEOMETRY = new THREE.BufferGeometry()
const HANDLE_MATERIAL = new THREE.MeshBasicMaterial()

/** Write the transform of an animal's shadow: a unit disc turned like the body and stretched to its footprint. */
function writeShadow(matrix: { [index: number]: number }, index: number, x: number, y: number, z: number,
  heading: number, pitch: number, roll: number, length: number, width: number) {
  const ch = Math.cos(heading), sh = Math.sin(heading)
  const cp = Math.cos(pitch), sp = Math.sin(pitch)
  const cr = Math.cos(roll), sr = Math.sin(roll)
  const at = index * 16
  matrix[at] = ch * cp * length
  matrix[at + 1] = sp * length
  matrix[at + 2] = -sh * cp * length
  matrix[at + 4] = sh * sr - ch * sp * cr
  matrix[at + 5] = cp * cr
  matrix[at + 6] = sh * sp * cr + ch * sr
  matrix[at + 8] = (ch * sp * sr + sh * cr) * width
  matrix[at + 9] = -cp * sr * width
  matrix[at + 10] = (ch * cr - sh * sp * sr) * width
  matrix[at + 12] = x
  matrix[at + 13] = y
  matrix[at + 14] = z
}

/**
 * The animals of the valley. behaviour.ts decides what each one does and locomotion.ts moves and poses it. This
 * component builds the models, feeds the simulation what the scene knows, and writes the results into the batch
 * that draws every animal, burrow, and prop in one call.
 *
 * It also offers the visitor what they can do with an animal in Explore, through interact.ts: pet the one they
 * face, pick up the stick, and throw it. Petting in Sculpt arrives from AnimalInteraction as `userData.pet` on
 * a handle.
 */
function Animals({ isMobile, animalsRef, carriedRef, getDeformOffset, trees }: AnimalsProps) {
  const herd = useMemo(() => {
    const { kind, seed } = activeWorld()
    const random = seededRandom(seed * 9323 + 77)
    const models = new Map<string, { geometry: THREE.BufferGeometry; postures: Postures; clearance: number }>()
    const fauna = placeFauna(isMobile)
    const animals = fauna.animals.map((placed, index) => {
      // One model per species and variant: a doe, the antlered deer that leads the herd, and a fawn.
      const key = placed.type + ':' + placed.variant
      let model = models.get(key)
      if (!model) {
        const geometry = createAnimalGeometry(placed.type, kind, placed.variant)
        geometry.computeBoundingBox()
        model = {
          geometry,
          postures: measurePostures(placed.type, geometry.attributes.position.array, geometry.attributes.rig.array),
          clearance: -geometry.boundingBox!.min.y,
        }
        models.set(key, model)
      }
      const clearance = model.clearance * placed.scale
      const agent = createAgent(index, placed.type, placed.scale, placed.position.x, placed.position.y + clearance,
        placed.position.z, placed.rotation, clearance, random, placed.variant === 'young')
      if (placed.isFlying) {
        agent.flying = true
        agent.airborne = false
        agent.action = 'soar'
      }
      const den = fauna.burrows[placed.burrow]
      if (den) {
        agent.refuge = true
        agent.denX = den.x
        agent.denZ = den.z
      }
      return { ...model, agent }
    })
    const agents = animals.map(animal => animal.agent)
    introduce(agents, fauna.animals)

    // The batch draws the animals first, then the burrows, the stick, and the hearts.
    const props = { burrow: createPropGeometry('burrow', kind), stick: createPropGeometry('stick', kind), heart: createPropGeometry('heart', kind) }
    const batch = createAnimalBatch([
      ...animals.map(animal => animal.geometry),
      ...fauna.burrows.map(() => props.burrow),
      props.stick,
      ...Array.from({ length: HEARTS }, () => props.heart),
    ])
    const slots = { burrow: animals.length, stick: animals.length + fauna.burrows.length, heart: animals.length + fauna.burrows.length + 1 }
    const posed = animals.map((animal, index) => {
      // No two coats are quite the same shade, and the young are a little paler.
      const shade = .95 + random() * .1 + (animal.agent.young ? .05 : 0)
      batch.tint(index, shade, shade, shade)
      return { ...animal, pose: createPose(animal.agent.type, batch.pose(index)) }
    })
    for (const geometry of [...models.values()].map(model => model.geometry)) geometry.dispose()
    for (const geometry of Object.values(props)) geometry.dispose()
    // A prop has no pose, only the share of sunlight that reaches it. The hearts are a little brighter than
    // the light makes them, so they read against any ground.
    const burrowPoses = fauna.burrows.map((_, index) => batch.pose(slots.burrow + index))
    for (const pose of burrowPoses) pose[POSE.sun] = 1
    batch.pose(slots.stick)[POSE.sun] = 1
    for (let i = 0; i < HEARTS; i++) {
      batch.pose(slots.heart + i)[POSE.sun] = 1
      batch.tint(slots.heart + i, 1.3, 1.15, 1.15)
    }

    // One handle per animal for the rest of the scene: the pointer, the photo framing, and the soundscape.
    const handles = new THREE.Group()
    for (const { agent } of posed) {
      const handle = new THREE.Mesh(HANDLE_GEOMETRY, HANDLE_MATERIAL)
      handle.name = agent.type
      handle.position.set(agent.x, agent.y, agent.z)
      handle.userData.action = agent.action
      // What AnimalInteraction needs to find the animal under the pointer: the middle of the body and its size.
      handle.userData.lift = agent.back * .5
      handle.userData.reach = Math.max(agent.halfLength, agent.back * .5) + .15
      handles.add(handle)
    }

    return { animals: posed, agents, random, batch, slots, handles, burrows: fauna.burrows, burrowPoses, stickStart: fauna.stick }
  }, [isMobile])

  // What the animals can sense. The frame loop refreshes the fields that change.
  const world = useMemo<World>(() => {
    const grid = terrainGrid()
    const active = activeWorld()
    const mood = atmosphereFor(active).mood
    const ground = (x: number, z: number) => groundHeight(x, z) + getDeformOffset(x, z)
    const { stickStart } = herd
    // The solid pieces of the landmarks: a hut, a tent, a cairn. The animals walk around them.
    const solid = worldLayout().sites.flatMap(footings)
    // On the campus every building is a wall to the animals too.
    const walled = campusFor(active)?.walled
    const built: World = {
      now: 0,
      mode: signals.mode,
      mood,
      waterLevel: WATER_LEVEL,
      limit: TERRAIN_HALF_SIZE - 6,
      ground,
      blocked(x, z) {
        if (walled?.(x, z)) return true
        for (const footing of solid) {
          const dx = x - footing.x, dz = z - footing.z
          if (dx * dx + dz * dz < footing.radius * footing.radius) return true
        }
        return false
      },
      meadow: (x, z) => grid ? sampleGrid(grid, x, z, 3) : 0,
      visitor: { present: false, x: 0, y: 0, z: 0, forwardX: 0, forwardZ: -1, speed: 0, seated: false, boating: false },
      eye: { x: 0, y: 0, z: 0 },
      brush: signals.brush,
      whistleAt: signals.whistleAt,
      wind: signals.wind,
      fire: signals.fire,
      litAt: 0,
      cold: active.kind === 2 || mood === 'dusk',
      places: worldLayout().sites.map(site => ({ x: site.x, z: site.z, name: site.label })),
      stick: createStick(stickStart.x, ground(stickStart.x, stickStart.z), stickStart.z, stickStart.rotation),
      dig: { x: 0, z: 0, radius: 0, at: 0, wet: false, raised: false },
      splash: { x: 0, z: 0, at: 0 },
      agents: herd.agents,
      trees: surveyTrees(trees, active.kind),
      random: herd.random,
      call: (agent, mood) => emitCall(agent.type, mood, agent.x, agent.y, agent.z),
    }
    // A fox lies up in its den when the world begins and comes out a little later.
    for (const agent of herd.agents) if (agent.type === 'fox' && agent.refuge) hide(agent, built, 14 + herd.random() * 22)
    return built
  }, [herd, trees, getDeformOffset])

  const shadows = useRef<THREE.InstancedMesh>(null)
  const shadow = useMemo(() => ({
    geometry: new THREE.CircleGeometry(1, 12).rotateX(-Math.PI / 2),
    material: new THREE.MeshBasicMaterial({
      color: '#1d2130', transparent: true, opacity: .3, depthWrite: false, fog: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }),
  }), [])

  // State of the frame loop and of what the visitor can use. None of it is React state.
  const scratch = useMemo(() => {
    return {
      forward: new THREE.Vector3(),
      /** When the camera last stopped cutting between viewpoints. */
      settled: 0,
      brushing: false,
      burning: signals.fire !== null,
      throws: signals.thrown.count,
      landedAt: signals.thrown.landedAt,
      burrow: 0,
      /** Each heart: time left from 1 to 0, and its place. */
      hearts: Array.from({ length: HEARTS }, () => ({ life: 0, wait: 0, x: 0, y: 0, z: 0, drift: 0 })),
      /** Where the visitor stood and looked when the prompt was last asked for. */
      eye: new THREE.Vector3(),
      aim: new THREE.Vector3(0, 0, -1),
    }
  }, [])

  useEffect(() => () => herd.batch.dispose(), [herd])
  useEffect(() => () => {
    shadow.geometry.dispose()
    shadow.material.dispose()
  }, [shadow])

  // The handles are not part of the scene, so the ref is set by hand.
  useLayoutEffect(() => {
    animalsRef.current = herd.handles
    return () => {
      if (animalsRef.current === herd.handles) animalsRef.current = null
    }
  }, [animalsRef, herd])

  // Hearts rise from an animal that liked being petted.
  const hearten = useMemo(() => (agent: Agent, count: number) => {
    let started = 0
    for (const heart of scratch.hearts) {
      if (heart.life > 0 || started >= count) continue
      heart.life = 1
      heart.wait = started * .22
      heart.drift = (started - (count - 1) / 2) * .5
      heart.x = agent.x
      heart.y = agent.y + agent.back + .3
      heart.z = agent.z
      started++
    }
  }, [scratch])

  // What the visitor can use in Explore: the animal they face, and the stick.
  useEffect(() => {
    const { agents } = herd
    const stick = world.stick
    const offer: Interaction = { id: '', label: '', distance: 0, act: () => {} }
    const labels = agents.map(agent => 'Pet the ' + nameOf(agent.type, agent.young))
    const ids = agents.map(agent => 'animal:' + agent.index)
    const pets = agents.map(agent => () => {
      const taken = pet(agent, world, false)
      if (taken !== PET.refused) hearten(agent, taken === PET.enjoyed ? 3 : 1)
    })
    const take = () => {
      if (stick.state === STICK.lying) stick.state = STICK.held
    }
    const hurl = () => {
      if (stick.state !== STICK.held) return
      const { eye, aim } = scratch
      throwStick(stick, eye.x, eye.y, eye.z, aim.x, aim.y, aim.z)
      noticeThrow(world)
      const thrown = signals.thrown
      thrown.kind = 'stick'
      thrown.flying = true
      thrown.wet = false
      thrown.landedAt = 0
      scratch.throws = ++thrown.count
    }
    return provideInteraction(view => {
      if (signals.mode !== 'explore') return null
      scratch.eye.copy(view.position)
      scratch.aim.copy(view.direction)
      // A visitor with the stick in hand throws it. Their hands are full, so nothing else is offered.
      if (stick.state === STICK.held) {
        offer.id = 'stick:throw'
        offer.label = 'Throw the stick'
        offer.distance = .5
        offer.act = hurl
        return offer
      }
      let best = Infinity, found = -1
      for (let i = 0; i < agents.length; i++) {
        const a = agents[i]
        if (a.hidden || a.carried || a.flying || a.perched) continue
        const near = nearness(view, a.x, a.y, a.z, PET_REACH + a.radius) * FAVOUR
        if (near < best) {
          best = near
          found = i
        }
      }
      const lying = stick.state === STICK.lying ? nearness(view, stick.x, stick.y, stick.z, STICK_REACH) * FAVOUR : Infinity
      if (lying < best) {
        offer.id = 'stick:take'
        offer.label = 'Pick up the stick'
        offer.distance = lying
        offer.act = take
        return offer
      }
      if (found < 0) return null
      offer.id = ids[found]
      offer.label = labels[found]
      offer.distance = best
      offer.act = pets[found]
      return offer
    })
  }, [herd, world, scratch, hearten])

  useFrame(({ camera }, delta) => {
    const handles = herd.handles.children
    const pool = shadows.current
    if (!pool) return
    const dt = Math.min(.07, delta)
    const { animals, batch, slots } = herd
    const { forward } = scratch
    const { stick } = world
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
    camera.getWorldDirection(forward)
    if (moved > CUT) scratch.settled = world.now + .3
    visitor.present = world.mode === 'explore' && world.now >= scratch.settled
    if (visitor.present) {
      const flat = Math.hypot(forward.x, forward.z) || 1
      visitor.x = eye.x
      visitor.y = eye.y
      visitor.z = eye.z
      visitor.forwardX = forward.x / flat
      visitor.forwardZ = forward.z / flat
      visitor.speed += (moved / dt - visitor.speed) * Math.min(1, dt * 6)
      visitor.seated = signals.seated
      visitor.boating = signals.boating
    } else {
      visitor.speed = 0
      // A visitor who leaves Explore with the stick in hand drops it where they stood.
      if (stick.state === STICK.held && world.mode !== 'explore') restStick(stick, visitor.x, visitor.z, world.now, world.ground, WATER_LEVEL)
    }

    // What has changed in the world since the last frame: a brush stroke that ended, a fire that was lit, and
    // something the visitor threw that has come down.
    const { brush } = world
    if (scratch.brushing && !brush.active) {
      const floor = world.ground(brush.x, brush.z)
      const { dig } = world
      dig.x = brush.x
      dig.z = brush.z
      dig.radius = brush.radius
      dig.at = world.now
      dig.wet = floor < WATER_LEVEL - .15
      dig.raised = signals.brush.mode === 'raise' && floor > WATER_LEVEL + 1
    }
    scratch.brushing = brush.active
    if (world.fire && !scratch.burning && world.now > 1) world.litAt = world.now
    scratch.burning = world.fire !== null
    const thrown = signals.thrown
    if (thrown.count !== scratch.throws) {
      // Someone else threw this one, so it is not the stick.
      scratch.throws = thrown.count
      scratch.landedAt = 0
    }
    if (thrown.kind !== 'stick' && thrown.landedAt !== scratch.landedAt) {
      scratch.landedAt = thrown.landedAt
      if (thrown.landedAt) {
        world.splash.x = thrown.x
        world.splash.z = thrown.z
        world.splash.at = world.now
      }
    }

    // The stick in the air, and the report of where it comes down.
    const landed = stepStick(stick, dt, world.now, world.ground, WATER_LEVEL, world.limit)
    if (stick.state === STICK.flying || landed) {
      thrown.x = stick.x
      thrown.y = stick.y
      thrown.z = stick.z
      if (landed) {
        thrown.flying = false
        thrown.wet = landed === LANDED.water
        thrown.landedAt = scratch.landedAt = performance.now() / 1000
        cue(thrown.wet ? 'plop' : 'thud', stick.x, stick.y, stick.z, .7)
        if (thrown.wet) ripple(stick.x, stick.z, .8)
      }
    }

    const shadowMatrix = pool.instanceMatrix.array
    for (let i = 0; i < animals.length; i++) {
      const handle = handles[i], animal = animals[i]
      const a = animal.agent
      if (carriedRef.current === handle) {
        // The visitor holds this one. AnimalInteraction moves the handle, and the animal paddles the air.
        if (!a.carried) {
          a.carried = true
          a.action = handle.userData.action = 'carried'
          pickedUp(a, world)
        }
        a.x = handle.position.x
        a.y = handle.position.y
        a.z = handle.position.z
        a.pitch *= .9
        a.roll *= .9
        a.shown = 1
        dangle(a, world, dt, animal.pose)
        batch.place(i, a.x, a.y, a.z, a.heading, a.pitch, a.roll, a.scale)
        writeShadow(shadowMatrix, i, 0, 0, 0, 0, 0, 0, 0, 0)
        continue
      }
      // AnimalInteraction leaves the place an animal was set down in userData.basePosition, and a pet in
      // userData.pet.
      const dropped = handle.userData.basePosition as THREE.Vector3 | undefined
      if (dropped) {
        setDown(a, world, dropped.x, dropped.y, dropped.z)
        handle.userData.basePosition = undefined
      } else if (a.carried) setDown(a, world, handle.position.x, handle.position.y, handle.position.z)
      if (handle.userData.pet) {
        handle.userData.pet = false
        const taken = pet(a, world, true)
        if (taken !== PET.refused) hearten(a, taken === PET.enjoyed ? 3 : 1)
      }
      // The animal under the pointer stops and looks up, unless it is running from something.
      a.hovered = world.mode === 'sculpt' && handle.userData.hovered === true && a.action !== 'flee' && a.action !== 'bolt'

      if (world.now >= a.nextThink) {
        think(a, world)
        a.sun += (sunAt(a.x, a.z) - a.sun) * .35
      }
      move(a, world, dt)
      // An animal shrinks into its refuge and grows out of it again.
      a.shown += ((a.hidden ? 0 : 1) - a.shown) * Math.min(1, dt * 12)
      handle.position.set(a.x, a.y, a.z)
      handle.userData.hidden = a.hidden
      if (handle.userData.action !== a.action) handle.userData.action = a.action
      if (a.shown < .02) {
        batch.hide(i)
        writeShadow(shadowMatrix, i, 0, 0, 0, 0, 0, 0, 0, 0)
        continue
      }

      // Pose only the animals that can be on screen. One behind the camera keeps the pose it had.
      const dx = a.x - eye.x, dy = a.y - eye.y, dz = a.z - eye.z
      const range = Math.sqrt(dx * dx + dy * dy + dz * dz)
      if (range < 6 || dx * forward.x + dy * forward.y + dz * forward.z > range * POSED_WITHIN) {
        animate(a, world, dt, animal.pose, animal.postures)
      } else animal.pose[POSE.sun] = a.sun
      batch.place(i, a.x, a.y, a.z, a.heading, a.pitch, a.roll + a.lean, a.scale * a.shown)

      // A soft shadow on the ground under the animal. It shrinks under a bird as the bird climbs.
      const aloft = a.flying || a.airborne
      if (a.perched || a.afloat) writeShadow(shadowMatrix, i, 0, 0, 0, 0, 0, 0, 0, 0)
      else if (aloft) {
        const floor = Math.max(world.ground(a.x, a.z), WATER_LEVEL)
        const fade = Math.max(.25, 1 - (a.y - floor) / 26) * a.shown
        writeShadow(shadowMatrix, i, a.x, floor + .07, a.z, a.heading, 0, 0,
          a.halfLength * 1.5 * fade, (a.halfWidth * 1.9 + (a.flying ? a.scale * .2 : 0)) * fade)
      } else {
        writeShadow(shadowMatrix, i, a.x, a.y - a.clearance + a.drop + .07, a.z, a.heading, a.pitch, a.roll,
          a.halfLength * 1.5 * a.shown, a.halfWidth * 1.9 * a.shown)
      }
    }
    pool.instanceMatrix.needsUpdate = true

    // One burrow a frame is set back on the ground, so all of them follow the land as the visitor sculpts.
    if (herd.burrows.length) {
      const index = scratch.burrow = (scratch.burrow + 1) % herd.burrows.length
      const burrow = herd.burrows[index]
      batch.place(slots.burrow + index, burrow.x, world.ground(burrow.x, burrow.z), burrow.z, burrow.rotation, 0, 0, burrow.scale)
      herd.burrowPoses[index][POSE.sun] = sunAt(burrow.x, burrow.z)
    }

    // The stick: in a terrier's mouth, in the air, or lying where it came to rest. A visitor who holds it sees
    // nothing of it.
    if (stick.state === STICK.carried) {
      const holder = world.agents[stick.holder]
      const reach = .6 * holder.scale
      stick.x = holder.x + Math.cos(holder.heading) * reach
      stick.z = holder.z - Math.sin(holder.heading) * reach
      stick.y = holder.y + .43 * holder.scale - holder.drop
      stick.heading = holder.heading + Math.PI / 2
    }
    if (stick.state === STICK.held) batch.hide(slots.stick)
    else batch.place(slots.stick, stick.x, stick.y, stick.z, stick.heading, stick.spin, 0, STICK_SCALE)

    // Hearts rise, swell, and fade, turned to face the camera.
    for (let i = 0; i < HEARTS; i++) {
      const heart = scratch.hearts[i]
      if (heart.life <= 0) {
        batch.hide(slots.heart + i)
        continue
      }
      if (heart.wait > 0) {
        heart.wait -= dt
        batch.hide(slots.heart + i)
        continue
      }
      heart.life -= dt / 1.5
      heart.y += dt * .9
      const along = 1 - heart.life
      const sway = Math.sin(along * 5 + i) * .18 + heart.drift * along
      const turn = Math.atan2(eye.x - heart.x, eye.z - heart.z)
      // A heart keeps about the same size on screen, whether the visitor stands beside the animal or looks
      // down on it from across the valley.
      const hx = eye.x - heart.x, hy = eye.y - heart.y, hz = eye.z - heart.z
      const size = Math.min(2.6, Math.max(.45, Math.sqrt(hx * hx + hy * hy + hz * hz) * .05))
      batch.place(slots.heart + i, heart.x + Math.cos(turn) * sway * size, heart.y, heart.z - Math.sin(turn) * sway * size, turn, 0, 0,
        Math.max(0, Math.sin(Math.min(1, along * 3) * Math.PI / 2) * Math.min(1, heart.life * 3)) * size)
    }
    batch.commit()

    // The soundscape follows each animal through a copy of its state, made only while the sound is on.
    if (signals.listening) {
      for (let i = 0; i < animals.length; i++) hearAnimal(i, animals[i].agent)
      signals.animalCount = Math.min(animals.length, signals.animals.length)
    }
  })

  return (
    <>
      <instancedMesh ref={shadows} args={[shadow.geometry, shadow.material, herd.animals.length]} frustumCulled={false} />
      <primitive object={herd.batch.mesh} dispose={null} />
      <Flock isMobile={isMobile} />
    </>
  )
}

export default memo(Animals)
