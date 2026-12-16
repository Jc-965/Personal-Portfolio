// The animals' bodies. behaviour.ts decides where an animal wants to be, and this module gets it there: it
// steers within the animal's turn and acceleration limits, keeps it off cliffs and out of deep water, seats it on
// the ground under its feet, and turns its state into the pose that the shader draws.
//
// Like behaviour.ts this is plain arithmetic with no rendering types. Nothing here allocates.
import { POSE, type Postures } from './animalRig.ts'
import { PET, bearing, call, clamp, passable, postureOf, wrap, type Agent, type World } from './behaviour.ts'

const TAU = Math.PI * 2
const GRAVITY = 16
/** Fraction of the way a value closes on its target in `dt` seconds at a given rate. */
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt)

let pushX = 0, pushZ = 0

/** Add a push away from an obstacle to the steering, growing as the animal gets closer than `radius` plus a body length. */
function repel(a: Agent, x: number, z: number, radius: number) {
  const dx = a.x - x, dz = a.z - z
  const d2 = dx * dx + dz * dz
  const reach = radius + 1
  if (d2 >= reach * reach || d2 < 1e-6) return
  const d = Math.sqrt(d2)
  pushX += dx / d * (reach - d)
  pushZ += dz / d * (reach - d)
}

/** Steer around a tree: around its trunk if the animal fits under the boughs, around the boughs if it does not. */
function avoidTree(a: Agent, w: World, index: number) {
  if (index < 0) return
  const tree = w.trees[index]
  repel(a, tree.x, tree.z, (a.back > tree.skirt ? tree.crown : tree.trunk) + a.radius * .6)
}

/** Steer around another animal, unless it is the one this animal is making for. */
function avoidAnimal(a: Agent, w: World, index: number) {
  if (index < 0 || index === a.target) return
  const other = w.agents[index]
  repel(a, other.x, other.z, (a.radius + other.radius) * .9)
}

/**
 * Find the course nearest to the wanted one that is open for the next few steps. Returns the offset from the
 * wanted course in radians. The side that was open last time is tried first, so the animal does not dither.
 */
function probe(a: Agent, w: World, here: number, course: number) {
  const reach = Math.max(1.3, a.speed * .6) + a.radius
  const side = a.detour < 0 ? -1 : 1
  for (let k = 0; k <= 5; k++) {
    for (let flip = 0; flip < (k ? 2 : 1); flip++) {
      const offset = k * .55 * (flip ? -side : side)
      const dx = Math.cos(course + offset) * reach, dz = -Math.sin(course + offset) * reach
      if (passable(a, w, here, a.x + dx * .5, a.z + dz * .5, reach * .5) && passable(a, w, here, a.x + dx, a.z + dz, reach)) return offset
    }
  }
  a.blocked += .12
  return a.detour
}

/** Put a bird down where it has arrived: on its tree top, or on the ground. */
function land(a: Agent, w: World) {
  a.flying = false
  a.hasGoal = false
  a.speed = a.vy = a.bank = a.roll = a.pitch = 0
  if (w.trees[a.perch]) a.perched = true
  else {
    a.perch = -1
    a.airborne = true
  }
}

function fly(a: Agent, w: World, dt: number) {
  const t = a.traits
  const landing = a.action === 'glide' && a.hasGoal
  let targetX: number, targetY: number, targetZ: number
  if (landing) {
    const tree = w.trees[a.perch]
    targetX = a.goalX
    targetZ = a.goalZ
    targetY = (tree ? w.ground(tree.x, tree.z) + tree.top : Math.max(w.ground(targetX, targetZ), w.waterLevel)) + a.clearance
  } else if (a.action === 'flee' && a.hasGoal) {
    targetX = a.goalX
    targetZ = a.goalZ
    targetY = a.altitude
  } else {
    // Circle the thermal by chasing a point a little way ahead on the ring.
    const angle = Math.atan2(a.z - a.orbitZ, a.x - a.orbitX) + a.spin * .7
    targetX = a.orbitX + Math.cos(angle) * a.orbit
    targetZ = a.orbitZ + Math.sin(angle) * a.orbit
    targetY = a.altitude
    // Soaring is mostly gliding, with a short burst of wingbeats every few seconds.
    if (w.now > a.flapUntil + 2.6 + a.index % 3) a.flapUntil = w.now + 1.1
  }
  const dx = targetX - a.x, dz = targetZ - a.z
  const flat = Math.sqrt(dx * dx + dz * dz)
  const course = Math.atan2(-dz, dx)

  if (landing && flat < 2.4) {
    // Final approach: flare, ease onto the landing point, and fold the wings on touchdown.
    const k = ease(4.5, dt)
    a.x += dx * k
    a.z += dz * k
    a.y += (targetY - a.y) * k
    a.speed = flat * 4.5
    a.vy = 0
    a.flapUntil = w.now + .25
    a.heading += clamp(wrap(course - a.heading), -5 * dt, 5 * dt)
    a.pitch += (.3 - a.pitch) * k
    a.bank *= 1 - k
    a.roll = a.bank
    if (flat < .12 && Math.abs(targetY - a.y) < .12) land(a, w)
    return
  }

  const turn = clamp(wrap(course - a.heading) * 2.4, -t.turn, t.turn)
  a.heading += turn * dt
  // Bank into the turn. A left turn raises the right wing.
  a.bank += (clamp(-turn * .42, -.7, .7) - a.bank) * ease(5, dt)

  // Come down along a glide slope when landing, and never fly into a hillside.
  const ahead = Math.max(w.ground(a.x + Math.cos(a.heading) * 2.5, a.z - Math.sin(a.heading) * 2.5), w.waterLevel) + 2.2 + a.clearance
  const aim = Math.max(ahead, landing ? targetY + Math.min(9, flat * .55) : targetY)
  a.vy += (clamp((aim - a.y) * 1.3, -3.4, 3.8) - a.vy) * ease(3, dt)
  a.y += a.vy * dt
  a.speed += ((a.action === 'flee' ? t.run * 1.25 : t.run) - a.vy * .5 - a.speed) * ease(2, dt)
  a.x = clamp(a.x + Math.cos(a.heading) * a.speed * dt, -w.limit, w.limit)
  a.z = clamp(a.z - Math.sin(a.heading) * a.speed * dt, -w.limit, w.limit)
  a.pitch += (clamp(a.vy * .09, -.35, .45) - a.pitch) * ease(4, dt)
  a.roll = a.bank
  if (!landing && a.hasGoal && flat < a.arrive) a.hasGoal = false
}

/** Hold a perched bird on its tree top, which rides the sculpted ground and leans with the wind. */
function roost(a: Agent, w: World, dt: number) {
  const tree = w.trees[a.perch]
  if (!tree) {
    a.perched = false
    a.airborne = true
    return
  }
  a.afloat = a.wet = a.swimming = false
  const lean = tree.sway * (w.wind.strength + w.wind.gust * .55)
  a.x = tree.perchX + w.wind.x * lean
  a.z = tree.perchZ + w.wind.z * lean
  a.y = w.ground(tree.x, tree.z) + tree.top + a.clearance - a.drop
  a.speed = a.vy = 0
  a.pitch *= 1 - ease(6, dt)
  a.roll *= 1 - ease(6, dt)
  if (a.facing) a.heading += clamp(wrap(bearing(a, a.faceX, a.faceZ) - a.heading), -3 * dt, 3 * dt)
}

function walk(a: Agent, w: World, dt: number) {
  const t = a.traits
  const here = w.ground(a.x, a.z)

  // Where to, and how fast.
  let want = 0
  let course = a.heading
  if (a.hasGoal) {
    let steerX = a.goalX - a.x, steerZ = a.goalZ - a.z
    const d = Math.sqrt(steerX * steerX + steerZ * steerZ)
    if (d <= a.arrive) a.hasGoal = false
    else if (!a.hovered) {
      // Steer around the nearest trees, the nearest animals, and the campfire.
      pushX = pushZ = 0
      avoidTree(a, w, a.tree0)
      avoidTree(a, w, a.tree1)
      avoidTree(a, w, a.tree2)
      avoidAnimal(a, w, a.near0)
      avoidAnimal(a, w, a.near1)
      if (w.fire) repel(a, w.fire.x, w.fire.z, 1.4 + a.radius)
      steerX = steerX / d + pushX * 1.3
      steerZ = steerZ / d + pushZ * 1.3
      const wanted = Math.atan2(-steerZ, steerX)
      // Look a few steps ahead a few times a second and swing around a cliff or deep water.
      if (w.now >= a.probeAt) {
        a.probeAt = w.now + .12
        a.detour = probe(a, w, here, wanted)
      }
      course = wanted + a.detour + a.zig
      // Ease off as the goal comes close.
      want = a.pace * Math.min(1, .3 + d / (a.pace * .5 + .6))
    }
  }
  if (!a.hasGoal && a.facing) course = bearing(a, a.faceX, a.faceZ)

  const error = wrap(course - a.heading)
  // The animals whose bodies follow the arc of a jump: the hoppers, a deer or a goat in flight, and a fox that
  // pounces.
  const bounds = (a.type === 'deer' || a.type === 'goat') && a.action === 'flee'
  const leaps = t.hops || bounds || a.action === 'pounce'
  // A hopping animal turns while its feet are on the ground.
  if (!(t.hops && a.airborne)) {
    const turn = t.turn * (a.speed < .4 ? 1.7 : 1) * dt
    a.heading += clamp(error, -turn, turn)
  }
  if (Math.abs(error) > 1.1) want *= .3
  if (a.wet) want = Math.min(want, a.swimming ? (t.swims ? t.swim : t.walk * 1.2) : Math.max(t.trot, t.swim))

  if (t.hops && !a.afloat) {
    // Hops are ballistic: a push, an arc, and a pause on landing. The arc's speed makes up for the pause.
    if (!a.airborne) {
      a.speed = 0
      if (want > .05 && w.now >= a.hopAt && Math.abs(error) < .9) {
        const fast = want > t.trot
        const lift = t.flies ? 1.7 : (fast ? 3.3 : 2.5) * Math.sqrt(a.scale / 2.1)
        const air = 2 * lift / GRAVITY
        const speed = want * (air + (fast ? .03 : .26)) / air
        const reach = speed * air
        if (passable(a, w, here, a.x + Math.cos(a.heading) * reach, a.z - Math.sin(a.heading) * reach, reach)) {
          a.vy = lift
          a.airborne = true
          a.speed = speed
          // A fleeing rabbit jinks from side to side.
          if (a.action === 'flee') a.zig = a.zig > 0 ? -.6 : .6
        } else a.probeAt = 0
      }
    }
  } else {
    a.speed += clamp(want - a.speed, -t.accel * 2 * dt, t.accel * dt)
    // A deer or a goat in flight bounds: it leaves the ground with every stride.
    if (bounds && !a.airborne && !a.wet && a.speed > t.trot) {
      a.airborne = true
      a.vy = 4.2
    }
  }

  // Step, unless the ground ahead is closed to this animal.
  if (a.speed > .001) {
    const step = a.speed * dt
    const cos = Math.cos(a.heading), sin = Math.sin(a.heading)
    const reach = step + a.radius * .5
    if (passable(a, w, here, a.x + cos * reach, a.z - sin * reach, reach)) {
      a.x += cos * step
      a.z -= sin * step
      a.blocked = Math.max(0, a.blocked - dt * .5)
      if (!a.airborne) a.gait += step * TAU / (t.stride * a.scale * (1 + .5 * Math.min(1, a.speed / t.run)))
    } else {
      a.speed = 0
      a.probeAt = 0
      a.blocked += dt
    }
  }
  // Never stand inside a trunk. An animal that finds itself in one, after being set down there, steps out of it.
  for (let k = 0; k < 3; k++) {
    const tree = w.trees[k === 0 ? a.tree0 : k === 1 ? a.tree1 : a.tree2]
    if (!tree) continue
    const dx = a.x - tree.x, dz = a.z - tree.z
    const d = Math.sqrt(dx * dx + dz * dz), gap = tree.trunk + a.radius * .5
    if (d < gap && d > 1e-4) {
      const out = Math.min(gap - d, 4 * dt)
      a.x += dx / d * out
      a.z += dz / d * out
    }
  }

  // Seat the body on the ground under its feet: the highest of the centre and the two pairs of feet.
  const cos = Math.cos(a.heading), sin = Math.sin(a.heading)
  const centre = w.ground(a.x, a.z)
  const front = w.ground(a.x + cos * a.halfLength, a.z - sin * a.halfLength)
  const back = w.ground(a.x - cos * a.halfLength, a.z + sin * a.halfLength)
  const right = w.ground(a.x + sin * a.halfWidth, a.z + cos * a.halfWidth)
  const left = w.ground(a.x - sin * a.halfWidth, a.z - cos * a.halfWidth)
  const seat = Math.max(centre, (front + back) / 2, (left + right) / 2) + a.clearance - a.drop
  const afloat = w.waterLevel - a.floatLine
  const floating = afloat > seat
  const rest = floating ? afloat : seat
  a.afloat = floating

  // Two thresholds, so an animal that walks the waterline does not flicker between wet and dry.
  const wasWet = a.wet
  a.wet = w.waterLevel - centre > (wasWet ? .02 : .12)
  a.swimming = t.swims ? floating : w.waterLevel - centre > t.wade + .05
  if (a.wet !== wasWet && w.now > 1) call(a, w, 'splash')

  if (a.airborne) {
    a.vy -= GRAVITY * dt
    a.y += a.vy * dt
    if (a.y <= rest) {
      a.y = rest
      a.vy = 0
      a.airborne = false
      a.hopAt = w.now + (a.pace > t.trot ? .03 : .2 + (a.index % 4) * .04)
      a.squash = -.12
    }
  } else if (a.y - rest > .45) {
    // The ground was dug out from under it.
    a.airborne = true
    a.vy = 0
    a.fear = Math.max(a.fear, .5)
  } else {
    // Ground that rises carries the animal up with it.
    if (rest - a.y > .6) a.fear = Math.max(a.fear, .5)
    a.y = rest
  }

  // Lean with the slope. In the air the body follows its arc, and on water it lies level.
  let pitch = 0, roll = 0
  if (a.airborne && leaps) pitch = clamp(a.vy * .09, -.4, .45)
  else if (!floating) {
    pitch = clamp(Math.atan2(front - back, 2 * a.halfLength) * .9, -.6, .6)
    roll = clamp(Math.atan2(left - right, 2 * a.halfWidth) * .7, -.45, .45)
  }
  const k = ease(a.airborne ? 14 : 9, dt)
  a.pitch += (pitch - a.pitch) * k
  a.roll += (roll - a.roll) * k
  if (floating) a.gait += dt * (a.speed > .2 ? 7 : 2.5)
}

/** Move one animal for one frame. One that is out of sight in its refuge stays where it went in. */
export function move(a: Agent, w: World, dt: number) {
  if (a.hidden) return
  if (a.flying) fly(a, w, dt)
  else if (a.perched) roost(a, w, dt)
  else walk(a, w, dt)
}

/**
 * Turn an animal's state into pose values for the shader. The posture of its action eases in, and the gait, the
 * gaze, breathing, and the small gestures of its species are layered on top.
 */
export function animate(a: Agent, w: World, dt: number, pose: Float32Array, postures: Postures) {
  const t = a.traits
  const name = postureOf(a)
  const posture = postures[name]
  const held = a.held
  const k = ease(a.action === 'flee' || a.flying ? 12 : 6, dt)
  const floating = a.afloat
  held[0] += (posture.neck - held[0]) * k
  held[1] += (posture.head - held[1]) * k
  held[2] += (posture.ear - held[2]) * k
  held[3] += (posture.body - held[3]) * k
  held[4] += (posture.tail - held[4]) * k
  held[5] += ((floating ? 0 : posture.front) - held[5]) * k
  held[6] += ((floating ? 0 : posture.hind) - held[6]) * k
  held[7] += (posture.fold - held[7]) * k
  held[8] += ((floating ? 0 : posture.drop) - held[8]) * k
  a.drop = held[8] * a.scale

  // Gaze. The hovered animal looks up at the camera, and an action can name a point to watch.
  let yaw = 0, nod = 0
  const watching = a.hovered || w.now < a.lookUntil
  if (watching && !a.flying && name !== 'sleep') {
    const x = a.hovered ? w.eye.x : a.lookX, y = a.hovered ? w.eye.y : a.lookY, z = a.hovered ? w.eye.z : a.lookZ
    const flat = Math.sqrt((x - a.x) * (x - a.x) + (z - a.z) * (z - a.z))
    const low = name === 'graze' ? .2 : 1
    yaw = clamp(wrap(bearing(a, x, z) - a.heading), -1.25, 1.25) * low
    nod = clamp(Math.atan2(y - a.y - a.back, flat + .5), -.3, .7) * low
  }
  // A bird's head snaps between positions. The others turn theirs smoothly.
  const turn = ease(t.flies ? 22 : 7, dt)
  a.gazeYaw += (yaw - a.gazeYaw) * turn
  a.gazePitch += (nod - a.gazePitch) * turn

  // Gait. In a hop the legs follow the arc: stretched at the push and gathered for the landing.
  const hopping = a.airborne && (t.hops || a.type === 'deer' || a.type === 'goat' || a.type === 'fox')
  let stride = a.speed > .05 ? .3 + .42 * Math.min(1, a.speed / t.trot) : 0
  if (hopping) {
    stride = .8
    a.gait = Math.asin(clamp(a.vy / 3.4, -1, 1))
  } else if (floating) stride = .45
  a.stride += (stride - a.stride) * ease(hopping ? 30 : 10, dt)
  a.bound += ((t.hops || hopping ? 1 : 0) - a.bound) * ease(12, dt)

  // Small gestures: an ear or tail flick now and then, more often in a gust.
  a.twitch *= 1 - ease(9, dt)
  if (w.now >= a.twitchAt) {
    a.twitch = 1
    a.twitchAt = w.now + (1.2 + w.random() * 5) * (1 - .5 * w.wind.gust)
  }
  // The terrier's tail says how it feels about the visitor. Other tails flick now and then, and any animal that
  // enjoys a hand on its back shows it.
  const enjoying = a.action === 'petted' && a.role === PET.enjoyed
  let wag = 0, wagRate = 8
  if (a.type === 'scotty') {
    const pleased = a.action === 'greet' || a.action === 'sit' || a.action === 'heel' || a.action === 'play' ||
      a.action === 'petted' || a.action === 'fetch' || a.action === 'lead'
    wag = pleased ? .75 : a.action === 'approach' || a.action === 'sniff' || a.action === 'inspect' ? .4
      : a.action === 'sleep' ? 0 : .12
    wagRate = pleased ? 17 : 9
  } else if (enjoying && a.type !== 'tortoise') {
    wag = .35
    wagRate = 11
  } else if (a.type === 'deer' || a.type === 'tasmanianDevil' || a.type === 'goat' || a.type === 'fox' ||
    a.type === 'squirrel') wag = a.twitch * .7
  a.wag += (wag - a.wag) * ease(6, dt)

  // Breathing, panting after a run, the squash of a landing, and the give of a body under a stroking hand.
  const asleep = name === 'sleep', winded = a.action === 'stare' || (a.action === 'chase' && a.phase === 1)
  const breath = Math.sin(w.now * (asleep ? 1.7 : winded ? 9 : 2.8) + a.index * 1.7) * (asleep ? .022 : winded ? .016 : .008)
  const stroked = a.action === 'petted' ? -.035 * (.5 + .5 * Math.sin((w.now - a.since) * 7)) : 0
  a.squash += (((hopping ? .07 : 0) + breath + stroked) - a.squash) * ease(12, dt)

  // The movements of the action itself: pecking, tearing at grass, lapping water, singing.
  let neck = held[0], head = held[1] + a.gazePitch, body = held[3], tail = held[4], ear = held[2]
  const beat = w.now + a.index * 1.3
  if (name === 'graze') {
    if (t.flies) body *= .55 + .45 * (.5 + .5 * Math.sin(beat * 9))
    else if (a.action === 'drink') head += Math.sin(beat * 7) * .05
    else neck += Math.sin(beat * 3.1) * .04 + Math.sin(beat * 7.7) * .015
  } else if (a.action === 'sing') {
    neck += Math.sin(beat * 11) * .09
    tail += Math.sin(beat * 5.5) * .2
  }
  if (a.stride > .02 && !hopping) neck += Math.sin(a.gait * 2) * .05 * a.stride
  if (a.type === 'deer') tail += a.twitch * .6
  else if (a.type === 'squirrel') tail += a.twitch * .5
  // Ears flick, and long ears lie back in a gust.
  ear -= a.twitch * (a.type === 'scotty' ? .15 : .45)
  if (a.type === 'rabbit' || a.type === 'deer') ear += w.wind.gust * .3
  if (a.action === 'petted') head += Math.sin((w.now - a.since) * 7) * .04

  // Shaking dry, or shaking off a fright: the body rolls and the head whips from side to side. A penguin
  // rocks from foot to foot as it walks.
  const shaking = w.now < a.shakeUntil
  a.lean = shaking ? Math.sin(w.now * 38) * .2
    : a.type === 'penguin' && !floating && name !== 'fly' ? Math.sin(a.gait) * .32 * a.stride : 0
  if (shaking) ear += .4

  // Wings beat when climbing and in bursts, and are held in a shallow V on a glide.
  let flap = 0
  if (a.flying) {
    const beating = w.now < a.flapUntil || a.vy > .6
    a.wingBeat += ((beating ? 1 : 0) - a.wingBeat) * ease(8, dt)
    a.flap += dt * t.wing * (a.action === 'flee' ? 1.45 : 1)
    flap = a.wingBeat * .85 * Math.sin(a.flap) + (1 - a.wingBeat) * .2
  } else {
    a.wingBeat = 0
    if (a.type === 'penguin') {
      // Flippers hang at the sides. They lift a little with each step, paddle in the water, and flap when the
      // penguin is pleased or alarmed.
      a.flap += dt * 13
      const lively = enjoying || a.action === 'greet' || a.action === 'stare' ? .5 : floating ? .35 : 0
      flap = -1.25 + .25 * a.stride + lively * (.6 + .4 * Math.sin(a.flap))
    }
  }

  pose[POSE.phase] = a.gait
  pose[POSE.stride] = a.stride
  pose[POSE.bound] = a.bound
  pose[POSE.lift] = .35
  pose[POSE.neck] = neck
  pose[POSE.head] = head
  pose[POSE.yaw] = a.gazeYaw + (shaking ? Math.sin(w.now * 38 + 1) * .3 : 0)
  pose[POSE.ear] = ear
  pose[POSE.body] = body
  pose[POSE.wag] = a.wag * Math.sin(w.now * wagRate + a.index)
  pose[POSE.tail] = tail
  pose[POSE.squash] = a.squash
  pose[POSE.front] = held[5]
  pose[POSE.hind] = held[6]
  pose[POSE.flap] = flap
  pose[POSE.fold] = held[7]
  pose[POSE.sun] = a.sun
}

/** The pose of an animal held in the air by the visitor: legs paddling, ears back, looking about. */
export function dangle(a: Agent, w: World, dt: number, pose: Float32Array) {
  a.gait += dt * 9
  a.stride += (.5 - a.stride) * ease(8, dt)
  pose[POSE.phase] = a.gait
  pose[POSE.stride] = a.stride
  pose[POSE.bound] = 0
  pose[POSE.lift] = .2
  pose[POSE.neck] = 0
  pose[POSE.head] = .15
  pose[POSE.yaw] = Math.sin(w.now * 2.3 + a.index) * .6
  pose[POSE.ear] = .5
  pose[POSE.body] = 0
  pose[POSE.wag] = 0
  pose[POSE.tail] = -.3
  pose[POSE.squash] = .04
  pose[POSE.front] = 0
  pose[POSE.hind] = 0
  pose[POSE.flap] = a.traits.flies ? .7 * Math.sin(w.now * 24) : a.type === 'penguin' ? -.6 + .5 * Math.sin(w.now * 16) : 0
  pose[POSE.fold] = 0
  for (let i = 0; i < a.held.length; i++) a.held[i] = 0
}
