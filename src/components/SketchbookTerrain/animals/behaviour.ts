// The animals' minds. Each animal carries a few drives that drift with time, senses what is near it a few times
// a second, and commits to the action that scores highest for its species. locomotion.ts then carries the body
// toward whatever goal the action set.
//
// Everything here is plain arithmetic on plain objects, with no rendering types, so it runs under Node as well.
// Distances are world units, times are seconds on the simulation clock, and headings use the convention of
// Object3D.rotation.y for a model that faces +x: heading h points along (cos h, -sin h) on the ground.
import type { Mood } from '../atmosphere.ts'
import type { CallMood } from '../worldSignals.ts'
import type { Creature } from './animalDefinitions.ts'
import { RIGS, type PostureName } from './animalRig.ts'
import { STICK, restStick, type Stick } from './stick.ts'

export type Action =
  | 'graze' | 'sniff' | 'peck' | 'drink' | 'rest' | 'sleep' | 'wander' | 'herd' | 'stare' | 'flee' | 'shake'
  | 'swim' | 'soak' | 'approach' | 'greet' | 'sit' | 'heel' | 'play' | 'prowl' | 'chase' | 'perch' | 'sing'
  | 'soar' | 'glide' | 'carried'
  // Running for a burrow, a tree, or a den and staying out of sight there. Drawing into a shell.
  | 'bolt' | 'tuck'
  // With the visitor: being petted, tagging along, fetching the stick, leading the way, keeping a distance.
  | 'petted' | 'follow' | 'fetch' | 'lead' | 'avoid'
  // A young animal at play, a look at something new, a fox's leap at a mouse, and a heron fishing.
  | 'frolic' | 'inspect' | 'pounce' | 'wade'

/** Where a species goes when it is frightened. Without a refuge it runs. */
export type Refuge = 'none' | 'burrow' | 'tree' | 'den' | 'shell'

/** What a species can do and how it moves. Speeds are world units per second. */
export interface Traits {
  walk: number
  trot: number
  run: number
  accel: number
  /** Turn rate in radians per second. */
  turn: number
  /** Steepest rise over run it will walk. */
  maxSlope: number
  /** Deepest water it walks into. */
  wade: number
  swims: boolean
  hops: boolean
  flies: boolean
  /** Body radius per unit of scale. */
  radius: number
  /** Distance at which the visitor on foot starts to worry it, and at which it bolts. Zero for an animal with no fear. */
  alert: number
  panic: number
  /** Ground covered by one gait cycle, per unit of scale. */
  stride: number
  /** Seconds for hunger and thirst to grow from nothing to pressing. */
  hunger: number
  thirst: number
  nocturnal: boolean
  /** Speed afloat for a species that swims. */
  swim: number
  /** Wingbeats per second in level flight, in radians. */
  wing: number
  /**
   * How much it trusts the visitor at first, 0 to 1, and how much that grows per second of calm company. Half a
   * minute of standing quietly near a deer is enough for it to let itself be touched.
   */
  trust: number
  warms: number
  /** The trust at which it lets the visitor pet it. */
  pettable: number
  refuge: Refuge
  /** Lies down beside a burning campfire. The other species keep away from one. */
  hearth: boolean
}

// The traits every species starts from. Each entry below names only what differs.
const COMMON = {
  swims: false, hops: false, flies: false, nocturnal: false, swim: 0, wing: 0, refuge: 'none' as Refuge, hearth: false,
}

export const TRAITS: Record<Creature, Traits> = {
  deer: { ...COMMON, walk: 1.5, trot: 3.6, run: 14, accel: 12, turn: 2.6, maxSlope: .95, wade: .5, radius: .3,
    alert: 19, panic: 6.5, stride: .95, hunger: 50, thirst: 150, trust: .2, warms: .005, pettable: .42 },
  capybara: { ...COMMON, walk: .95, trot: 1.9, run: 4.8, accel: 5, turn: 2.2, maxSlope: .75, wade: 99, swims: true,
    swim: 1.9, radius: .34, alert: 7, panic: 2.5, stride: .55, hunger: 70, thirst: 130, trust: .6, warms: .01,
    pettable: .25, hearth: true },
  tasmanianDevil: { ...COMMON, walk: 1.3, trot: 2.8, run: 6.2, accel: 9, turn: 3.4, maxSlope: 1, wade: .22,
    radius: .28, alert: 7.5, panic: 2.5, stride: .5, hunger: 100, thirst: 170, nocturnal: true, trust: .25,
    warms: .003, pettable: .6 },
  scotty: { ...COMMON, walk: 1.5, trot: 3.6, run: 13.5, accel: 16, turn: 4, maxSlope: 1, wade: .3, radius: .27,
    alert: 0, panic: 0, stride: .5, hunger: 80, thirst: 140, trust: .8, warms: .02, pettable: 0, hearth: true },
  rabbit: { ...COMMON, walk: 1.5, trot: 3, run: 11, accel: 30, turn: 6, maxSlope: 1, wade: .08, hops: true,
    radius: .2, alert: 11, panic: 4.5, stride: .6, hunger: 40, thirst: 220, trust: .15, warms: .0045, pettable: .42,
    refuge: 'burrow' },
  bird: { ...COMMON, walk: .9, trot: 1.6, run: 7.5, accel: 6, turn: 2.2, maxSlope: 1.2, wade: .05, hops: true,
    flies: true, wing: 18, radius: .1, alert: 10, panic: 5, stride: .3, hunger: 85, thirst: 9999, trust: .1,
    warms: .002, pettable: .75 },
  // A fox sees the visitor from far off and goes to ground in its den.
  fox: { ...COMMON, walk: 1.4, trot: 3.4, run: 12.5, accel: 14, turn: 3.6, maxSlope: 1, wade: .25, radius: .26,
    alert: 24, panic: 11, stride: .6, hunger: 90, thirst: 160, nocturnal: true, trust: .05, warms: .002,
    pettable: .85, refuge: 'den' },
  squirrel: { ...COMMON, walk: 1.4, trot: 3.2, run: 10, accel: 30, turn: 6.5, maxSlope: 1.1, wade: .06, hops: true,
    radius: .15, alert: 9, panic: 4, stride: .5, hunger: 35, thirst: 240, trust: .3, warms: .005, pettable: .6,
    refuge: 'tree' },
  // A goat walks slopes that turn every other animal back.
  goat: { ...COMMON, walk: 1.3, trot: 3.2, run: 10, accel: 11, turn: 2.8, maxSlope: 1.7, wade: .4, radius: .3,
    alert: 15, panic: 5.5, stride: .8, hunger: 55, thirst: 170, trust: .3, warms: .005, pettable: .45 },
  // A penguin is slow on land. It runs by sliding on its belly, and it is quick in the water.
  penguin: { ...COMMON, walk: .7, trot: 1.3, run: 5.2, accel: 6, turn: 2.6, maxSlope: .7, wade: 99, swims: true,
    swim: 4.6, radius: .2, alert: 6, panic: 2.2, stride: .22, hunger: 80, thirst: 9999, trust: .5, warms: .01,
    pettable: .3 },
  tortoise: { ...COMMON, walk: .32, trot: .5, run: .8, accel: 1.5, turn: 1.2, maxSlope: .6, wade: .12, radius: .3,
    alert: 7, panic: 3, stride: .3, hunger: 120, thirst: 300, trust: .4, warms: .007, pettable: .2, refuge: 'shell' },
  heron: { ...COMMON, walk: .7, trot: 1.2, run: 8.5, accel: 5, turn: 1.8, maxSlope: 1, wade: .5, flies: true,
    wing: 7, radius: .14, alert: 17, panic: 9, stride: .5, hunger: 60, thirst: 9999, trust: .05, warms: .0015,
    pettable: .9 },
}

/** A tree as the animals see it: something to walk around and, for a bird, somewhere to sit. */
export interface Tree {
  x: number
  z: number
  trunk: number
  /** Radius of the lowest boughs and their height above the ground. Taller animals walk around the boughs. */
  crown: number
  skirt: number
  /** Where a bird sits: a point over the crown, and its height above the ground at the trunk. */
  perchX: number
  perchZ: number
  top: number
  /** How far the wind moves the perch at full strength. */
  sway: number
}

/** Everything an animal can sense. Animals.tsx refreshes it every frame. */
export interface World {
  now: number
  mode: 'sculpt' | 'explore' | 'ridge'
  mood: Mood
  waterLevel: number
  /** Animals stay within this distance of the origin on both axes. */
  limit: number
  /** Height of the sculpted ground. It can lie below the water. */
  ground: (x: number, z: number) => number
  /** Whether a point is inside something solid that stands on the ground, such as a hut or a building. */
  blocked: (x: number, z: number) => boolean
  /** How good the grazing is at a point, 0 to 1. */
  meadow: (x: number, z: number) => number
  /**
   * The visitor on foot. `present` is false outside explore mode. y is eye height. `seated` and `boating` are
   * true while they sit on a bench or by the fire, and while they paddle the canoe.
   */
  visitor: {
    present: boolean; x: number; y: number; z: number; forwardX: number; forwardZ: number; speed: number
    seated: boolean; boating: boolean
  }
  /** The camera in any mode. */
  eye: { x: number; y: number; z: number }
  brush: { x: number; z: number; radius: number; active: boolean }
  /** Changes whenever the visitor whistles. */
  whistleAt: number
  wind: { x: number; z: number; strength: number; gust: number }
  /** The campfire while it burns, and null while it is out or in a world without one. */
  fire: { x: number; z: number } | null
  /** When the fire was last lit. Zero for a fire that has burned since the world began. */
  litAt: number
  /** True on snow and at dusk, when the animals that like a fire lie down by it. */
  cold: boolean
  /** Landmarks that a terrier can lead the visitor to. */
  places: { x: number; z: number; name: string }[]
  stick: Stick
  /** The last stroke of the brush: where it was, how wide, when it ended, and whether it left water or a rise. */
  dig: { x: number; z: number; radius: number; at: number; wet: boolean; raised: boolean }
  /** Where the last thing the visitor threw came down, and when. */
  splash: { x: number; z: number; at: number }
  agents: Agent[]
  trees: Tree[]
  random: () => number
  /** Receives every sound an animal makes. `call` below limits how often one animal is heard. */
  call: (agent: Agent, mood: CallMood) => void
}

export interface Agent {
  index: number
  type: Creature
  traits: Traits
  /** A fawn, a kit, a pup, a kid, or a chick. It follows `parent`. */
  young: boolean
  scale: number
  radius: number
  /** Height of the model's origin above the ground it stands on. */
  clearance: number
  halfLength: number
  halfWidth: number
  /** Height of the back above the feet, and of the waterline above the origin when floating. */
  back: number
  floatLine: number

  // Body. y is the height of the model's origin.
  x: number
  y: number
  z: number
  heading: number
  speed: number
  vy: number
  pitch: number
  roll: number
  airborne: boolean
  /** Floating, with the ground out of reach. */
  swimming: boolean
  /** Standing or floating in water. */
  wet: boolean
  /** Carried by the water, with the feet off the bed. */
  afloat: boolean
  flying: boolean
  perched: boolean
  carried: boolean
  hovered: boolean
  /** Out of sight in a burrow, a tree, or a den. A hidden animal is neither drawn nor sensed. */
  hidden: boolean
  /** How much of the body shows, from 0 inside a refuge to 1. Animals.tsx eases it. */
  shown: number
  homeX: number
  homeZ: number
  /** Where its burrow or den is, or the tree it last climbed. `refuge` is false while it has none. */
  refuge: boolean
  denX: number
  denZ: number

  // Drives, 0 to 1.
  hunger: number
  thirst: number
  fatigue: number
  fear: number
  boredom: number
  /** A terrier's interest in the visitor. */
  interest: number

  // The current action and its progress.
  action: Action
  phase: number
  since: number
  until: number
  phaseUntil: number
  nextThink: number
  thoughtAt: number
  /** Chaser or runner in a game, and which side of the visitor a terrier heels on. */
  role: number
  /** Another animal this action is about, or -1. */
  target: number
  leader: number
  mate: number
  /** The parent that a young animal follows, and the young that a parent keeps in sight. -1 for neither. */
  parent: number
  child: number

  // Where the body is headed.
  hasGoal: boolean
  goalX: number
  goalZ: number
  pace: number
  arrive: number
  facing: boolean
  faceX: number
  faceZ: number
  progress: number
  progressAt: number
  /** Seconds spent pushing against ground it cannot cross. It drains while the animal moves freely. */
  blocked: number
  detour: number
  probeAt: number
  hopAt: number
  zig: number

  // Where the head is turned.
  lookX: number
  lookY: number
  lookZ: number
  lookUntil: number

  // Memory.
  threatX: number
  threatZ: number
  /** True when the visitor was the cause of the last fright. */
  threatIsVisitor: boolean
  alarmAt: number
  alarmHops: number
  calmUntil: number
  /** How much it trusts the visitor, 0 to 1. Calm company and petting raise it. A fright lowers it. */
  trust: number
  /** Until when it keeps its distance, after the visitor frightened it. */
  waryUntil: number
  pettedAt: number
  /** The latest brush stroke, thrown thing, and lighting of the fire that it has taken notice of. */
  dugAt: number
  splashAt: number
  litAt: number
  /** Something new that it means to go and look at, noticed at `curiousAt`. Zero for nothing. */
  curiousX: number
  curiousZ: number
  curiousAt: number
  /** When a terrier last led the visitor somewhere, and until when a fox stays out of its den. */
  ledAt: number
  outUntil: number
  /** How often a terrier has found its way to the stick shut, and when it will next fetch one unasked. */
  tries: number
  fetchAt: number
  seenWhistle: number
  called: boolean
  shoreX: number
  shoreZ: number
  waterX: number
  waterZ: number
  /** When water was last found, or when a search last failed as a negative time. */
  waterAt: number
  chaseAt: number
  playAt: number
  sangAt: number
  lastCall: number
  idleCallAt: number

  // Neighbours found at the last thought: the two nearest animals and the three nearest trees.
  near0: number
  near1: number
  tree0: number
  tree1: number
  tree2: number

  // Flight.
  orbitX: number
  orbitZ: number
  orbit: number
  altitude: number
  spin: number
  bank: number
  flapUntil: number
  perch: number

  // Gait and gestures, advanced by locomotion.ts.
  gait: number
  stride: number
  bound: number
  flap: number
  wingBeat: number
  /** How far the current posture lowers the body, in world units. */
  drop: number
  /** Extra roll while shaking. */
  lean: number
  shakeUntil: number
  twitchAt: number
  twitch: number
  wag: number
  squash: number
  gazeYaw: number
  gazePitch: number
  /** The posture the body is easing into: neck, head, ear, body, tail, front, hind, fold, drop. */
  held: Float32Array
  /** How much direct sun reaches the animal, 0 to 1. */
  sun: number
}

const TAU = Math.PI * 2
export const clamp = (value: number, low: number, high: number) => value < low ? low : value > high ? high : value
const clamp01 = (value: number) => value < 0 ? 0 : value > 1 ? 1 : value
/** Wrap an angle to the half-open range from -pi to pi. */
export const wrap = (angle: number) => angle - TAU * Math.floor((angle + Math.PI) / TAU)
const distance = (a: Agent, x: number, z: number) => Math.sqrt((a.x - x) * (a.x - x) + (a.z - z) * (a.z - z))
/** Heading from an animal toward a point. */
export const bearing = (a: Agent, x: number, z: number) => Math.atan2(a.z - z, x - a.x)

export function createAgent(index: number, type: Creature, scale: number, x: number, y: number, z: number,
  heading: number, clearance: number, random: () => number, young = false): Agent {
  const traits = TRAITS[type]
  const rig = RIGS[type]
  return {
    index, type, traits, young, scale, radius: traits.radius * scale, clearance,
    halfLength: Math.max(young ? .26 : .4, rig.halfLength * scale), halfWidth: Math.max(young ? .2 : .28, rig.halfWidth * scale),
    back: rig.back * scale, floatLine: rig.floatLine * scale,
    x, y, z, heading, speed: 0, vy: 0, pitch: 0, roll: 0,
    airborne: true, swimming: false, wet: false, afloat: false, flying: false, perched: false, carried: false, hovered: false,
    hidden: false, shown: 1, homeX: x, homeZ: z, refuge: false, denX: x, denZ: z,
    hunger: random() * .7, thirst: random() * .5, fatigue: random() * .5, fear: 0, boredom: random() * .6, interest: 1,
    action: 'wander', phase: 0, since: 0, until: 0, phaseUntil: 0, nextThink: random() * .4, thoughtAt: 0,
    role: 0, target: -1, leader: -1, mate: -1, parent: -1, child: -1,
    hasGoal: false, goalX: x, goalZ: z, pace: 0, arrive: .6, facing: false, faceX: x, faceZ: z,
    progress: Infinity, progressAt: 0, blocked: 0, detour: 0, probeAt: 0, hopAt: 0, zig: 0,
    lookX: x, lookY: y, lookZ: z, lookUntil: 0,
    threatX: x, threatZ: z, threatIsVisitor: false, alarmAt: -100, alarmHops: 0, calmUntil: 0,
    // The young are a little bolder than their parents.
    trust: Math.min(1, traits.trust + (young ? .1 : 0) + random() * .1), waryUntil: 0, pettedAt: -100,
    dugAt: 0, splashAt: 0, litAt: 0, curiousX: x, curiousZ: z, curiousAt: 0, ledAt: -100, outUntil: 0, tries: 0,
    fetchAt: 4 + random() * 20,
    seenWhistle: 0, called: false,
    shoreX: x, shoreZ: z, waterX: x, waterZ: z, waterAt: 0, chaseAt: 8 + random() * 20, playAt: 6 + random() * 25,
    sangAt: -100, lastCall: -100, idleCallAt: 4 + random() * 20,
    near0: -1, near1: -1, tree0: -1, tree1: -1, tree2: -1,
    orbitX: x, orbitZ: z, orbit: 8, altitude: y + 10, spin: random() < .5 ? 1 : -1, bank: 0, flapUntil: 0, perch: -1,
    gait: random() * TAU, stride: 0, bound: traits.hops ? 1 : 0, flap: random() * TAU, wingBeat: 0, drop: 0, lean: 0,
    shakeUntil: 0, twitchAt: 1 + random() * 4, twitch: 0, wag: 0, squash: 0, gazeYaw: 0, gazePitch: 0,
    held: new Float32Array(9), sun: 1,
  }
}

/** Which group an animal was placed with, and the index of the parent that a young animal follows, or -1. */
export interface Kinship {
  group: number
  parent: number
}

/** The species that keep together around the first adult of their group. */
const HERDS: readonly Creature[] = ['deer', 'capybara', 'goat', 'penguin']

/**
 * Give the animals their relationships once all of them exist. `kin` has one entry per animal, in the same
 * order. The first adult of a herd leads it, each rabbit and squirrel pairs with the nearest of its group, and a
 * young animal follows its parent. Without `kin`, every animal of a species is one group and none is young.
 */
export function introduce(agents: Agent[], kin?: Kinship[]) {
  const group = (a: Agent) => kin ? kin[a.index].group : -1
  for (const a of agents) {
    const parent = kin ? kin[a.index].parent : -1
    if (parent >= 0) {
      a.parent = a.leader = parent
      if (agents[parent].child < 0) agents[parent].child = a.index
      // The young shelter where their parent does.
      a.refuge = agents[parent].refuge
      a.denX = agents[parent].denX
      a.denZ = agents[parent].denZ
      continue
    }
    if (HERDS.includes(a.type)) {
      const first = agents.find(other => other.type === a.type && group(other) === group(a) && !other.young)!
      a.leader = first === a ? -1 : first.index
    }
    if (a.type === 'rabbit' || a.type === 'squirrel') {
      let nearest = Infinity
      for (const other of agents) {
        if (other === a || other.type !== a.type || other.young || group(other) !== group(a)) continue
        const d = distance(a, other.x, other.z)
        if (d < nearest) {
          nearest = d
          a.mate = other.index
        }
      }
    }
  }
}

// ---- Reading the land -------------------------------------------------------------------------------------------

/** Whether an animal can stand at a point: inside the valley and not in water deeper than it wades. */
export function standable(a: Agent, w: World, x: number, z: number) {
  if (x > w.limit || x < -w.limit || z > w.limit || z < -w.limit || w.blocked(x, z)) return false
  return a.traits.swims || w.waterLevel - w.ground(x, z) <= a.traits.wade
}

/**
 * Whether an animal can move from one ground height to a nearby point: no deep water unless it swims or is
 * already afloat, and no step steeper than its legs manage. Water is level, so a swimmer ignores the bed.
 */
export function passable(a: Agent, w: World, fromHeight: number, x: number, z: number, run: number) {
  // An animal set down beyond the edge may only walk back in.
  if ((x > w.limit || x < -w.limit) && Math.abs(x) > Math.abs(a.x)) return false
  if ((z > w.limit || z < -w.limit) && Math.abs(z) > Math.abs(a.z)) return false
  // Nothing walks into a wall. An animal that was set down inside one may walk out.
  if (w.blocked(x, z) && !w.blocked(a.x, a.z)) return false
  const height = w.ground(x, z)
  const deep = w.waterLevel - height
  // A terrier after the stick paddles out for it and back again.
  const afloat = a.traits.swims || a.swimming || (a.type === 'scotty' && a.action === 'fetch')
  if (deep > a.traits.wade && !afloat) return false
  if (deep > 0 && afloat && fromHeight < w.waterLevel) return true
  // A swimmer climbs out from the surface of the water, however deep the bed under it is.
  const from = afloat && fromHeight < w.waterLevel ? w.waterLevel : fromHeight
  return Math.abs(height - from) <= a.traits.maxSlope * run + .12
}

const spot = { x: 0, z: 0 }
const MEADOW = 1, FLAT = 2, FAR = 3

/**
 * Pick the best of a few random points in a ring around a centre and leave it in `spot`. `want` says what the
 * animal is looking for: good grazing, flat ground to lie on, or simply somewhere else. Points in water, on
 * cliffs, beside the campfire, or across water from the animal are skipped, and points under a tree score lower.
 */
function pickSpot(a: Agent, w: World, centreX: number, centreZ: number, near: number, far: number, tries: number, want: number) {
  let best = -Infinity
  const wade = a.traits.swims ? 0 : a.traits.wade * .5
  for (let i = 0; i < tries; i++) {
    const angle = w.random() * TAU, reach = near + (far - near) * w.random()
    const x = clamp(centreX + Math.cos(angle) * reach, -w.limit, w.limit)
    const z = clamp(centreZ + Math.sin(angle) * reach, -w.limit, w.limit)
    const height = w.ground(x, z)
    if (w.waterLevel - height > wade) continue
    const slope = Math.abs(w.ground(x + 1, z) - height) + Math.abs(w.ground(x, z + 1) - height)
    if (slope > a.traits.maxSlope * 1.2) continue
    if (!standable(a, w, a.x + (x - a.x) / 3, a.z + (z - a.z) / 3)) continue
    if (!standable(a, w, a.x + (x - a.x) * 2 / 3, a.z + (z - a.z) * 2 / 3)) continue
    let score = w.random() * .3 - slope * (want === FLAT ? 2.4 : .7)
    score -= Math.sqrt((x - a.homeX) * (x - a.homeX) + (z - a.homeZ) * (z - a.homeZ)) * .035
    if (want === MEADOW) score += w.meadow(x, z) * 1.6
    if (want === FAR) score += reach * .05
    // A goat likes to stand above its surroundings.
    if (a.type === 'goat') score += clamp(height - a.y, -4, 6) * .12
    // An animal that fears the visitor keeps well back from a burning fire.
    if (w.fire && a.traits.alert > 0 && !a.traits.hearth &&
      (x - w.fire.x) * (x - w.fire.x) + (z - w.fire.z) * (z - w.fire.z) < 81) score -= 1.3
    for (let k = 0; k < 3; k++) {
      const tree = w.trees[k === 0 ? a.tree0 : k === 1 ? a.tree1 : a.tree2]
      if (!tree) continue
      const gap = Math.sqrt((x - tree.x) * (x - tree.x) + (z - tree.z) * (z - tree.z))
      if (gap < tree.crown + a.radius) score -= 1.5
    }
    if (w.fire && Math.abs(x - w.fire.x) < 2 && Math.abs(z - w.fire.z) < 2) continue
    if (score > best) {
      best = score
      spot.x = x
      spot.z = z
    }
  }
  return best > -Infinity
}

/**
 * Look outward along twelve rays for the nearest water's edge. On success the last dry point is in shoreX and
 * shoreZ, and a point just into the water is in waterX and waterZ.
 */
function findWater(a: Agent, w: World, reach = 32) {
  let best = Infinity
  const start = w.random() * TAU
  for (let ray = 0; ray < 12; ray++) {
    const angle = start + ray * TAU / 12
    const dx = Math.cos(angle), dz = Math.sin(angle)
    for (let r = 1.5; r <= reach && r < best; r += 1.5) {
      const x = a.x + dx * r, z = a.z + dz * r
      if (Math.abs(x) > w.limit || Math.abs(z) > w.limit) break
      if (w.waterLevel - w.ground(x, z) < .12) continue
      // Bisect back to the waterline.
      let dry = r - 1.5, wetted = r
      for (let k = 0; k < 4; k++) {
        const mid = (dry + wetted) / 2
        if (w.waterLevel - w.ground(a.x + dx * mid, a.z + dz * mid) > .03) wetted = mid
        else dry = mid
      }
      best = r
      a.shoreX = a.x + dx * dry
      a.shoreZ = a.z + dz * dry
      a.waterX = a.x + dx * (wetted + 1.3)
      a.waterZ = a.z + dz * (wetted + 1.3)
      break
    }
  }
  a.waterAt = best < Infinity ? w.now : -w.now - 1
  return best < Infinity
}

/**
 * Whether the animal knows a water's edge that is still wet. Sculpting can drain or flood a place. `reach` is how
 * far it looks for one, which is farther for a bird on the wing.
 */
function knowsWater(a: Agent, w: World, reach = 32) {
  if (a.waterAt > 0 && w.now - a.waterAt < 60 && distance(a, a.shoreX, a.shoreZ) < reach + 8 &&
    w.waterLevel - w.ground(a.waterX, a.waterZ) > .05 && w.waterLevel - w.ground(a.shoreX, a.shoreZ) < a.traits.wade + .05) return true
  // A failed search is not repeated for a while.
  if (a.waterAt < 0 && w.now + a.waterAt < 25) return false
  return findWater(a, w, reach)
}

/** The nearest ground an animal can stand on, for one that finds itself afloat. It is left in `spot`. */
function findLand(a: Agent, w: World) {
  const start = w.random() * TAU
  for (let r = 1; r <= 40; r += 1.25) {
    for (let ray = 0; ray < 12; ray++) {
      const angle = start + ray * TAU / 12
      const x = a.x + Math.cos(angle) * r, z = a.z + Math.sin(angle) * r
      if (Math.abs(x) > w.limit || Math.abs(z) > w.limit) continue
      if (w.waterLevel - w.ground(x, z) < -.05) {
        // Aim a little past the waterline so the animal climbs out fully.
        spot.x = clamp(a.x + Math.cos(angle) * (r + 1.2), -w.limit, w.limit)
        spot.z = clamp(a.z + Math.sin(angle) * (r + 1.2), -w.limit, w.limit)
        return true
      }
    }
  }
  return false
}

// ---- Small steps that actions are built from --------------------------------------------------------------------

/** Make a sound, at most once every two and a half seconds per animal. */
export function call(a: Agent, w: World, mood: CallMood) {
  if (w.now - a.lastCall < 2.5) return
  a.lastCall = w.now
  w.call(a, mood)
}

function begin(a: Agent, w: World, action: Action, seconds: number) {
  a.action = action
  a.phase = 0
  a.since = w.now
  a.until = w.now + seconds
  a.phaseUntil = 0
  a.hasGoal = false
  a.facing = false
  a.pace = 0
  a.blocked = 0
  a.zig = 0
  a.target = -1
}

function go(a: Agent, w: World, x: number, z: number, pace: number, arrive = .6) {
  a.goalX = clamp(x, -w.limit, w.limit)
  a.goalZ = clamp(z, -w.limit, w.limit)
  a.hasGoal = true
  a.pace = pace
  a.arrive = arrive
  a.facing = false
  a.progress = Infinity
  a.progressAt = w.now
}

function halt(a: Agent) {
  a.hasGoal = false
  a.pace = 0
}

function face(a: Agent, x: number, z: number) {
  a.facing = true
  a.faceX = x
  a.faceZ = z
}

function look(a: Agent, w: World, x: number, y: number, z: number, seconds: number) {
  a.lookX = x
  a.lookY = y
  a.lookZ = z
  a.lookUntil = w.now + seconds
}

/** Turn the head toward a random point to one side, level with the animal's own eyes. */
function glance(a: Agent, w: World, seconds: number) {
  const angle = a.heading + (w.random() - .5) * 2.6
  look(a, w, a.x + Math.cos(angle) * 9, a.y + a.back, a.z - Math.sin(angle) * 9, seconds)
}

/** True once an animal has made no headway toward its goal for a couple of seconds. */
function stuck(a: Agent, w: World) {
  if (!a.hasGoal) return false
  const d = distance(a, a.goalX, a.goalZ)
  if (d < a.progress - .25) {
    a.progress = d
    a.progressAt = w.now
    return false
  }
  return w.now - a.progressAt > 2.2
}

const arrived = (a: Agent, w: World) => !a.hasGoal || stuck(a, w)

// ---- Flight -----------------------------------------------------------------------------------------------------

function takeOff(a: Agent, w: World) {
  if (!a.flying) {
    a.flying = true
    a.vy = 3.4
    a.speed = Math.max(a.speed, 3)
  }
  a.perched = false
  a.airborne = false
  a.afloat = a.wet = a.swimming = false
  a.perch = -1
  a.flapUntil = w.now + 1.8
}

function startSoar(a: Agent, w: World) {
  // A songbird circles for a while. A heron makes one wide turn and comes down again.
  const heavy = a.type === 'heron'
  begin(a, w, 'soar', heavy ? 8 + w.random() * 6 : 14 + w.random() * 16)
  takeOff(a, w)
  a.boredom = 0
  a.orbitX = clamp(a.homeX + (w.random() - .5) * 26, -w.limit + 12, w.limit - 12)
  a.orbitZ = clamp(a.homeZ + (w.random() - .5) * 26, -w.limit + 12, w.limit - 12)
  a.orbit = heavy ? 13 + w.random() * 6 : 7 + w.random() * 5
  a.altitude = Math.max(w.ground(a.orbitX, a.orbitZ), w.waterLevel) + 11 + w.random() * 6
  if (w.random() < .3) a.spin = -a.spin
}

/** Fly to a free tree top a short flight away. Returns false when no tree is free. */
function startGlideToTree(a: Agent, w: World) {
  let best = -1, bestScore = Infinity
  const aimX = a.x + (w.random() - .5) * 24, aimZ = a.z + (w.random() - .5) * 24
  for (let i = 0; i < w.trees.length; i++) {
    const tree = w.trees[i]
    if (tree.top < 2) continue
    let taken = false
    for (const other of w.agents) if (other !== a && other.perch === i) taken = true
    if (taken) continue
    const score = Math.abs(tree.x - aimX) + Math.abs(tree.z - aimZ) + w.random() * 6
    if (score < bestScore) {
      bestScore = score
      best = i
    }
  }
  if (best < 0) return false
  begin(a, w, 'glide', 18)
  takeOff(a, w)
  a.perch = best
  go(a, w, w.trees[best].perchX, w.trees[best].perchZ, a.traits.run, .2)
  return true
}

function startGlideToGround(a: Agent, w: World) {
  if (!pickSpot(a, w, a.x, a.z, 4, 15, 8, MEADOW)) return false
  begin(a, w, 'glide', 16)
  takeOff(a, w)
  go(a, w, spot.x, spot.z, a.traits.run, .2)
  return true
}

/** Fly to the shallows at the nearest water's edge. Returns false when no water is near. */
function startGlideToWater(a: Agent, w: World) {
  if (!knowsWater(a, w, 70)) return false
  begin(a, w, 'glide', 22)
  takeOff(a, w)
  // A point just into the water, or the bank when the water there is too deep to stand in.
  const shallow = w.waterLevel - w.ground(a.waterX, a.waterZ) < a.traits.wade - .08
  go(a, w, shallow ? a.waterX : a.shoreX, shallow ? a.waterZ : a.shoreZ, a.traits.run, .2)
  return true
}

/** A heron stands in the shallows and fishes, and flies to another stretch of bank when it has had enough. */
function chooseHeron(a: Agent, w: World) {
  if (a.flying) {
    if (startGlideToWater(a, w) || startGlideToGround(a, w)) return
    startSoar(a, w)
    return
  }
  const restless = a.boredom * .9 + w.random() * .2 - (a.action === 'glide' ? 1 : 0)
  if (restless > .75) {
    a.waterAt = 0
    if (w.random() < .7 && startGlideToWater(a, w)) return
    startSoar(a, w)
    return
  }
  begin(a, w, 'wade', 22 + w.random() * 24)
  // Walk the last few steps into the water when it landed on the bank.
  if (!a.wet && knowsWater(a, w) && w.waterLevel - w.ground(a.waterX, a.waterZ) < a.traits.wade - .08 &&
    distance(a, a.waterX, a.waterZ) < 9) go(a, w, a.waterX, a.waterZ, a.traits.walk, .4)
  else {
    a.phase = 1
    a.phaseUntil = w.now + 3 + w.random() * 4
  }
}

function chooseBird(a: Agent, w: World) {
  const morning = w.mood === 'morning', dusk = w.mood === 'dusk'
  if (a.flying) {
    // A flight ends on a tree top, or on open ground when the bird is hungry.
    if (a.hunger > .55 && w.random() < .7 && startGlideToGround(a, w)) return
    if (startGlideToTree(a, w) || startGlideToGround(a, w)) return
    startSoar(a, w)
    return
  }
  // A bird stays down while the wind gusts.
  const soar = a.boredom * .8 + .15 - a.fatigue * .6 - w.wind.gust * .4 + w.random() * .15
  const eat = a.hunger * 1.05 + w.random() * .15
  if (a.perched) {
    // Birds sing most in the morning and least at dusk, and not twice in a row.
    const sing = .5 + (morning ? .35 : dusk ? -.1 : .1) - (w.now - a.sangAt < 16 ? .5 : 0) + w.random() * .15
    const sit = a.fatigue + .15 + (dusk ? .3 : 0) - (a.action === 'perch' ? .25 : 0) + w.random() * .15
    if (sing >= sit && sing >= soar && sing >= eat) {
      begin(a, w, 'sing', 8 + w.random() * 9)
      a.sangAt = w.now
    } else if (sit >= soar && sit >= eat) begin(a, w, 'perch', 6 + w.random() * 9)
    else if (eat >= soar && startGlideToGround(a, w)) return
    else startSoar(a, w)
    return
  }
  // On the ground. A bird that has just come down feeds before it thinks of leaving.
  if (a.action === 'glide' || (eat > soar && eat > .3)) startForage(a, w)
  else if (w.random() < .6 && startGlideToTree(a, w)) return
  else startSoar(a, w)
}

// ---- Starting an action -----------------------------------------------------------------------------------------

function startForage(a: Agent, w: World) {
  const name: Action = a.traits.flies ? 'peck'
    : a.type === 'scotty' || a.type === 'tasmanianDevil' || a.type === 'fox' ? 'sniff' : 'graze'
  begin(a, w, name, a.traits.flies ? 7 + w.random() * 6 : 12 + w.random() * 14)
  // Herd animals feed around their leader, the rest around where they are.
  const leader = a.leader >= 0 ? w.agents[a.leader] : a
  // A bird has just landed where it means to feed, so it only hops a little way.
  const near = a.traits.flies ? .5 : a.leader >= 0 ? 2.5 : 1, far = a.traits.flies ? 2.5 : a.leader >= 0 ? 7 : 8
  if (pickSpot(a, w, leader.x, leader.z, near, far, 6, MEADOW)) go(a, w, spot.x, spot.z, a.traits.walk, .7)
  else a.phase = 1
}

function startDrink(a: Agent, w: World) {
  if (!knowsWater(a, w)) {
    a.thirst = .3
    return false
  }
  begin(a, w, 'drink', 40)
  // Stop short of the waterline by the reach of the neck.
  const d = distance(a, a.shoreX, a.shoreZ) || 1
  const back = Math.min(d, a.halfLength * .8)
  go(a, w, a.shoreX + (a.x - a.shoreX) / d * back, a.shoreZ + (a.z - a.shoreZ) / d * back, a.traits.walk, .45)
  return true
}

function startRest(a: Agent, w: World) {
  begin(a, w, 'rest', 12 + w.random() * 14)
  // A terrier lies down by a burning campfire within a short walk. A capybara does too when the air is cold.
  const drawn = a.traits.hearth && w.fire && (a.type === 'scotty' || w.cold) && distance(a, w.fire.x, w.fire.z) < 30
  // A young animal lies down beside its parent.
  const parent = a.parent >= 0 ? w.agents[a.parent] : null
  if (drawn && pickSpot(a, w, w.fire!.x, w.fire!.z, 2.6, 4.2, 5, FLAT)) go(a, w, spot.x, spot.z, a.traits.walk, .5)
  else if (parent && pickSpot(a, w, parent.x, parent.z, parent.radius + .6, parent.radius + 2, 5, FLAT)) {
    go(a, w, spot.x, spot.z, a.traits.walk, .5)
  } else if (pickSpot(a, w, a.x, a.z, .5, 5, 5, FLAT)) go(a, w, spot.x, spot.z, a.traits.walk, .5)
  else a.phase = 1
}

function startWander(a: Agent, w: World, action: Action = 'wander') {
  begin(a, w, action, 24)
  a.boredom = 0
  if (action === 'prowl') {
    // A devil on the prowl closes on the nearest rabbit and stops a short dash away from it.
    let prey: Agent | null = null, nearest = 70
    for (const other of w.agents) {
      const d = other.type === 'rabbit' && !other.carried && !other.hidden ? distance(a, other.x, other.z) : Infinity
      if (d < nearest) {
        nearest = d
        prey = other
      }
    }
    if (prey && pickSpot(a, w, prey.x, prey.z, 8, 13, 6, FAR)) {
      go(a, w, spot.x, spot.z, a.traits.walk, .8)
      return
    }
  }
  const far = action === 'prowl' ? 22 : a.leader >= 0 ? 9 : 15
  if (pickSpot(a, w, (a.x + a.homeX) / 2, (a.z + a.homeZ) / 2, a.leader >= 0 ? 3 : 5, far, 6, FAR)) {
    go(a, w, spot.x, spot.z, w.random() < .22 ? a.traits.trot : a.traits.walk, .8)
  } else a.until = w.now + 2
}

/** How much an animal wants to close up with its group, 0 to 1. A young animal stays closest of all. */
function lonely(a: Agent, w: World) {
  const friend = a.leader >= 0 ? w.agents[a.leader] : a.mate >= 0 ? w.agents[a.mate] : null
  if (!friend || friend.carried || friend.hidden) return 0
  const comfortable = a.parent >= 0 ? 2.4 + friend.radius
    : a.type === 'deer' || a.type === 'goat' ? 8 : a.type === 'capybara' ? 6 : 4.5
  return clamp01((distance(a, friend.x, friend.z) - comfortable) / (a.parent >= 0 ? 3 : 7))
}

function startHerd(a: Agent, w: World, friend = w.agents[a.leader >= 0 ? a.leader : a.mate]) {
  begin(a, w, 'herd', 20)
  a.target = friend.index
  const far = distance(a, friend.x, friend.z)
  // A young animal left behind runs to catch up. The others close the distance at an easier pace.
  const pace = a.parent === friend.index && far > 10 ? a.traits.run * .8 : far > (a.parent >= 0 ? 5 : 14) ? a.traits.trot : a.traits.walk
  if (pickSpot(a, w, friend.x, friend.z, 1.6 + a.radius, 3.5 + a.radius * 2, 5, FLAT)) go(a, w, spot.x, spot.z, pace, .7)
  else go(a, w, friend.x, friend.z, pace, 2.5 + a.radius)
}

function startSoak(a: Agent, w: World) {
  if (!knowsWater(a, w)) return false
  begin(a, w, 'soak', 16 + w.random() * 20)
  go(a, w, a.waterX, a.waterZ, a.traits.walk, .5)
  return true
}

function startSwim(a: Agent, w: World) {
  if (!knowsWater(a, w)) return false
  // Strike out across the water from the bank.
  const dx = a.waterX - a.shoreX, dz = a.waterZ - a.shoreZ
  const d = Math.sqrt(dx * dx + dz * dz) || 1
  let reach = 0
  for (let r = 3; r <= 18; r += 3) {
    if (w.waterLevel - w.ground(a.shoreX + dx / d * r, a.shoreZ + dz / d * r) < .15) break
    reach = r
  }
  if (reach < 6) return false
  begin(a, w, 'swim', 26)
  go(a, w, a.shoreX + dx / d * reach, a.shoreZ + dz / d * reach, a.traits.trot, .8)
  return true
}

function startSwimAshore(a: Agent, w: World) {
  begin(a, w, 'swim', 30)
  if (findLand(a, w)) go(a, w, spot.x, spot.z, a.traits.trot, .4)
}

function startStare(a: Agent, w: World, seconds: number) {
  begin(a, w, 'stare', seconds)
  face(a, a.threatX, a.threatZ)
}

/** Choose where to run: the direction that leads away from the threat without a cliff or deep water in the way. */
function planEscape(a: Agent, w: World) {
  const t = a.traits
  const awayX = a.x - a.threatX, awayZ = a.z - a.threatZ
  const d = Math.sqrt(awayX * awayX + awayZ * awayZ) || 1
  const keepX = a.hasGoal ? a.goalX - a.x : 0, keepZ = a.hasGoal ? a.goalZ - a.z : 0
  const keep = Math.sqrt(keepX * keepX + keepZ * keepZ) || 1
  const reach = 12, here = w.ground(a.x, a.z)
  const start = w.random() * .5
  // A young animal runs the way its parent runs, so a fright does not split the two.
  const parent = a.parent >= 0 ? w.agents[a.parent] : null
  const lead = parent !== null && !parent.hidden && !parent.carried
  const withX = lead ? (parent.hasGoal ? parent.goalX : parent.x) - a.x : 0
  const withZ = lead ? (parent.hasGoal ? parent.goalZ : parent.z) - a.z : 0
  const withD = Math.sqrt(withX * withX + withZ * withZ) || 1
  let best = -Infinity, bestX = a.x + awayX / d * 4, bestZ = a.z + awayZ / d * 4
  for (let i = 0; i < 12; i++) {
    const angle = start + i * TAU / 12
    const dx = Math.cos(angle), dz = Math.sin(angle)
    // Walk the ray in three steps and stop at the first obstacle.
    let clear = 0, height = here, endsWet = false
    for (let step = 1; step <= 3; step++) {
      const x = a.x + dx * reach * step / 3, z = a.z + dz * reach * step / 3
      if (Math.abs(x) > w.limit || Math.abs(z) > w.limit) break
      const next = w.ground(x, z), deep = w.waterLevel - next
      if (deep > t.wade && !t.swims) break
      if (!(t.swims && deep > 0) && Math.abs(next - height) > t.maxSlope * reach / 3) break
      height = next
      clear = step
      endsWet = deep > .2
    }
    if (!clear) continue
    let score = (dx * awayX + dz * awayZ) / d * 2 + clear * .6 + w.random() * .3
    // Holding the present course keeps the animal from dithering between two escapes.
    if (a.hasGoal) score += (dx * keepX + dz * keepZ) / keep * .5
    // A capybara or a penguin makes for the water, and a goat for higher ground.
    if (t.swims && endsWet) score += 1.6
    if (a.type === 'goat') score += clamp(height - here, -3, 5) * .3
    if (lead) score += (dx * withX + dz * withZ) / withD * 1.3
    if (score > best) {
      best = score
      bestX = a.x + dx * reach * clear / 3
      bestZ = a.z + dz * reach * clear / 3
    }
  }
  go(a, w, bestX, bestZ, t.run, 1)
}

function startFlee(a: Agent, w: World) {
  // A rabbit or a squirrel makes a short dash and freezes. The larger animals run farther.
  begin(a, w, 'flee', a.traits.hops && !a.traits.flies ? 1.1 + w.random() * .8 : 2.2 + w.random() * 1.4)
  a.alarmAt = w.now
  call(a, w, 'alarm')
  if (a.traits.flies) {
    takeOff(a, w)
    a.flapUntil = w.now + 4
    const d = distance(a, a.threatX, a.threatZ) || 1
    a.altitude = Math.max(w.ground(a.x, a.z), w.waterLevel) + 13
    go(a, w, a.x + (a.x - a.threatX) / d * 18, a.z + (a.z - a.threatZ) / d * 18, a.traits.run * 1.2, 2)
    return
  }
  // A start: the animal leaves the ground for an instant before it runs.
  if (!a.swimming && !a.airborne) {
    a.airborne = true
    a.vy = 2.4
  }
  planEscape(a, w)
}

function startShake(a: Agent, w: World) {
  begin(a, w, 'shake', 2.8)
  a.shakeUntil = w.now + 1.1
}

function startApproach(a: Agent, w: World) {
  begin(a, w, 'approach', 40)
  a.progress = Infinity
  a.progressAt = w.now
}

/** True once a terrier has come no closer to the visitor for a few seconds: water or a cliff lies between them. */
function cannotReach(a: Agent, w: World, d: number) {
  if (d < a.progress - .5) {
    a.progress = d
    a.progressAt = w.now
    return false
  }
  return w.now - a.progressAt > 3.5
}

/** Move a goal that follows the visitor without restarting the count of how long the terrier has been held up. */
function follow(a: Agent, w: World, x: number, z: number, pace: number, arrive: number) {
  const best = a.progress, since = a.progressAt
  go(a, w, x, z, pace, arrive)
  a.progress = best
  a.progressAt = since
}

/** Sit where it could get no closer and watch the visitor until they move on. */
function waitFor(a: Agent, w: World) {
  begin(a, w, 'sit', 6 + w.random() * 4)
  a.role = 2
  face(a, w.visitor.x, w.visitor.z)
}

// ---- Refuges ----------------------------------------------------------------------------------------------------

/**
 * Find where a frightened animal can get out of sight and leave the place in denX and denZ. A squirrel takes the
 * nearest tree that is tall enough to hide it. A rabbit or a fox has the burrow or den it was given.
 */
function findRefuge(a: Agent, w: World) {
  if (a.traits.refuge === 'tree') {
    for (let k = 0; k < 3; k++) {
      const index = k === 0 ? a.tree0 : k === 1 ? a.tree1 : a.tree2
      const tree = w.trees[index]
      if (!tree || tree.top < 2.5 || distance(a, tree.x, tree.z) > 30) continue
      a.denX = tree.x
      a.denZ = tree.z
      a.perch = index
      return true
    }
    return false
  }
  return a.refuge && distance(a, a.denX, a.denZ) < (a.traits.refuge === 'den' ? 80 : 38)
}

/** Run for the refuge that findRefuge chose. `quiet` is a fox going home at its own pace, with no alarm. */
function startBolt(a: Agent, w: World, quiet = false) {
  begin(a, w, 'bolt', quiet ? 40 : 10)
  if (!quiet) {
    a.alarmAt = w.now
    call(a, w, 'alarm')
    if (!a.swimming && !a.airborne) {
      a.airborne = true
      a.vy = 2.4
    }
  }
  go(a, w, a.denX, a.denZ, quiet ? a.traits.trot : a.traits.run, .5)
}

/** Put an animal out of sight in its refuge for a while. A fox begins the world this way. */
export function hide(a: Agent, w: World, seconds: number) {
  begin(a, w, 'bolt', seconds + 60)
  a.phase = 2
  a.phaseUntil = w.now + seconds
  a.hidden = true
  a.speed = 0
}

/** A tortoise draws into its shell where it stands. */
function startTuck(a: Agent, w: World) {
  begin(a, w, 'tuck', 90)
  a.alarmAt = w.now
  a.phaseUntil = w.now + 3
  call(a, w, 'alarm')
}

/** Run, hide, or draw in, as the species does when it is badly frightened. */
function frighten(a: Agent, w: World) {
  if (a.threatIsVisitor) {
    // A visitor who came on fast is remembered for longer than one who crept a step too close.
    const rushed = w.visitor.speed > 3
    a.trust = Math.max(0, a.trust - (rushed ? .1 : .03))
    a.waryUntil = w.now + (rushed ? 35 + 50 * (1 - a.trust) : 12)
  }
  dropStick(a, w)
  if (a.traits.refuge === 'shell') startTuck(a, w)
  else if (a.traits.refuge !== 'none' && !a.flying && findRefuge(a, w)) startBolt(a, w)
  else startFlee(a, w)
}

/** Walk off to a distance at which the thing that worries the animal can be ignored. */
function startAvoid(a: Agent, w: World) {
  const dx = a.x - a.threatX, dz = a.z - a.threatZ
  const d = Math.sqrt(dx * dx + dz * dz) || 1
  begin(a, w, 'avoid', 7)
  a.calmUntil = w.now + 9
  if (pickSpot(a, w, a.x + dx / d * 9, a.z + dz / d * 9, 0, 4, 5, FLAT)) go(a, w, spot.x, spot.z, a.traits.trot, 1)
  else a.until = w.now
}

// ---- The visitor's company --------------------------------------------------------------------------------------

/** How the animal took being petted. */
export const PET = { refused: 0, tolerated: 1, enjoyed: 2 } as const

/**
 * Pet an animal. One that trusts the visitor leans into the hand, one that is unsure holds still, and one that
 * does not trust them shies away. `above` is the visitor reaching down from the survey camera, which no animal
 * fears. Returns one of PET.
 */
export function pet(a: Agent, w: World, above: boolean): number {
  if (a.carried || a.hidden || a.flying || a.action === 'flee' || a.action === 'bolt') return PET.refused
  const from = above ? w.eye : w.visitor
  const trust = a.trust + (above ? .35 : 0) + (a.action === 'sleep' || a.action === 'rest' ? .1 : 0)
  a.pettedAt = w.now
  if (trust < a.traits.pettable) {
    a.trust = Math.max(0, a.trust - .04)
    a.threatX = from.x
    a.threatZ = from.z
    a.threatIsVisitor = false
    a.fear = 1
    a.waryUntil = w.now + 25
    // A devil stands its ground and snarls. Everything else gets away from the hand.
    if (a.type === 'tasmanianDevil') {
      startStare(a, w, 2.5)
      call(a, w, 'alarm')
    } else frighten(a, w)
    return PET.refused
  }
  const enjoyed = trust >= a.traits.pettable + .2
  begin(a, w, 'petted', enjoyed ? 3.2 + w.random() * 1.6 : 2.4)
  a.role = enjoyed ? PET.enjoyed : PET.tolerated
  a.trust = Math.min(1, a.trust + (enjoyed ? .12 : .07))
  a.fear = 0
  a.boredom = 0
  a.interest = 1
  a.calmUntil = w.now + 12
  face(a, from.x, from.z)
  // A tortoise in its shell stays there. It only learns that the hand means no harm.
  if (a.type === 'tortoise' && trust < a.traits.pettable + .1) a.role = PET.tolerated
  if (enjoyed) call(a, w, a.type === 'capybara' ? 'song' : 'greet')
  return a.role
}

function petted(a: Agent, w: World) {
  const from = w.visitor.present ? w.visitor : w.eye
  look(a, w, from.x, from.y, from.z, .6)
  if (w.now < a.until) return true
  // An animal that has come to trust the visitor stays with them for a while.
  if (w.visitor.present && a.trust > .65 && !a.traits.flies && a.type !== 'tortoise') {
    if (a.type === 'scotty') begin(a, w, 'sit', 6 + w.random() * 5)
    else startFollow(a, w)
    return true
  }
  return false
}

/** Tag along a few steps behind the visitor. */
function startFollow(a: Agent, w: World) {
  begin(a, w, 'follow', 22 + w.random() * 20)
  a.role = w.random() < .5 ? -1 : 1
  a.progress = Infinity
  a.progressAt = w.now
}

function followVisitor(a: Agent, w: World) {
  const v = w.visitor
  if (!v.present || w.now >= a.until || v.speed > 8.5) return false
  const d = distance(a, v.x, v.z)
  look(a, w, v.x, v.y, v.z, .6)
  if (d > 36) return false
  if (d < 4.2) {
    halt(a)
    face(a, v.x, v.z)
    a.progress = d + 1
    a.progressAt = w.now
    return true
  }
  if (cannotReach(a, w, d)) return false
  const x = v.x - v.forwardX * 2.6 - v.forwardZ * a.role * 2.2
  const z = v.z - v.forwardZ * 2.6 + v.forwardX * a.role * 2.2
  follow(a, w, x, z, clamp(v.speed * 1.05 + (d - 4) * .4, a.traits.walk, a.traits.trot * 1.3), 1.2)
  return true
}

/** Whether a terrier would drop what it is doing for a game. One that waits over the stick it brought is ready. */
const playful = (a: Agent) => a.type === 'scotty' && !a.carried && !a.hidden && !a.swimming && a.fatigue < .92 &&
  a.action !== 'flee' && a.action !== 'shake' && a.action !== 'swim' && (a.action !== 'fetch' || a.phase === 2)

/** Whether a terrier would go and get the stick without being asked: it knows where one is, and it is rested. */
function wouldFetch(a: Agent, w: World) {
  const stick = w.stick, v = w.visitor
  return stick.state === STICK.lying && w.now > a.fetchAt && a.fatigue < .7 && a.trust > .5 &&
    distance(a, stick.x, stick.z) < 45 && (stick.x - v.x) * (stick.x - v.x) + (stick.z - v.z) * (stick.z - v.z) > 49
}

/** Let go of the stick, if this animal has it, and leave it on the ground in front of its nose. */
function dropStick(a: Agent, w: World) {
  const stick = w.stick
  if (stick.state !== STICK.carried || stick.holder !== a.index) return
  const reach = a.halfLength + .45
  restStick(stick, a.x + Math.cos(a.heading) * reach, a.z - Math.sin(a.heading) * reach, w.now, w.ground, w.waterLevel)
  stick.heading = a.heading + 1.3
}

/** Go after the stick. `unasked` is a terrier that fetches it on its own to bring to the visitor. */
function startFetch(a: Agent, w: World, unasked = false) {
  begin(a, w, 'fetch', 45)
  a.role = unasked ? 1 : 0
  a.tries = 0
  a.fetchAt = w.now + 30 + w.random() * 30
  a.called = false
  a.interest = 1
  a.boredom = 0
  a.progress = Infinity
  a.progressAt = w.now
}

/** Send the nearest terriers after a stick that the visitor has just thrown. Two at most give chase. */
export function noticeThrow(w: World) {
  const v = w.visitor
  for (let sent = 0; sent < 2; sent++) {
    let best: Agent | null = null, nearest = 42
    for (const a of w.agents) {
      if (!playful(a)) continue
      const d = distance(a, v.x, v.z)
      if (d < nearest) {
        nearest = d
        best = a
      }
    }
    if (!best) break
    startFetch(best, w)
    best.nextThink = w.now + .15 + sent * .25
  }
  // A terrier that has run itself out watches the stick go and lies down where it is.
  for (const a of w.agents) {
    if (a.type === 'scotty' && a.fatigue >= .92 && (a.action === 'sit' || a.action === 'fetch') && distance(a, v.x, v.z) < 14) {
      begin(a, w, 'rest', 14 + w.random() * 8)
      a.phase = 1
      look(a, w, w.stick.x, w.stick.y, w.stick.z, 2)
    }
  }
}

function fetch(a: Agent, w: World) {
  const stick = w.stick, v = w.visitor
  if (a.phase === 0) {
    // Another terrier got there first, or the visitor picked the stick up again.
    if (stick.state === STICK.held || (stick.state === STICK.carried && stick.holder !== a.index)) {
      if (!v.present) return false
      startApproach(a, w)
      return true
    }
    if (w.now >= a.until) return false
    const d = distance(a, stick.x, stick.z)
    if ((stick.state === STICK.lying || stick.state === STICK.afloat) && d < 1.1 + a.radius) {
      stick.state = STICK.carried
      stick.holder = a.index
      halt(a)
      a.phase = 1
      a.phaseUntil = w.now + .4
      a.progress = Infinity
      a.progressAt = w.now
      return true
    }
    if (a.hasGoal && stuck(a, w)) {
      // The way to the stick is shut. Wait at the edge and bark while it is still drifting in. A stick that has
      // come to rest out of reach is given up after a few tries, and the terrier goes to find another.
      halt(a)
      face(a, stick.x, stick.z)
      look(a, w, stick.x, stick.y, stick.z, 2.5)
      if (w.now - a.lastCall > 3) call(a, w, 'idle')
      a.phaseUntil = w.now + 1.6
      if (stick.state === STICK.lying && ++a.tries >= 3) {
        stick.lost = true
        a.phase = 3
        a.until = w.now + 30
      }
    } else if (w.now >= a.phaseUntil && (!a.hasGoal || Math.abs(a.goalX - stick.x) + Math.abs(a.goalZ - stick.z) > .8)) {
      go(a, w, stick.x, stick.z, a.traits.run, .7)
    }
    return true
  }
  if (a.phase === 3) {
    // Nose out a new stick: under the nearest tree, or a little way off in a world without one near.
    if (!stick.lost || w.now >= a.until) return false
    const tree = w.trees[a.tree0]
    if (!a.hasGoal && a.tries > 0) {
      a.tries = 0
      if (tree && distance(a, tree.x, tree.z) < 30) go(a, w, tree.x, tree.z, a.traits.trot, tree.trunk + a.radius + 1.3)
      else if (pickSpot(a, w, a.x, a.z, 5, 10, 5, FLAT)) go(a, w, spot.x, spot.z, a.traits.trot, .8)
    } else if (arrived(a, w)) {
      halt(a)
      const reach = a.halfLength + .45
      restStick(stick, a.x + Math.cos(a.heading) * reach, a.z - Math.sin(a.heading) * reach, w.now, w.ground, w.waterLevel)
      a.phase = 0
      a.until = w.now + 30
    }
    return true
  }
  if (a.phase === 1) {
    // Carry it back and put it down in front of the visitor.
    if (!v.present) {
      dropStick(a, w)
      return false
    }
    if (w.now < a.phaseUntil) return true
    const d = distance(a, v.x, v.z)
    // The stick comes down within reach of the visitor, so they can throw it again from where they stand.
    beforeVisitor(a, w, 2.5)
    if ((d < 5 && distance(a, spot.x, spot.z) < .9) || d < 1.9 || cannotReach(a, w, d) || w.now >= a.until) {
      halt(a)
      face(a, v.x, v.z)
      dropStick(a, w)
      a.phase = 2
      a.phaseUntil = w.now + 2.4
      a.trust = Math.min(1, a.trust + .06)
      a.fatigue = Math.min(1, a.fatigue + .04)
      call(a, w, 'greet')
      return true
    }
    if (!a.hasGoal || Math.abs(a.goalX - spot.x) + Math.abs(a.goalZ - spot.z) > 1) {
      follow(a, w, spot.x, spot.z, d > 10 ? a.traits.run : a.traits.trot, .8)
    }
    return true
  }
  // A bow over the stick asks for another throw.
  face(a, v.x, v.z)
  look(a, w, v.x, v.y, v.z, .6)
  if (w.now >= a.phaseUntil) begin(a, w, 'sit', 8 + w.random() * 6)
  return true
}

/** Lead the visitor to the nearest landmark that they are not already at. Returns false when there is none. */
function startLead(a: Agent, w: World) {
  const v = w.visitor
  let best = -1, nearest = 95
  for (let i = 0; i < w.places.length; i++) {
    const place = w.places[i]
    const dx = place.x - v.x, dz = place.z - v.z
    if (dx * dx + dz * dz < 22 * 22 || !standable(a, w, place.x, place.z)) continue
    const d = distance(a, place.x, place.z)
    if (d < nearest) {
      nearest = d
      best = i
    }
  }
  if (best < 0) return false
  begin(a, w, 'lead', 80)
  a.role = best
  a.ledAt = w.now
  call(a, w, 'greet')
  return true
}

function lead(a: Agent, w: World) {
  const v = w.visitor, place = w.places[a.role]
  if (!v.present || !place || w.now >= a.until) return false
  const d = distance(a, v.x, v.z)
  if (a.phase === 0) {
    if (distance(a, place.x, place.z) < 5.5) {
      // There. Turn and wait for the visitor to arrive.
      halt(a)
      face(a, v.x, v.z)
      if (d > 9) {
        look(a, w, v.x, v.y, v.z, .6)
        if (w.now - a.lastCall > 4) call(a, w, 'greet')
        return true
      }
      a.trust = Math.min(1, a.trust + .05)
      begin(a, w, 'greet', 2.6)
      face(a, v.x, v.z)
      call(a, w, 'greet')
      return true
    }
    // Run ahead, and stop to look back once the visitor has fallen behind.
    if (d > 13 || (a.hasGoal && stuck(a, w))) {
      halt(a)
      face(a, v.x, v.z)
      a.phase = 1
      a.phaseUntil = w.now + 9
      call(a, w, 'greet')
    } else if (!a.hasGoal) go(a, w, place.x, place.z, clamp(v.speed * 1.2 + 2, a.traits.trot, a.traits.run), 4)
    return true
  }
  face(a, v.x, v.z)
  look(a, w, v.x, v.y, v.z, .6)
  if (d < 7.5) {
    a.phase = 0
    a.hasGoal = false
  } else if (w.now >= a.phaseUntil) startApproach(a, w)
  else if (w.now - a.lastCall > 3.6) call(a, w, 'greet')
  return true
}

// ---- Other new actions ------------------------------------------------------------------------------------------

/** A young animal's game: short dashes around its parent with a skip at every turn. */
function frolic(a: Agent, w: World) {
  if (w.now >= a.until) return false
  if (arrived(a, w)) {
    const parent = a.parent >= 0 ? w.agents[a.parent] : a
    if (!pickSpot(a, w, parent.x, parent.z, 1.5, 5, 4, FAR)) return false
    go(a, w, spot.x, spot.z, a.traits.trot * 1.25, .5)
    if (!a.airborne && !a.wet && !a.traits.swims) {
      a.airborne = true
      a.vy = 3
    }
  }
  return true
}

/** Go and look at something new: turned earth, a new pool, or the place where a stone came down. */
function startInspect(a: Agent, w: World) {
  const x = a.curiousX, z = a.curiousZ
  begin(a, w, 'inspect', 32)
  a.curiousAt = 0
  a.boredom = 0
  // A goat climbs to the top of a new rise. The others stop at its edge.
  if (a.type === 'goat' && standable(a, w, x, z)) go(a, w, x, z, a.traits.trot, 1.2)
  else if (pickSpot(a, w, x, z, 2, 5.5, 6, FLAT)) go(a, w, spot.x, spot.z, a.traits.trot, .8)
  else go(a, w, x, z, a.traits.trot, 4)
  a.faceX = x
  a.faceZ = z
}

function inspect(a: Agent, w: World) {
  if (a.phase === 0) {
    if (arrived(a, w)) {
      halt(a)
      face(a, a.faceX, a.faceZ)
      a.phase = 1
      a.phaseUntil = w.now + 3 + w.random() * 3
    }
    return w.now < a.until
  }
  if (a.phase === 1 && w.now >= a.phaseUntil) {
    a.phase = 2
    a.phaseUntil = w.now + 1.6
    glance(a, w, 1.6)
  }
  return a.phase === 1 || w.now < a.phaseUntil
}

/** A fox hunting mice: it crouches, leaps high, and comes down nose first. */
function startPounce(a: Agent, w: World) {
  const angle = a.heading + (w.random() - .5) * 1.4
  const x = a.x + Math.cos(angle) * 3.2, z = a.z - Math.sin(angle) * 3.2
  if (!passable(a, w, w.ground(a.x, a.z), x, z, 3.2) || !standable(a, w, x, z)) return false
  begin(a, w, 'pounce', 6)
  face(a, x, z)
  a.phaseUntil = w.now + 1 + w.random() * .6
  return true
}

function pounce(a: Agent, w: World) {
  if (a.phase === 0) {
    if (w.now < a.phaseUntil) return true
    a.phase = 1
    go(a, w, a.faceX, a.faceZ, 5, .3)
    a.speed = 4.6
    a.airborne = true
    a.vy = 5.4
    return true
  }
  if (a.phase === 1) {
    if (a.airborne && w.now < a.until) return true
    halt(a)
    a.phase = 2
    a.phaseUntil = w.now + 1.4 + w.random()
    a.hunger = Math.max(0, a.hunger - .25)
    return true
  }
  return w.now < a.phaseUntil
}

/** A heron fishing: long waits, a slow step now and then, and a sudden strike. */
function wade(a: Agent, w: World) {
  switch (a.phase) {
    case 0:
      if (arrived(a, w)) {
        halt(a)
        a.phase = 1
        a.phaseUntil = w.now + 3 + w.random() * 5
      }
      break
    case 1:
      if (w.now < a.phaseUntil) break
      if (w.now >= a.until) return false
      if (w.random() < .45) {
        a.phase = 2
        a.phaseUntil = w.now + .7
        a.hunger = Math.max(0, a.hunger - .2)
      } else {
        const angle = a.heading + (w.random() - .5) * 2.2
        const x = a.x + Math.cos(angle) * 1.6, z = a.z - Math.sin(angle) * 1.6
        if (passable(a, w, w.ground(a.x, a.z), x, z, 1.6)) {
          go(a, w, x, z, a.traits.walk * .6, .2)
          a.phase = 0
        } else a.phaseUntil = w.now + 2
      }
      break
    default:
      if (w.now >= a.phaseUntil) {
        a.phase = 1
        a.phaseUntil = w.now + 4 + w.random() * 6
        glance(a, w, 2)
      }
  }
  return true
}

/** Run for cover, go in, wait out of sight until the danger has passed, and look around before coming out. */
function bolt(a: Agent, w: World) {
  const tree = a.traits.refuge === 'tree'
  switch (a.phase) {
    case 0:
      if (distance(a, a.denX, a.denZ) < (tree ? 1.5 + a.radius : .9)) {
        halt(a)
        a.phase = 1
        // A squirrel leaps at the trunk and is gone among the boughs. The others duck straight in.
        a.phaseUntil = w.now + (tree ? .26 : .1)
        if (tree) {
          a.airborne = true
          a.vy = 7
        }
      } else if (w.now >= a.until || stuck(a, w)) {
        // The way there is shut, so run in the open.
        startFlee(a, w)
      }
      return true
    case 1:
      if (w.now >= a.phaseUntil) {
        a.hidden = true
        a.speed = 0
        a.phase = 2
        a.since = w.now
        a.until = w.now + 200
        a.phaseUntil = w.now + (a.traits.refuge === 'den' ? 30 + w.random() * 40 : 6 + w.random() * 8)
      }
      return true
    case 2:
      if (w.now < a.phaseUntil) return true
      // Stay in while something frightening is still close, for up to a minute.
      if (a.fear > .2 && w.now - a.since < 60) {
        a.phaseUntil = w.now + 3
        return true
      }
      a.hidden = false
      a.phase = 3
      a.phaseUntil = w.now + 2 + w.random() * 2
      if (tree) {
        // It drops out of the tree on the side away from the trunk.
        a.y += 1.8
        a.airborne = true
        a.vy = 0
      }
      glance(a, w, 2)
      return true
    default:
      if (w.now >= a.phaseUntil) {
        a.calmUntil = w.now + 6
        return false
      }
      if (w.now >= a.lookUntil) glance(a, w, 1.2)
      return true
  }
}

/** Stay drawn in until nothing has frightened the tortoise for a few seconds. */
function tuck(a: Agent, w: World) {
  if (a.fear > .15) a.phaseUntil = w.now + 3 + w.random() * 2
  if (w.now < a.phaseUntil && w.now < a.until) return true
  a.calmUntil = w.now + 8
  return false
}

// ---- Continuing an action ---------------------------------------------------------------------------------------

/** Feed in bouts: head down for a few seconds, a step or a hop to the next bite, and now and then a look around. */
function forage(a: Agent, w: World, dt: number) {
  switch (a.phase) {
    case 0:
      if (arrived(a, w)) {
        halt(a)
        a.phase = 1
        a.phaseUntil = w.now + 2 + w.random() * 3
      }
      break
    case 1:
      a.hunger = Math.max(0, a.hunger - dt / 13)
      if (w.now < a.phaseUntil) break
      if (w.now >= a.until || a.hunger <= .02) return false
      if (w.random() < .3) {
        a.phase = 3
        a.phaseUntil = w.now + 1 + w.random() * 1.6
        glance(a, w, 2.6)
      } else {
        const angle = a.heading + (w.random() - .5) * 1.8
        const reach = (.5 + w.random()) * (a.traits.hops ? 1.1 : .45) * a.scale * .6
        const x = a.x + Math.cos(angle) * reach, z = a.z - Math.sin(angle) * reach
        if (passable(a, w, w.ground(a.x, a.z), x, z, reach)) {
          go(a, w, x, z, a.traits.walk * .5, .25)
          a.phase = 2
        } else a.phaseUntil = w.now + 1
      }
      break
    case 2:
      if (arrived(a, w)) {
        halt(a)
        a.phase = 1
        a.phaseUntil = w.now + 2 + w.random() * 3.5
      }
      break
    default:
      if (w.now >= a.phaseUntil) {
        a.phase = 1
        a.phaseUntil = w.now + 2 + w.random() * 3
      }
  }
  return true
}

function drink(a: Agent, w: World, dt: number) {
  switch (a.phase) {
    case 0:
      if (arrived(a, w)) {
        halt(a)
        face(a, a.waterX, a.waterZ)
        a.phase = 1
        a.phaseUntil = w.now + .8
      }
      break
    case 1:
      if (w.now >= a.phaseUntil) {
        a.phase = 2
        a.phaseUntil = w.now + 4 + w.random() * 3
      }
      break
    case 2:
      a.thirst = Math.max(0, a.thirst - dt / 5)
      if (w.now >= a.phaseUntil) {
        a.phase = 3
        a.phaseUntil = w.now + 1.2
        glance(a, w, 1.2)
      }
      break
    default:
      if (w.now >= a.phaseUntil) return false
  }
  return true
}

/** Walk to a flat spot, lie down, and doze off if tired enough. */
function rest(a: Agent, w: World) {
  if (a.phase === 0) {
    if (arrived(a, w)) {
      halt(a)
      a.phase = 1
      // A deer or a goat lies down with its back to a strong wind.
      if ((a.type === 'deer' || a.type === 'goat') && w.wind.strength + w.wind.gust > .55) {
        face(a, a.x + w.wind.x * 6, a.z + w.wind.z * 6)
      }
      const sleepy = a.fatigue > .7 || (w.mood === 'dusk') !== a.traits.nocturnal && w.random() < .6
      if (sleepy) {
        a.action = 'sleep'
        a.until = w.now + 22 + w.random() * 26
      }
    }
    return true
  }
  if (a.action === 'rest' && w.now >= a.phaseUntil) {
    a.phaseUntil = w.now + 3 + w.random() * 4
    glance(a, w, 1.6)
  }
  return w.now < a.until
}

function wander(a: Agent, w: World) {
  if (a.phase === 0) {
    if (arrived(a, w)) {
      halt(a)
      a.phase = 1
      a.phaseUntil = w.now + 1 + w.random() * 2
      glance(a, w, 2)
    }
    return w.now < a.until
  }
  return w.now < a.phaseUntil
}

function herd(a: Agent, w: World) {
  const friend = w.agents[a.target]
  if (!friend || arrived(a, w) || w.now >= a.until) return false
  // The group may have moved on while this one walked.
  if (distance(friend, a.goalX, a.goalZ) > 9) {
    const left = a.parent === friend.index && distance(a, friend.x, friend.z) > 10
    go(a, w, friend.x, friend.z, left ? a.traits.run * .8 : a.traits.trot, 3 + a.radius)
  }
  return true
}

function stare(a: Agent, w: World) {
  face(a, a.threatX, a.threatZ)
  look(a, w, a.threatX, a.y + a.back + 1, a.threatZ, .6)
  if ((a.fear < .12 && w.now - a.since > 1.5) || w.now >= a.until) {
    a.calmUntil = w.now + 9
    return false
  }
  return true
}

function flee(a: Agent, w: World) {
  if (a.traits.flies) {
    if (w.now >= a.until && a.fear < .5) {
      startSoar(a, w)
      return true
    }
    if (!a.hasGoal) {
      const d = distance(a, a.threatX, a.threatZ) || 1
      go(a, w, a.x + (a.x - a.threatX) / d * 18, a.z + (a.z - a.threatZ) / d * 18, a.traits.run * 1.2, 2)
    }
    return true
  }
  if (w.now >= a.until && a.fear < .4) {
    // Stop and look back at what it ran from. A capybara that reached the water stays in it.
    if (a.traits.swims && a.wet) {
      begin(a, w, 'soak', 8 + w.random() * 8)
      a.phase = 1
      look(a, w, a.threatX, a.y + 1, a.threatZ, 5)
    } else startStare(a, w, 3 + w.random() * 2.5)
    return true
  }
  if (w.now >= a.phaseUntil || !a.hasGoal) {
    a.phaseUntil = w.now + .45
    planEscape(a, w)
  }
  return true
}

function shake(a: Agent, w: World) {
  if (a.phase === 0 && w.now >= a.shakeUntil) {
    a.phase = 1
    glance(a, w, .8)
    a.phaseUntil = w.now + .8
  } else if (a.phase === 1 && w.now >= a.phaseUntil) {
    glance(a, w, .9)
    a.phaseUntil = w.now + 9
  }
  return w.now < a.until
}

function swim(a: Agent, w: World) {
  if (a.traits.swims) return !arrived(a, w) && w.now < a.until
  // An animal out of its depth makes for the nearest bank and shakes itself dry.
  if (!a.wet) {
    startShake(a, w)
    return true
  }
  if (arrived(a, w) || w.now >= a.until) {
    a.until = w.now + 30
    if (findLand(a, w)) go(a, w, spot.x, spot.z, a.traits.trot, .4)
  }
  return true
}

function soak(a: Agent, w: World, dt: number) {
  if (a.phase === 0) {
    if (arrived(a, w)) {
      halt(a)
      a.phase = 1
    }
    return w.now < a.until
  }
  if (a.wet) a.thirst = Math.max(0, a.thirst - dt / 8)
  if (w.now >= a.phaseUntil) {
    a.phaseUntil = w.now + 3 + w.random() * 5
    glance(a, w, 1.5)
  }
  return w.now < a.until
}

/** The point a terrier makes for when it comes to the visitor: a few steps in front of them, where they can see it. */
function beforeVisitor(a: Agent, w: World, gap = 3.8) {
  const v = w.visitor
  spot.x = v.x + v.forwardX * gap
  spot.z = v.z + v.forwardZ * gap
  if (!standable(a, w, spot.x, spot.z)) {
    const d = distance(a, v.x, v.z) || 1
    spot.x = v.x + (a.x - v.x) / d * gap * .85
    spot.z = v.z + (a.z - v.z) / d * gap * .85
  }
}

function approach(a: Agent, w: World) {
  if (a.called && !w.visitor.present) {
    // Called from above: run to the ground under the camera, sit, and look up.
    const d = distance(a, w.eye.x, w.eye.z)
    if (d < 3.5 || stuck(a, w) || w.now >= a.until) {
      begin(a, w, 'sit', 7)
      face(a, w.eye.x, w.eye.z)
      look(a, w, w.eye.x, w.eye.y, w.eye.z, 7)
      call(a, w, 'greet')
    } else if (!a.hasGoal) go(a, w, w.eye.x, w.eye.z, a.traits.run, 2.5)
    return true
  }
  if (!w.visitor.present || w.now >= a.until) return false
  const d = distance(a, w.visitor.x, w.visitor.z)
  beforeVisitor(a, w)
  const gap = distance(a, spot.x, spot.z)
  if (d < 6 && gap < 1.4) {
    a.called = false
    begin(a, w, 'greet', 2.6)
    face(a, w.visitor.x, w.visitor.z)
    call(a, w, 'greet')
    return true
  }
  if (cannotReach(a, w, d)) {
    if (d > 26) return false
    waitFor(a, w)
    return true
  }
  if (!a.hasGoal || Math.abs(a.goalX - spot.x) + Math.abs(a.goalZ - spot.z) > 1) {
    follow(a, w, spot.x, spot.z, d > 9 ? a.traits.run : a.traits.trot, .8)
  }
  return true
}

/** The value of `role` for a terrier that sits up and begs. `waitFor` uses 2, and heeling uses -1 and 1. */
const BEGGING = 3

/** Stay with the visitor: sit and watch while they stand, and trot beside them when they walk. */
function company(a: Agent, w: World) {
  const v = w.visitor
  if (!v.present) return false
  const d = distance(a, v.x, v.z)
  look(a, w, v.x, v.y, v.z, .6)
  if (a.action === 'greet') {
    face(a, v.x, v.z)
    if (w.now >= a.until) begin(a, w, 'sit', 6 + w.random() * 5)
    return true
  }
  if (a.action === 'sit' && a.role === 2) {
    // Waiting at the water's edge or the foot of a cliff. Try again once the visitor has moved.
    if (Math.abs(v.x - a.faceX) + Math.abs(v.z - a.faceZ) > 6) startApproach(a, w)
    return w.now < a.until
  }
  if (a.action === 'sit') {
    face(a, v.x, v.z)
    // A visitor with the stick in their hand has the terrier's whole attention.
    if (w.stick.state === STICK.held) a.interest = 1
    if (d > 7 || (v.speed > 2 && d > 4.5)) {
      begin(a, w, 'heel', 60)
      a.role = (a.x - v.x) * v.forwardZ - (a.z - v.z) * v.forwardX > 0 ? -1 : 1
      a.progress = Infinity
      a.progressAt = w.now
    } else if (w.now >= a.until) {
      const camp = w.fire !== null && distance(a, w.fire.x, w.fire.z) < 9
      if (a.role !== BEGGING && (v.seated || camp) && w.random() < .6) {
        // Sit up and beg beside a visitor who has settled down, as a dog does at a camp.
        a.role = BEGGING
        a.until = w.now + 5 + w.random() * 4
        call(a, w, 'song')
      } else if (wouldFetch(a, w) && w.random() < .5) {
        // Fetch the stick unasked and bring it over.
        startFetch(a, w, true)
      } else if (!v.seated && w.now - a.ledAt > 80 && a.trust > .6 && w.random() < .3 && startLead(a, w)) {
        return true
      } else if (w.random() < .4) {
        // A second bow asks the visitor to play.
        a.role = 0
        begin(a, w, 'greet', 2.2)
      } else {
        a.role = 0
        a.until = w.now + 5 + w.random() * 5
      }
    }
    return true
  }
  // Heel: hold a place ahead of the visitor and to one side.
  if (d > 48 || w.now >= a.until) return false
  if (v.speed < .5 && d < 6.5) {
    begin(a, w, 'sit', 6 + w.random() * 5)
    a.role = 0
    return true
  }
  if (d < 8) {
    a.progress = d + 1
    a.progressAt = w.now
  } else if (cannotReach(a, w, d)) {
    waitFor(a, w)
    return true
  }
  const x = v.x + v.forwardX * 2.6 - v.forwardZ * a.role * 2.4
  const z = v.z + v.forwardZ * 2.6 + v.forwardX * a.role * 2.4
  const pace = clamp(v.speed * 1.08 + distance(a, x, z) * .5, a.traits.walk, a.traits.run)
  if (standable(a, w, x, z)) follow(a, w, x, z, pace, .7)
  else follow(a, w, v.x, v.z, pace, 3)
  return true
}

function play(a: Agent, w: World) {
  const friend = w.agents[a.target]
  if (!friend || friend.action !== 'play' || w.now >= a.until) return false
  const d = distance(a, friend.x, friend.z)
  if (a.phase === 0) {
    // Meet, then bow to each other.
    if (d < 3.4) {
      halt(a)
      face(a, friend.x, friend.z)
      a.phase = 1
      a.phaseUntil = w.now + 1.3
    } else go(a, w, friend.x, friend.z, a.traits.trot, 2.6)
    return true
  }
  if (a.phase === 1) {
    face(a, friend.x, friend.z)
    if (w.now >= a.phaseUntil) {
      a.phase = 2
      a.phaseUntil = w.now + 3.5 + w.random() * 2
      halt(a)
    }
    return true
  }
  // One runs and the other chases. They trade places halfway through.
  if (w.now >= a.phaseUntil) {
    if (a.phase === 3) return false
    a.phase = 3
    a.role = 1 - a.role
    a.phaseUntil = w.now + 3.5 + w.random() * 2
    halt(a)
  }
  if (a.role === 1) go(a, w, friend.x, friend.z, a.traits.run * .82, 1.6)
  else if (!a.hasGoal || stuck(a, w)) {
    if (pickSpot(a, w, a.x, a.z, 7, 14, 6, FAR)) go(a, w, spot.x, spot.z, a.traits.run * .78, 1)
  }
  return true
}

function chase(a: Agent, w: World) {
  const prey = w.agents[a.target]
  if (a.phase === 0) {
    const d = prey ? distance(a, prey.x, prey.z) : 0
    if (!prey || prey.carried || prey.hidden || w.now >= a.until || d < 1.6 || d > 26 || a.blocked > 1.2) {
      // The rabbit got away. Stand and watch it go.
      halt(a)
      a.phase = 1
      a.phaseUntil = w.now + 2.4
      a.fatigue = Math.min(1, a.fatigue + .3)
      a.chaseAt = w.now + 28 + w.random() * 30
      if (prey) {
        face(a, prey.x, prey.z)
        look(a, w, prey.x, prey.y, prey.z, 2.4)
      }
    } else go(a, w, prey.x, prey.z, a.traits.run, 1)
    return true
  }
  return w.now < a.phaseUntil
}

function perch(a: Agent, w: World) {
  // A bird's head moves in quick, separate turns.
  if (w.now >= a.phaseUntil) {
    a.phaseUntil = w.now + .5 + w.random() * 1.3
    glance(a, w, 3)
  }
  if (a.action === 'sing' && w.now - a.lastCall > 2.6 + (a.index % 3) * .7) call(a, w, 'song')
  return w.now < a.until
}

/** Carry on with the current action. Returns false when it has run its course. */
function advance(a: Agent, w: World, dt: number) {
  switch (a.action) {
    case 'graze': case 'sniff': case 'peck': return forage(a, w, dt)
    case 'drink': return drink(a, w, dt)
    case 'rest': case 'sleep': return rest(a, w)
    case 'wander': case 'prowl': return wander(a, w)
    case 'herd': return herd(a, w)
    case 'stare': return stare(a, w)
    case 'flee': return flee(a, w)
    case 'shake': return shake(a, w)
    case 'swim': return swim(a, w)
    case 'soak': return soak(a, w, dt)
    case 'approach': return approach(a, w)
    case 'greet': case 'sit': case 'heel':
      if (!a.called) return company(a, w)
      // Called from above, it sits under the camera for a while and then goes back to its own business.
      if (w.now < a.until) return true
      a.called = false
      return false
    case 'play': return play(a, w)
    case 'chase': return chase(a, w)
    case 'perch': case 'sing': return perch(a, w)
    case 'soar': return w.now < a.until
    case 'glide': return a.flying && w.now < a.until + 6
    case 'carried': return false
    case 'bolt': return bolt(a, w)
    case 'tuck': return tuck(a, w)
    case 'petted': return petted(a, w)
    case 'follow': return followVisitor(a, w)
    case 'fetch': return fetch(a, w)
    case 'lead': return lead(a, w)
    case 'avoid': return !arrived(a, w) && w.now < a.until
    case 'frolic': return frolic(a, w)
    case 'inspect': return inspect(a, w)
    case 'pounce': return pounce(a, w)
    case 'wade': return wade(a, w)
  }
}

// ---- Choosing ---------------------------------------------------------------------------------------------------

let chosen: Action = 'wander'
let chosenScore = 0

function offer(a: Agent, w: World, action: Action, score: number) {
  // A little noise breaks ties, and an action that has just ended is less tempting than a change.
  score += w.random() * .14 - (action === a.action ? .22 : 0)
  if (score > chosenScore) {
    chosenScore = score
    chosen = action
  }
}

/** A fox's outing: it prowls from cover to cover, hunts mice, and watches the visitor from a distance. */
function chooseFox(a: Agent, w: World) {
  const v = w.visitor
  // Each outing lasts a minute or so. Then the fox trots home and lies up in its den.
  if (a.action === 'bolt') a.outUntil = w.now + 45 + w.random() * 45
  else if (w.now > a.outUntil && a.refuge) {
    startBolt(a, w, true)
    return
  }
  const roll = w.random()
  if (v.present && distance(a, v.x, v.z) < 46 && roll < .3 && a.action !== 'stare') {
    a.threatX = v.x
    a.threatZ = v.z
    startStare(a, w, 3 + w.random() * 3)
  } else if (roll < .55 && a.action !== 'pounce' && startPounce(a, w)) return
  else if (roll < .7 && a.thirst > .5 && startDrink(a, w)) return
  else if (roll < .8) startForage(a, w)
  else startWander(a, w, 'prowl')
}

/** Score what the animal could do next and start the winner. */
function choose(a: Agent, w: World) {
  if (a.type === 'heron') {
    chooseHeron(a, w)
    return
  }
  if (a.traits.flies) {
    chooseBird(a, w)
    return
  }
  if (a.type === 'fox') {
    chooseFox(a, w)
    return
  }
  // Something new is worth a look before anything else.
  if (a.curiousAt > 0) {
    if (w.now - a.curiousAt < 25) {
      startInspect(a, w)
      return
    }
    a.curiousAt = 0
  }
  const dusk = w.mood === 'dusk', morning = w.mood === 'morning'
  const sleepy = a.traits.nocturnal ? (dusk ? -.25 : .22) : dusk ? .25 : morning ? -.12 : 0
  const parent = a.parent >= 0 ? w.agents[a.parent] : null
  chosen = 'wander'
  chosenScore = -Infinity
  offer(a, w, 'wander', .12 + a.boredom * .7 + (morning ? .08 : 0))
  offer(a, w, 'graze', a.hunger * 1.1 + .08)
  offer(a, w, 'drink', a.thirst > .5 ? a.thirst * 1.15 : a.thirst * .3)
  offer(a, w, 'rest', a.fatigue * 1.1 + sleepy)
  // A young animal closes up with its parent sooner than a herd closes up with its leader.
  if (a.leader >= 0 || a.mate >= 0) offer(a, w, 'herd', lonely(a, w) * (parent ? 2.4 : 1.4))
  if (parent && !parent.hidden) {
    // It lies down when its parent does, and plays when it has the energy.
    if (parent.action === 'rest' || parent.action === 'sleep') offer(a, w, 'rest', .8)
    offer(a, w, 'frolic', .3 + a.boredom * .6 - a.fatigue * .5 - (dusk ? .15 : 0))
  }
  // A parent goes back for young that have fallen behind.
  let stray = -1
  if (a.child >= 0) {
    const child = w.agents[a.child]
    if (!child.hidden && !child.carried && distance(a, child.x, child.z) > 9) {
      stray = child.index
      offer(a, w, 'follow', 1.1)
    }
  }
  if (a.traits.swims) {
    offer(a, w, 'soak', .42 + a.boredom * .4)
    offer(a, w, 'swim', .22 + a.boredom * .4)
  }
  if (a.type === 'tasmanianDevil') {
    offer(a, w, 'prowl', .25 + a.boredom * .6 + (dusk ? .2 : 0))
    if (w.now > a.chaseAt && a.fatigue < .7) {
      for (const other of w.agents) {
        if (other.type === 'rabbit' && !other.carried && !other.hidden && distance(a, other.x, other.z) < 17) {
          offer(a, w, 'chase', .55 + a.hunger * .5)
          a.target = other.index
          break
        }
      }
    }
  }
  if (a.type === 'scotty' && w.now > a.playAt && a.fatigue < .7) {
    for (const other of w.agents) {
      if (other !== a && other.type === 'scotty' && !other.carried && w.now > other.playAt && idle(other) &&
        distance(a, other.x, other.z) < 28) {
        offer(a, w, 'play', .3 + a.boredom * .55)
        a.target = other.index
        break
      }
    }
  }

  const partner = a.target
  // `offer` assigns `chosen`, which the compiler cannot see from here.
  switch (chosen as Action) {
    case 'graze': startForage(a, w); break
    case 'drink': if (!startDrink(a, w)) startWander(a, w); break
    case 'rest': startRest(a, w); break
    case 'herd': startHerd(a, w); break
    case 'follow': startHerd(a, w, w.agents[stray]); break
    case 'frolic':
      begin(a, w, 'frolic', 5 + w.random() * 5)
      a.boredom = 0
      break
    case 'soak': if (!startSoak(a, w)) startRest(a, w); break
    case 'swim': if (!startSwim(a, w)) startForage(a, w); break
    case 'prowl': startWander(a, w, 'prowl'); break
    case 'chase':
      begin(a, w, 'chase', 3.4 + w.random() * 1.8)
      a.target = partner
      break
    case 'play': {
      const friend = w.agents[partner]
      for (const dog of [a, friend]) {
        begin(dog, w, 'play', 16)
        dog.playAt = w.now + 45 + w.random() * 40
        dog.boredom = 0
        dog.fatigue = Math.min(1, dog.fatigue + .2)
      }
      a.target = friend.index
      a.role = 1
      friend.target = a.index
      friend.role = 0
      break
    }
    default: startWander(a, w)
  }
}

/** Whether an animal is doing something it would drop for a game. */
function idle(a: Agent) {
  return a.action === 'wander' || a.action === 'sniff' || a.action === 'rest' || a.action === 'graze'
}

// ---- Sensing and reflexes ---------------------------------------------------------------------------------------

function drives(a: Agent, w: World, dt: number) {
  const t = a.traits
  const lying = a.action === 'rest' || a.action === 'sleep' || a.action === 'perch' || a.action === 'soak'
  // Dusk tires the animals that are active by day and wakes the one that is active by night.
  const hour = (w.mood === 'dusk') !== t.nocturnal ? 1.6 : w.mood === 'morning' ? .7 : 1
  a.hunger = Math.min(1, a.hunger + dt / t.hunger)
  a.thirst = Math.min(1, a.thirst + dt / t.thirst)
  // A game of fetch tires a terrier slowly, so it lasts a good many throws.
  const effort = a.action === 'fetch' ? .35 : 1
  a.fatigue = clamp01(a.fatigue + dt * (lying ? (a.action === 'sleep' ? -1 / 14 : -1 / 22) : (.004 + a.speed / t.run * .03) * hour * effort))
  a.boredom = Math.min(1, a.boredom + dt / 42)
  const engaged = a.action === 'approach' || a.action === 'greet' || a.action === 'sit' || a.action === 'heel'
  a.interest = clamp01(a.interest + dt * (engaged ? -1 / 36 : 1 / 50))
  // A follower's home range drifts after its leader, so the herd keeps together when the leader moves on. The
  // young keep up with a parent more closely.
  if (a.leader >= 0) {
    const leader = w.agents[a.leader]
    const pull = Math.min(1, dt * (a.parent >= 0 ? .5 : .08))
    a.homeX += (leader.x - a.homeX) * pull
    a.homeZ += (leader.z - a.homeZ) * pull
  }
}

/**
 * Find the nearest neighbours and trees, work out how frightened the animal should be, and let its trust in the
 * visitor grow or its curiosity be caught.
 */
function sense(a: Agent, w: World, dt: number) {
  const t = a.traits
  let level = 0, byVisitor = false
  let d0 = Infinity, d1 = Infinity
  a.near0 = a.near1 = -1
  const small = a.type === 'rabbit' || a.type === 'squirrel'
  for (const other of w.agents) {
    if (other === a || other.carried || other.hidden) continue
    const dx = other.x - a.x, dz = other.z - a.z
    const d = dx * dx + dz * dz
    if (!other.flying && !other.perched) {
      if (d < d0) {
        d1 = d0
        a.near1 = a.near0
        d0 = d
        a.near0 = other.index
      } else if (d < d1) {
        d1 = d
        a.near1 = other.index
      }
    }
    // An alarm passes between animals of a species, and fades after two retellings.
    if (other.type === a.type && d < 144 && w.now - other.alarmAt < 1.5 && other.alarmAt > a.alarmAt + .01 && other.alarmHops < 2) {
      const heard = other.action === 'flee' || other.action === 'bolt' ? .8 : .3
      if (heard > level) {
        level = heard
        byVisitor = false
        a.threatX = other.threatX
        a.threatZ = other.threatZ
        a.alarmHops = other.alarmHops + 1
      }
    }
    // A rabbit runs from a devil that is hunting it or simply too close, and a rabbit or a squirrel from a fox. A
    // bird on the ground flushes early.
    const hunted = small && (other.type === 'fox' ? d < 64
      : other.type === 'tasmanianDevil' && a.type === 'rabbit' &&
        (d < 10 || (other.action === 'chase' && other.target === a.index && d < 90)))
    // A heron lets the animals of the bank come close, but not a dog, a devil, or a fox.
    const hunter = other.type === 'scotty' || other.type === 'tasmanianDevil' || other.type === 'fox'
    const crowded = t.flies && !a.flying && !a.perched && !other.traits.flies &&
      d < (a.type !== 'heron' ? 9 : hunter ? 36 : 1.5)
    if (hunted || crowded) {
      level = .9
      byVisitor = false
      a.threatX = other.x
      a.threatZ = other.z
      a.alarmHops = 0
    }
  }

  if (!a.flying) {
    let t0 = Infinity, t1 = Infinity, t2 = Infinity
    a.tree0 = a.tree1 = a.tree2 = -1
    for (let i = 0; i < w.trees.length; i++) {
      const tree = w.trees[i]
      const dx = tree.x - a.x, dz = tree.z - a.z
      const d = dx * dx + dz * dz
      if (d < t0) {
        t2 = t1; a.tree2 = a.tree1
        t1 = t0; a.tree1 = a.tree0
        t0 = d; a.tree0 = i
      } else if (d < t1) {
        t2 = t1; a.tree2 = a.tree1
        t1 = d; a.tree1 = i
      } else if (d < t2) {
        t2 = d; a.tree2 = i
      }
    }
  }

  // The visitor on foot. Distance is measured from their eyes, so one who floats high above is far away.
  const v = w.visitor
  if (v.present) {
    const dx = v.x - a.x, dy = v.y - a.y, dz = v.z - a.z
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz)
    if (t.alert > 0) {
      // Trust shrinks the distance at which the visitor matters, and a recent fright stretches it. So does the
      // wind when it carries their scent to the animal. A visitor who sits or drifts in a boat worries it less.
      const scent = 1 - .25 * w.wind.strength * (dx * w.wind.x + dz * w.wind.z) / (d || 1)
      const reach = (1.15 - a.trust) * (w.now < a.waryUntil ? 1.45 : 1) * scent * (v.seated ? .55 : v.boating ? .7 : 1)
      const alert = t.alert * reach, panic = t.panic * reach
      // A visitor who comes on fast is noticed from farther off. One who stands still or creeps is watched and
      // not fled from, until they are very close.
      let seen = clamp01((alert - d + Math.min(alert * .2, v.speed * .3)) / (alert - panic))
      seen *= .62 + .38 * Math.min(1, v.speed / 5)
      if (d < panic * .55) seen = 1
      if (seen > level) {
        level = seen
        byVisitor = true
        a.threatX = v.x
        a.threatZ = v.z
        a.alarmHops = 0
      }
    }
    // Calm company wins an animal over: a visitor who stays near without rushing it, and best of all one who
    // sits still. Company alone goes as far as letting the animal be touched. Petting does the rest.
    if (d < 16 && level < .7 && v.speed < 3 && a.trust < t.pettable + .15) {
      a.trust += dt * t.warms * (v.speed < .4 ? 2 : 1) * (v.seated ? 1.6 : 1)
    }
  }
  // Ground that is being reshaped nearby frightens everything that is not already in the air.
  if (w.brush.active && !a.flying) {
    const dx = w.brush.x - a.x, dz = w.brush.z - a.z
    if (dx * dx + dz * dz < (w.brush.radius + 5) * (w.brush.radius + 5)) {
      level = 1
      byVisitor = false
      a.threatX = w.brush.x
      a.threatZ = w.brush.z
      a.alarmHops = 0
    }
  }
  // Something the visitor threw has come down. It startles what is close, and the curious come to look.
  if (w.splash.at > a.splashAt) {
    a.splashAt = w.splash.at
    const dx = w.splash.x - a.x, dz = w.splash.z - a.z
    const d = dx * dx + dz * dz
    if (t.alert > 0 && d < 100 && !a.flying) {
      level = Math.max(level, d < 30 ? .9 : .4)
      byVisitor = false
      a.threatX = w.splash.x
      a.threatZ = w.splash.z
      a.alarmHops = 0
    } else if (a.type === 'scotty' && d < 1600 && w.stick.state !== STICK.flying) notice(a, w, w.splash.x, w.splash.z)
  }
  // A stroke of the brush has ended. Water may have moved, so every animal looks for it afresh. A terrier comes
  // to sniff at turned earth, a capybara or a penguin at a new pool, and a goat climbs a new rise.
  if (w.dig.at > a.dugAt) {
    a.dugAt = w.dig.at
    a.waterAt = 0
    const dx = w.dig.x - a.x, dz = w.dig.z - a.z
    if (dx * dx + dz * dz < 2500 && !a.young &&
      (a.type === 'scotty' || (t.swims && w.dig.wet) || (a.type === 'goat' && w.dig.raised))) notice(a, w, w.dig.x, w.dig.z)
  }
  // A fire that has just been lit draws a look from everything near it, and the animals that like one drift over.
  if (w.litAt > a.litAt) {
    a.litAt = w.litAt
    if (w.fire) {
      const dx = w.fire.x - a.x, dz = w.fire.z - a.z
      const d = dx * dx + dz * dz
      if (t.hearth && d < 1600) a.fatigue = Math.max(a.fatigue, .78)
      else if (t.alert > 0 && d < 144 && !a.flying) {
        level = Math.max(level, .45)
        byVisitor = false
        a.threatX = w.fire.x
        a.threatZ = w.fire.z
      }
    }
  }
  a.threatIsVisitor = level >= a.fear ? byVisitor : a.threatIsVisitor
  a.fear = level >= a.fear ? level : Math.max(level, a.fear - dt * .25)
}

/** Remember a place worth a look. The animal goes there when it next has nothing pressing to do. */
function notice(a: Agent, w: World, x: number, z: number) {
  a.curiousX = x
  a.curiousZ = z
  a.curiousAt = w.now
}

function hearWhistle(a: Agent, w: World) {
  const x = w.visitor.present ? w.visitor.x : w.eye.x, z = w.visitor.present ? w.visitor.z : w.eye.z
  if (a.action === 'flee' || a.action === 'bolt' || a.action === 'tuck' || a.action === 'shake' || a.swimming) return false
  if (a.type === 'scotty') {
    if (a.action === 'fetch') return false
    a.interest = 1
    a.called = true
    startApproach(a, w)
    return true
  }
  a.threatX = x
  a.threatZ = z
  if (a.traits.flies) {
    if (a.flying) return false
    startFlee(a, w)
    return true
  }
  // An animal that has come to trust the visitor answers the whistle and walks over.
  if (w.visitor.present && a.trust > .75 && a.type !== 'tortoise' && distance(a, x, z) < 45) {
    startFollow(a, w)
    call(a, w, 'greet')
    return true
  }
  // The others lift their heads and stare at where the sound came from.
  startStare(a, w, 2.8 + w.random() * 1.6)
  look(a, w, x, w.eye.y, z, 4)
  return true
}

/** Whether the animal is busy with the visitor, or with something that a passing worry should not interrupt. */
function absorbed(a: Agent) {
  switch (a.action) {
    case 'approach': case 'greet': case 'sit': case 'heel': case 'fetch': case 'lead': case 'petted': case 'follow':
    case 'shake': case 'swim': case 'flee': case 'bolt': case 'tuck':
      return true
    default:
      return false
  }
}

/** Reflexes that override whatever the animal was doing. Returns true when one of them took over. */
function react(a: Agent, w: World) {
  if (a.swimming && !a.traits.swims && !a.flying && a.action !== 'swim' && a.action !== 'fetch') {
    // Out of its depth: a bird takes off and the others make for the bank.
    dropStick(a, w)
    if (a.traits.flies) startSoar(a, w)
    else startSwimAshore(a, w)
    return true
  }
  if (a.seenWhistle !== w.whistleAt) {
    a.seenWhistle = w.whistleAt
    if (hearWhistle(a, w)) return true
  }
  if (a.fear >= .7 && a.action !== 'flee' && a.action !== 'bolt' && a.action !== 'tuck' && !(a.swimming && !a.traits.swims)) {
    frighten(a, w)
    return true
  }
  if (a.fear >= .2 && w.now > a.calmUntil && a.action !== 'stare' && a.action !== 'avoid' && !absorbed(a) &&
    !a.flying && !(a.action === 'soak' && a.wet)) {
    // An animal that the visitor frightened a moment ago does not wait to see what they do. It moves off.
    if (a.threatIsVisitor && w.now < a.waryUntil && !a.traits.flies) startAvoid(a, w)
    else startStare(a, w, 5 + w.random() * 3)
    return true
  }
  // A young animal that finds its parent gone drops everything and runs after it.
  if (a.parent >= 0 && a.action !== 'herd' && !absorbed(a)) {
    const parent = w.agents[a.parent]
    if (!parent.hidden && !parent.carried && distance(a, parent.x, parent.z) > 7 + parent.radius) {
      startHerd(a, w)
      return true
    }
  }
  const v = w.visitor
  if (!v.present || a.fear >= .2 || absorbed(a)) return false
  const d = distance(a, v.x, v.z)
  // A terrier that notices the visitor comes over, unless it has had enough of them for now. One that knows
  // where the stick lies may fetch it on the way.
  if (a.type === 'scotty') {
    if (a.interest <= .75 || d >= 30) return false
    // A terrier that lay down tired stays down until it has its breath back.
    if (a.fatigue > .45 && (a.action === 'rest' || a.action === 'sleep')) return false
    if (wouldFetch(a, w) && w.random() < .35) startFetch(a, w, true)
    else startApproach(a, w)
    return true
  }
  // A penguin is curious about a visitor who stands still, and waddles over for a closer look.
  if (a.type === 'penguin' && !a.young && a.trust > .45 && v.speed < 1.2 && d > 5 && d < 18 && w.now > a.calmUntil &&
    idle(a) && w.random() < .06) {
    startFollow(a, w)
    return true
  }
  return false
}

/**
 * One thought: update the drives, sense the surroundings, and either react, carry on, or choose something new.
 * Each animal thinks about four times a second, on its own schedule.
 */
export function think(a: Agent, w: World) {
  const dt = Math.min(1, w.now - a.thoughtAt)
  a.thoughtAt = w.now
  a.nextThink = w.now + .18 + w.random() * .14
  if (a.carried) return
  drives(a, w, dt)
  sense(a, w, dt)
  if (a.hidden) {
    // Out of sight, it only waits. It still senses what is outside, so it knows when to come out.
    if (!advance(a, w, dt)) {
      a.hidden = false
      choose(a, w)
    }
    return
  }
  if (react(a, w)) return
  const engaged = a.action === 'approach' || a.action === 'greet' || a.action === 'sit' || a.action === 'heel'
  if (engaged && !a.called && a.interest < .28) {
    // Bored of the visitor: wander off, and stay away until the interest has built up again.
    a.role = 0
    startWander(a, w)
    return
  }
  if (!advance(a, w, dt)) choose(a, w)
  if (w.now >= a.idleCallAt) {
    a.idleCallAt = w.now + 14 + w.random() * 22
    const content = a.action === 'graze' || a.action === 'sniff' || a.action === 'rest' || a.action === 'soak' ||
      a.action === 'perch' || a.action === 'wade' || a.action === 'frolic'
    if (content) call(a, w, 'idle')
  }
}

/** React to being set down after a carry: fall to the ground, shake, look around, then carry on from there. */
export function setDown(a: Agent, w: World, x: number, y: number, z: number) {
  a.x = x
  a.y = y
  a.z = z
  a.homeX = x
  a.homeZ = z
  a.carried = false
  a.hidden = false
  a.flying = a.perched = false
  a.perch = -1
  a.airborne = true
  a.vy = 0
  a.speed = 0
  a.fear = 0
  a.waterAt = 0
  startShake(a, w)
  a.nextThink = w.now + .2
}

/** Note that the visitor has lifted an animal off the ground. The wild ones trust them a little less for it. */
export function pickedUp(a: Agent, w: World) {
  dropStick(a, w)
  a.hidden = false
  if (a.traits.alert > 0) a.trust = Math.max(0, a.trust - .06)
}

/** The posture an action holds. The gait, the gaze, and the gestures are added on top by locomotion.ts. */
export function postureOf(a: Agent): PostureName {
  if (a.flying) return 'fly'
  if (a.hovered) return 'alert'
  // A penguin swims lying forward, as it slides on snow.
  if (a.afloat && a.type === 'penguin') return 'fly'
  switch (a.action) {
    case 'graze': case 'sniff': case 'peck': return a.phase === 1 || a.phase === 2 ? 'graze' : a.phase === 3 ? 'alert' : 'stand'
    case 'drink': return a.phase === 2 ? 'graze' : 'stand'
    case 'rest': return a.phase === 0 ? 'stand' : 'lie'
    case 'sleep': return 'sleep'
    case 'prowl': return a.phase === 0 ? 'graze' : 'alert'
    case 'stare': return 'alert'
    case 'soak': return a.phase === 1 && !a.swimming ? 'lie' : 'stand'
    case 'greet': return a.thoughtAt - a.since < 1.4 && a.speed < .5 ? 'bow' : 'stand'
    case 'sit': return a.speed >= .3 ? 'stand' : a.role === BEGGING ? 'beg' : 'sit'
    case 'play': return a.phase === 1 ? 'bow' : 'stand'
    case 'flee': return 'fly'
    case 'chase': return a.phase === 1 ? 'alert' : 'fly'
    case 'sing': return 'sit'
    case 'perch': return a.fatigue > .6 ? 'lie' : 'stand'
    case 'shake': return a.phase === 0 ? 'stand' : 'alert'
    case 'bolt': return a.phase === 0 ? 'fly' : a.phase === 3 ? 'alert' : 'tuck'
    case 'tuck': return 'tuck'
    case 'petted': return a.role === PET.enjoyed ? 'nuzzle' : a.type === 'tortoise' ? 'tuck' : 'alert'
    case 'follow': return a.speed < .3 ? 'alert' : 'stand'
    case 'fetch': return a.phase === 2 ? 'bow' : a.phase === 3 && a.speed < .3 ? 'graze'
      : a.phase === 0 && a.speed > a.traits.trot ? 'fly' : 'stand'
    case 'lead': return a.phase === 1 ? 'alert' : 'stand'
    case 'inspect': return a.phase === 1 ? (a.type === 'goat' ? 'alert' : 'graze') : 'stand'
    case 'pounce': return a.phase === 0 ? 'tuck' : a.phase === 1 ? 'fly' : 'bow'
    case 'wade': return a.phase === 2 ? 'graze' : a.fatigue > .7 ? 'sit' : 'stand'
    default: return 'stand'
  }
}
