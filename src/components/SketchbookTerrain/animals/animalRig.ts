// The skeleton that all six animal models share, and the postures built on it.
//
// A model is a set of rigid parts. Every vertex stores the joint that its part turns around and a part code in the
// `rig` attribute, and one vertex shader poses every species from a per-animal array of pose values. `posePoint`
// repeats the shader's arithmetic on the CPU, so the simulation can measure how far a posture lowers the body.
//
// Models face +x with y up, and the feet rest near y = 0. Angles are in radians. A positive angle turns +x toward
// +y, so it raises a head, swings a foot forward, and tips the body nose up.
import type { AnimalType } from './animalDefinitions.ts'

/** Part codes, stored in `rig.w`. */
export const PART = { torso: 0, neck: 1, ear: 2, frontLeg: 3, hindLeg: 4, tail: 5, wing: 6 } as const

/**
 * Slots of the pose array. The first sixteen change every frame. The last eight hold the joints of the species.
 *
 * - `phase`, `stride`, `bound`, `lift`: gait phase, leg swing, 0 for diagonal pairs or 1 for front and hind pairs,
 *   and how far a foot leaves the ground on its forward swing as a fraction of the leg.
 * - `neck`, `head`, `yaw`, `ear`: neck pitch, head pitch, head turn to the left, and how far the ears lie back.
 * - `body`, `wag`, `tail`, `squash`: pitch of the whole body around the hips, tail swing, tail lift, and vertical
 *   stretch.
 * - `front`, `hind`, `flap`, `fold`: extra angle of the front and hind legs, wing lift, and wing fold from 0 to 1.
 */
export const POSE = {
  phase: 0, stride: 1, bound: 2, lift: 3,
  neck: 4, head: 5, yaw: 6, ear: 7,
  body: 8, wag: 9, tail: 10, squash: 11,
  front: 12, hind: 13, flap: 14, fold: 15,
  neckX: 16, neckY: 17, headX: 18, headY: 19,
  hipX: 20, hipY: 21, legLength: 22, sun: 23,
} as const
export const POSE_LENGTH = 24

export interface Rig {
  /** Where the neck leaves the body, in the model's xy plane. */
  neck: readonly [number, number]
  /** Where the head meets the neck. */
  head: readonly [number, number]
  /** The hind hip. The body pitches around it when the animal sits, bows, or rears. */
  hip: readonly [number, number]
  legLength: number
  /** Half the distance between front and hind feet, and between left and right feet. */
  halfLength: number
  halfWidth: number
  /** Model height that sits at the water surface when the animal floats. */
  floatLine: number
  /** Model height of the back, which decides whether the animal fits under a tree's lowest boughs. */
  back: number
}

export const RIGS: Record<AnimalType, Rig> = {
  deer: {
    neck: [.3, .84], head: [.46, 1.2], hip: [-.25, .57], legLength: .57,
    halfLength: .27, halfWidth: .12, floatLine: .82, back: .9,
  },
  capybara: {
    neck: [.26, .44], head: [.32, .5], hip: [-.24, .2], legLength: .2,
    halfLength: .26, halfWidth: .16, floatLine: .46, back: .62,
  },
  tasmanianDevil: {
    neck: [.22, .34], head: [.28, .4], hip: [-.18, .2], legLength: .2,
    halfLength: .2, halfWidth: .15, floatLine: .34, back: .5,
  },
  scotty: {
    neck: [.18, .4], head: [.25, .47], hip: [-.24, .2], legLength: .2,
    halfLength: .21, halfWidth: .12, floatLine: .36, back: .5,
  },
  rabbit: {
    neck: [.08, .28], head: [.13, .34], hip: [-.08, .1], legLength: .12,
    halfLength: .12, halfWidth: .1, floatLine: .22, back: .38,
  },
  bird: {
    neck: [.07, .03], head: [.1, .06], hip: [0, -.06], legLength: .08,
    halfLength: .05, halfWidth: .04, floatLine: -.03, back: .08,
  },
}

/** The held shape of a body. The gait, the head's gaze, the tail, and the wings are added on top of it. */
export interface Posture {
  neck: number
  head: number
  ear: number
  body: number
  tail: number
  front: number
  hind: number
  fold: number
  /** How far the posture lowers the model so that its lowest point rests on the ground, in model units. */
  drop: number
}

export type PostureName = 'stand' | 'graze' | 'alert' | 'lie' | 'sleep' | 'sit' | 'bow' | 'fly'

type Shape = Partial<Omit<Posture, 'drop'>>
const legsTucked: Shape = { front: 1.5, hind: 1.45 }

// Each species holds the same eight postures in its own way. A deer lowers a long neck to graze and splays its
// front legs. A rabbit sits up on its haunches to look around. A bird folds its wings in every posture but flight.
const SHAPES: Record<AnimalType, Record<PostureName, Shape>> = {
  deer: {
    stand: {},
    graze: { neck: -2.45, head: 1.1, body: -.14, front: .63, ear: .15 },
    alert: { neck: .2, head: -.12, ear: -.3, tail: 2.1 },
    lie: { ...legsTucked, neck: -.12, head: .08 },
    sleep: { ...legsTucked, neck: -1.6, head: 1.05, ear: .6 },
    sit: { ...legsTucked },
    bow: { neck: -.5, head: .3, body: -.2, front: .82 },
    fly: { neck: -.35, head: .3, ear: .8, tail: 2.1 },
  },
  capybara: {
    stand: {},
    graze: { neck: -.3, head: -.7, body: -.12, front: .8 },
    alert: { neck: .14, head: .16, ear: -.35 },
    lie: { ...legsTucked },
    sleep: { ...legsTucked, neck: -.1, head: -.22, ear: .5 },
    sit: { body: .28, front: -.28, hind: 1.4 },
    bow: { body: -.16, front: .8 },
    fly: { ear: .6 },
  },
  tasmanianDevil: {
    stand: {},
    graze: { neck: -.25, head: -.42, body: -.12, front: .82, tail: -.2 },
    alert: { neck: .16, head: .3, ear: -.3, tail: .5 },
    lie: { ...legsTucked },
    sleep: { ...legsTucked, neck: -.16, head: -.3, ear: .5, tail: -.4 },
    sit: { body: .36, front: -.36, hind: 1.4, head: -.25, tail: .61 },
    bow: { body: -.2, front: .9, head: .3 },
    fly: { neck: -.12, ear: .7, tail: .3 },
  },
  scotty: {
    stand: {},
    graze: { neck: -.42, head: -.56, body: -.12, front: .8 },
    alert: { neck: .2, head: .1, ear: -.2, tail: .25 },
    lie: { ...legsTucked, tail: -.5 },
    sleep: { ...legsTucked, neck: -.3, head: -.3, ear: .5, tail: -1.1 },
    sit: { body: .3, front: -.3, hind: 1.4, head: -.3, tail: -.5 },
    bow: { body: -.28, front: 1.6, neck: .3, head: .34, tail: .3 },
    fly: { neck: -.1, ear: .7, tail: -.4 },
  },
  rabbit: {
    stand: { ear: .1 },
    graze: { body: -.3, head: -.8, front: 1.15, ear: .55 },
    alert: { body: .95, neck: -.4, head: -.5, front: -.55, ear: -.15 },
    lie: { front: 1.3, ear: 1.15 },
    sleep: { front: 1.3, ear: 1.3, head: -.2 },
    sit: { body: .5, neck: -.2, head: -.3, front: -.4 },
    bow: { body: -.3, front: 1.2, ear: .4 },
    fly: { ear: 1 },
  },
  bird: {
    stand: { fold: 1, body: .2, head: -.1 },
    graze: { fold: 1, body: -.6, head: .1, tail: .3 },
    alert: { fold: 1, body: .42, neck: .2, head: -.3 },
    lie: { fold: 1, hind: 1.35, body: .05 },
    sleep: { fold: 1, hind: 1.35, neck: -.3, head: -.4 },
    sit: { fold: 1, body: .5, neck: .25, head: .2, tail: -.35 },
    bow: { fold: .55, body: -.2 },
    fly: { hind: -1.3 },
  },
}

const POSTURE_NAMES = ['stand', 'graze', 'alert', 'lie', 'sleep', 'sit', 'bow', 'fly'] as const

/** GLSL declarations for the pose shader. Insert them before `main`. */
export const POSE_PARS_GLSL = /* glsl */ `
attribute vec4 rig;
uniform vec4 pose[6];

vec2 swing(vec2 p, vec2 pivot, float angle) {
  float s = sin(angle), c = cos(angle);
  vec2 d = p - pivot;
  return pivot + vec2(c * d.x - s * d.y, s * d.x + c * d.y);
}

vec3 posed(vec3 p) {
  float part = rig.w;
  if (part > 5.5) {
    // A wing stores its root as (y, z, x). Folding sweeps it back along the body and flapping lifts its tip.
    float side = sign(rig.y);
    vec2 swept = swing(vec2(p.x, p.z), vec2(rig.z, rig.y), side * pose[3].w * 1.35);
    vec2 lifted = swing(vec2(swept.y, p.y), vec2(rig.y, rig.x), side * pose[3].z);
    p = vec3(swept.x, lifted.y, lifted.x);
  } else if (part > 4.5) {
    // A tail swings sideways around its base, whichever way it points, and then lifts.
    vec2 d = p.xy - rig.xy;
    float len = max(length(d), .0001);
    float s = sin(pose[2].y), c = cos(pose[2].y);
    float along = len * c - p.z * s;
    p.z = len * s + p.z * c;
    p.xy = swing(rig.xy + d / len * along, rig.xy, -pose[2].z);
  } else if (part > 2.5) {
    // A leg swings around its hip or shoulder. rig.z pairs it with the leg diagonally opposite.
    float front = part < 3.5 ? 1. : -1.;
    float pair = mix(rig.z, front, pose[0].z);
    float reach = clamp((rig.y - p.y) / pose[5].z, 0., 1.);
    p.y += max(0., pair * cos(pose[0].x)) * pose[0].y * pose[0].w * reach * pose[5].z;
    p.xy = swing(p.xy, rig.xy, pair * sin(pose[0].x) * pose[0].y + (front > 0. ? pose[3].x : pose[3].y));
  } else if (part > .5) {
    // An ear lies back around its own base before it follows the head.
    if (part > 1.5) p.xy = swing(p.xy, rig.xy, pose[1].w);
    // rig.z is how far along the neck a vertex sits, so the neck bends from its base. The head has rig.z = 2.
    bool skull = part > 1.5 || rig.z > 1.5;
    p.xy = swing(p.xy, pose[4].xy, pose[1].x * (skull ? 1. : rig.z));
    if (skull) {
      vec2 joint = swing(pose[4].zw, pose[4].xy, pose[1].x);
      p.xy = swing(p.xy, joint, pose[1].y);
      float s = sin(pose[1].z), c = cos(pose[1].z);
      float dx = p.x - joint.x;
      p.x = joint.x + c * dx + s * p.z;
      p.z = c * p.z - s * dx;
    }
  }
  // Sitting, bowing, and rearing pitch everything but the planted hind legs around the hips.
  if (part < 3.5 || part > 4.5) p.xy = swing(p.xy, pose[5].xy, pose[2].x);
  p.y *= 1. + pose[2].w;
  p.xz *= 1. - .5 * pose[2].w;
  return p;
}
`

function swing(out: number[], px: number, py: number, pivotX: number, pivotY: number, angle: number) {
  const s = Math.sin(angle), c = Math.cos(angle)
  const dx = px - pivotX, dy = py - pivotY
  out[0] = pivotX + c * dx - s * dy
  out[1] = pivotY + s * dx + c * dy
}

const pair = [0, 0]
const joint = [0, 0]

/** The posed position of one vertex, written to `out`. This is `posed` from the shader, statement for statement. */
export function posePoint(pose: ArrayLike<number>, rig: ArrayLike<number>, offset: number,
  x: number, y: number, z: number, out: number[]) {
  const a = rig[offset], b = rig[offset + 1], c = rig[offset + 2], part = rig[offset + 3]
  if (part > 5.5) {
    const side = Math.sign(b)
    swing(pair, x, z, c, b, side * pose[POSE.fold] * 1.35)
    x = pair[0]
    swing(pair, pair[1], y, b, a, side * pose[POSE.flap])
    z = pair[0]
    y = pair[1]
  } else if (part > 4.5) {
    const dx = x - a, dy = y - b
    const length = Math.max(Math.hypot(dx, dy), .0001)
    const s = Math.sin(pose[POSE.wag]), cosine = Math.cos(pose[POSE.wag])
    const along = length * cosine - z * s
    z = length * s + z * cosine
    swing(pair, a + dx / length * along, b + dy / length * along, a, b, -pose[POSE.tail])
    x = pair[0]
    y = pair[1]
  } else if (part > 2.5) {
    const front = part < 3.5 ? 1 : -1
    const paired = c + (front - c) * pose[POSE.bound]
    const reach = Math.min(1, Math.max(0, (b - y) / pose[POSE.legLength]))
    y += Math.max(0, paired * Math.cos(pose[POSE.phase])) * pose[POSE.stride] * pose[POSE.lift] * reach * pose[POSE.legLength]
    swing(pair, x, y, a, b, paired * Math.sin(pose[POSE.phase]) * pose[POSE.stride] + (front > 0 ? pose[POSE.front] : pose[POSE.hind]))
    x = pair[0]
    y = pair[1]
  } else if (part > .5) {
    if (part > 1.5) {
      swing(pair, x, y, a, b, pose[POSE.ear])
      x = pair[0]
      y = pair[1]
    }
    const skull = part > 1.5 || c > 1.5
    swing(pair, x, y, pose[POSE.neckX], pose[POSE.neckY], pose[POSE.neck] * (skull ? 1 : c))
    x = pair[0]
    y = pair[1]
    if (skull) {
      swing(joint, pose[POSE.headX], pose[POSE.headY], pose[POSE.neckX], pose[POSE.neckY], pose[POSE.neck])
      swing(pair, x, y, joint[0], joint[1], pose[POSE.head])
      y = pair[1]
      const s = Math.sin(pose[POSE.yaw]), cosine = Math.cos(pose[POSE.yaw])
      const dx = pair[0] - joint[0]
      x = joint[0] + cosine * dx + s * z
      z = cosine * z - s * dx
    }
  }
  if (part < 3.5 || part > 4.5) {
    swing(pair, x, y, pose[POSE.hipX], pose[POSE.hipY], pose[POSE.body])
    x = pair[0]
    y = pair[1]
  }
  out[0] = x * (1 - .5 * pose[POSE.squash])
  out[1] = y * (1 + pose[POSE.squash])
  out[2] = z * (1 - .5 * pose[POSE.squash])
}

/** A pose array at rest, with the joints of one species filled in. */
export function createPose(type: AnimalType) {
  const rig = RIGS[type]
  const pose = new Float32Array(POSE_LENGTH)
  pose[POSE.neckX] = rig.neck[0]
  pose[POSE.neckY] = rig.neck[1]
  pose[POSE.headX] = rig.head[0]
  pose[POSE.headY] = rig.head[1]
  pose[POSE.hipX] = rig.hip[0]
  pose[POSE.hipY] = rig.hip[1]
  pose[POSE.legLength] = rig.legLength
  pose[POSE.sun] = 1
  return pose
}

export function writePosture(pose: Float32Array, posture: Posture) {
  pose[POSE.neck] = posture.neck
  pose[POSE.head] = posture.head
  pose[POSE.ear] = posture.ear
  pose[POSE.body] = posture.body
  pose[POSE.tail] = posture.tail
  pose[POSE.front] = posture.front
  pose[POSE.hind] = posture.hind
  pose[POSE.fold] = posture.fold
}

export type Postures = Record<PostureName, Posture>

/**
 * The postures of one species, each with the drop that keeps its lowest vertex on the ground. `positions` and
 * `rigs` are the model's vertex attributes, three and four numbers per vertex.
 */
export function measurePostures(type: AnimalType, positions: ArrayLike<number>, rigs: ArrayLike<number>): Postures {
  const pose = createPose(type)
  const point = [0, 0, 0]
  const lowest = (posture: Posture) => {
    writePosture(pose, posture)
    let low = Infinity
    for (let i = 0; i < positions.length / 3; i++) {
      posePoint(pose, rigs, i * 4, positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2], point)
      if (point[1] < low) low = point[1]
    }
    return low
  }
  const full = (shape: Shape): Posture => ({ neck: 0, head: 0, ear: 0, body: 0, tail: 0, front: 0, hind: 0, fold: 0, drop: 0, ...shape })
  const rest = lowest(full({}))
  const postures = {} as Postures
  for (const name of POSTURE_NAMES) {
    const posture = full(SHAPES[type][name])
    // A part that dips below the feet, such as a perched bird's tail, does not lift the animal. A flying bird has
    // no ground under it, so its tucked legs do not lower it.
    posture.drop = name === 'fly' ? 0 : Math.max(0, lowest(posture) - rest)
    postures[name] = posture
  }
  return postures
}
