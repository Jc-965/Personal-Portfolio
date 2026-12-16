import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { GROUND_GLSL, groundLookup } from './groundLookup.ts'
import { LOOK_GLSL, look } from './look.ts'
import type { PlacedObject } from './placement.ts'
import { population, sunlightAt, type LitterKind } from './population.ts'
import { FLOW, LITTER_MODELS, featureModel, foam, type Model } from './sceneryModels.ts'
import { groundHeight, worldLayout } from './terrainCache.ts'
import type { TerrainDeformation } from './useTerrainDeformation'
import { boulder, log, shrub } from './vegetation.ts'
import type { Feature } from './worldFeatures.ts'
import { WATER_LEVEL } from './worlds.ts'

/** One placed model. `y` is where its origin rests, and `turn` holds its pitch, yaw, and roll. */
interface Piece {
  model: Model
  x: number
  y: number
  z: number
  turn: [number, number, number]
  scale: [number, number, number]
  tint?: THREE.Color
  /** The piece stands on the ground and follows it when the visitor sculpts. A floating piece does not. */
  grounded: boolean
}

// The anchor of a piece that floats, which is far outside the sculpted square.
const ADRIFT = 9999

/**
 * Bake pieces into one geometry. Every vertex carries its colour, the ground position of its piece, and four
 * traits: whether it is foliage, how far it sways, the sunlight on its piece, and its special kind.
 */
function bake(pieces: Piece[]) {
  let count = 0
  for (const piece of pieces) for (const part of piece.model) count += part.geometry.index?.count ?? part.geometry.attributes.position.count
  const position = new Float32Array(count * 3)
  const colour = new Float32Array(count * 3)
  const anchor = new Float32Array(count * 2)
  const trait = new Float32Array(count * 4)
  const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), euler = new THREE.Euler()
  const at = new THREE.Vector3(), size = new THREE.Vector3(), point = new THREE.Vector3(), tone = new THREE.Color()
  let o = 0
  for (const piece of pieces) {
    matrix.compose(at.set(piece.x, piece.y, piece.z), turn.setFromEuler(euler.set(...piece.turn, 'YXZ')), size.set(...piece.scale))
    const lit = sunlightAt(piece.x, piece.z)
    for (const part of piece.model) {
      const { geometry } = part
      const source = geometry.attributes.position
      // A model from vegetation.ts carries its tone, foliage mask, and sway per vertex. A scenery part has one of each.
      const tones = geometry.attributes.tone, leaves = geometry.attributes.leaf, sways = geometry.attributes.sway
      if (!geometry.boundingBox) geometry.computeBoundingBox()
      const top = Math.max(geometry.boundingBox!.max.y, .01)
      const total = geometry.index?.count ?? source.count
      for (let i = 0; i < total; i++, o++) {
        const v = geometry.index ? geometry.index.getX(i) : i
        point.fromBufferAttribute(source, v)
        const height = Math.max(0, point.y / top) ** 1.6
        point.applyMatrix4(matrix).toArray(position, o * 3)
        const leaf = leaves ? leaves.getX(v) : part.leaf ? 1 : 0
        if (tones) tone.fromBufferAttribute(tones, v)
        else tone.set(part.tone)
        if (leaf && piece.tint) tone.multiply(piece.tint)
        tone.toArray(colour, o * 3)
        anchor[o * 2] = piece.grounded ? piece.x : ADRIFT
        anchor[o * 2 + 1] = piece.z
        trait[o * 4] = leaf
        trait[o * 4 + 1] = (part.sway ?? 0) * (sways ? sways.getX(v) : height) * piece.scale[1]
        trait[o * 4 + 2] = lit
        trait[o * 4 + 3] = part.special ?? 0
      }
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3))
  geometry.setAttribute('colour', new THREE.BufferAttribute(colour, 3))
  geometry.setAttribute('anchor', new THREE.BufferAttribute(anchor, 2))
  geometry.setAttribute('trait', new THREE.BufferAttribute(trait, 4))
  return geometry
}

const vertexShader = /* glsl */ `
attribute vec3 colour;
attribute vec2 anchor;
attribute vec4 trait;
varying vec3 vWorldPosition;
varying vec3 vColour;
// Foliage, sunlight, and the special kind of the vertex.
varying vec3 vTrait;
${LOOK_GLSL}
${GROUND_GLSL}
void main() {
  vec3 world = position;
  world.y += sculpted(anchor);
  // The same lean and flutter as the plants, with a deeper bow as a gust front passes.
  float phase = dot(anchor, vec2(.31, .23));
  float gust = uWind.z + uWind.w * (.55 + .45 * sin(uTime * .9 - phase * .4)) + gustFront(anchor) * .9;
  world.xz += uWind.xy * (trait.y * gust * (.62 + .38 * sin(uTime * 1.9 + phase + world.y * .6)));
  vWorldPosition = world;
  vColour = colour;
  vTrait = vec3(trait.x, trait.z * cloudShade(world.xz), trait.w);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.);
}
`

const fragmentShader = /* glsl */ `
uniform float uLamp;
varying vec3 vWorldPosition;
varying vec3 vColour;
varying vec3 vTrait;
${LOOK_GLSL}
void main() {
  // The face normal that looks toward the eye, whichever way the triangle winds.
  vec3 n = normalize(cross(dFdx(vWorldPosition), dFdy(vWorldPosition)));
  vec3 colour = sunlit(vColour, n, vTrait.y);
  colour += vColour * uSunLight * (vTrait.x * vTrait.y * .6 * max(0., -dot(n, uSun)));
  colour += firelight(vColour, vWorldPosition);
  if (vTrait.z > 1.5) {
    // Falling water: streaks of foam that run down the fall.
    float streak = texture2D(uNoise, vec2((vWorldPosition.x + vWorldPosition.z) * .16, vWorldPosition.y * .07 + uTime * .5)).g
      * texture2D(uNoise, vec2((vWorldPosition.x - vWorldPosition.z) * .31, vWorldPosition.y * .13 + uTime * .83)).b;
    vec3 light = uSkyLight * .7 + uSunLight * .55 * vTrait.y;
    colour = mix(vColour * light, light * 1.05, smoothstep(.16, .34, streak));
  } else if (vTrait.z > .5) {
    // The glass of a lamp glows by itself and flickers a little.
    colour = vColour * (.5 + uLamp * (.9 + .1 * sin(uTime * 9. + vWorldPosition.x * 3.)));
  }
  gl_FragColor = vec4(aerial(colour, vWorldPosition), 1.);
}
`

interface SceneryProps {
  isMobile: boolean
  deformation: TerrainDeformation
}

/**
 * Everything small and solid that stands still: shrubs, rocks, logs, the ground litter of the world's kind, and
 * its story places. They are baked into one mesh and drawn in one call. The vertex stage lifts each piece with
 * the ground under it, so the mesh needs no update when the visitor sculpts.
 */
export default function Scenery({ isMobile, deformation }: SceneryProps) {
  const { geometry, material } = useMemo(() => {
    const { world, uniforms, atmosphere } = look()
    const { kind } = world
    const { uGrass, uRock, uRockAlt, uFloor } = uniforms
    const things = population(isMobile)
    const pieces: Piece[] = []
    const colour = () => new THREE.Color()
    const seat = (item: PlacedObject, model: Model, lift: number, turn: Piece['turn'], scale: Piece['scale'], tint?: THREE.Color) =>
      pieces.push({ model, x: item.position.x, y: item.position.y + lift, z: item.position.z, turn, scale, tint, grounded: true })

    // Shrubs, rocks, and logs keep the shapes and colours they have always had.
    const models = { shrub: [{ geometry: shrub(), tone: '#ffffff', sway: .05 }], rock: [{ geometry: boulder(), tone: '#ffffff' }], log: [{ geometry: log(), tone: '#ffffff' }] }
    for (const bush of things.shrubs) {
      const tint = colour().copy(uFloor.value).lerp(uGrass.value, .35 + bush.sample.meadow * .4)
      if (kind === 1) tint.offsetHSL(-.02, -.08, .04)
      seat(bush, models.shrub, 0, [0, bush.rotation, 0], [bush.scale * 1.25, bush.scale * 1.05, bush.scale * 1.25], tint)
    }
    const stone = (rock: PlacedObject) => colour().copy(uRock.value).lerp(uRockAlt.value, rock.rotation % 1).offsetHSL(0, 0, .04)
    for (const rock of things.rocks) {
      seat(rock, models.rock, .12 * rock.scale, [rock.rotation * .2, rock.rotation, rock.rotation * .13],
        [rock.scale * 1.05, rock.scale * .72, rock.scale * .92], stone(rock))
    }
    for (const trunk of things.logs) {
      seat(trunk, models.log, .12, [0, trunk.rotation, 0], [1.5 + trunk.scale * 1.3, 1 + trunk.scale * .2, 1 + trunk.scale * .2])
    }

    // The litter of the world's kind. Lily pads float, and ice lies at the waterline or just under it.
    const litter = new Map<LitterKind, Model>()
    for (const { kind: thing, items } of things.litter) {
      const model = LITTER_MODELS[thing]()
      litter.set(thing, model)
      for (const item of items) {
        const s = item.scale
        const afloat = thing === 'lilypad' || (thing === 'ice' && item.position.y < WATER_LEVEL)
        const tint = thing === 'fern' ? colour().copy(uFloor.value).lerp(uGrass.value, .45).offsetHSL(0, .03, .03 + (item.rotation % 1) * .04)
          : thing === 'erratic' ? stone(item) : undefined
        pieces.push({
          model, x: item.position.x, z: item.position.z,
          y: thing === 'lilypad' ? WATER_LEVEL + .025 : afloat ? WATER_LEVEL - .12 : item.position.y + (thing === 'erratic' ? .1 * s : 0),
          turn: thing === 'erratic' || thing === 'ice' ? [item.rotation * .2, item.rotation, item.rotation * .13] : [0, item.rotation, 0],
          scale: thing === 'erratic' ? [s, s * .78, s * .9] : [s, s, s],
          tint, grounded: !afloat,
        })
      }
    }

    // The story places. A model's front faces +z, and a turn of pi minus the heading points it along the heading.
    const features = worldLayout().features ?? []
    const built: Model[] = []
    const rock = colour().copy(uRock.value).lerp(uRockAlt.value, .4)
    for (const feature of features) {
      const { x, z, heading } = feature
      if (feature.kind === 'falls' || feature.kind === 'icefall') {
        built.push(...fall(feature, pieces))
        continue
      }
      const model = featureModel(feature.kind, kind, feature.span)
      built.push(model)
      const onWater = feature.kind === 'bridge' || feature.kind === 'bergs'
      pieces.push({
        model, x, z, y: feature.kind === 'bridge' ? WATER_LEVEL : feature.kind === 'bergs' ? WATER_LEVEL - .2 : groundHeight(x, z),
        turn: [0, Math.PI - heading, 0], scale: [1, 1, 1], tint: rock, grounded: !onWater || feature.kind === 'bridge',
      })
    }

    const geometry = bake(pieces)
    for (const model of [...Object.values(models), ...litter.values(), ...built]) for (const part of model) part.geometry.dispose()
    const material = new THREE.ShaderMaterial({
      uniforms: {
        ...uniforms,
        ...groundLookup().uniforms,
        uDeformationMap: { value: deformation.getTexture() },
        // Lamps are bright at dusk and a dull amber by day.
        uLamp: { value: { dusk: 1.8, golden: .7, morning: .3 }[atmosphere.mood] },
      },
      vertexShader,
      fragmentShader,
      side: THREE.DoubleSide,
    })
    return { geometry, material }
  }, [isMobile, deformation])
  useEffect(() => () => {
    geometry.dispose()
    material.dispose()
  }, [geometry, material])

  return <mesh geometry={geometry} material={material} frustumCulled={false} />
}

/**
 * Falling water or an icefall. The feature stands at the foot of the fall on the waterline and faces the cliff.
 * The ribbon follows the ground from the foot to the lip, a hand's width above it, and foam lies at the foot.
 */
function fall(feature: Feature, pieces: Piece[]): Model[] {
  const { x, z, heading, span = 5 } = feature
  const frozen = feature.kind === 'icefall'
  const ahead = [Math.sin(heading), -Math.cos(heading)], across = [Math.cos(heading), Math.sin(heading)]
  const rows = 8
  const points: number[] = []
  const edge = (k: number, side: number) => {
    const t = k / (rows - 1)
    const px = x + ahead[0] * span * t, pz = z + ahead[1] * span * t
    const half = (1.6 - .7 * t) / 2 * side
    return [px + across[0] * half, Math.max(groundHeight(px, pz), WATER_LEVEL) + .16 + .25 * Math.sin(t * Math.PI), pz + across[1] * half]
  }
  for (let k = 0; k < rows - 1; k++) {
    points.push(...edge(k, -1), ...edge(k, 1), ...edge(k + 1, 1), ...edge(k, -1), ...edge(k + 1, 1), ...edge(k + 1, -1))
  }
  const ribbon = new THREE.BufferGeometry()
  ribbon.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  const water: Model = [{ geometry: ribbon, tone: frozen ? '#e4f3f8' : '#bfe3ee', special: frozen ? 0 : FLOW }]
  // The ribbon is built in world space, so its piece sits at the origin and does not follow the brush.
  pieces.push({ model: water, x: 0, y: 0, z: 0, turn: [0, 0, 0], scale: [1, 1, 1], grounded: false })
  const spray = foam()
  if (!frozen) pieces.push({ model: spray, x, y: WATER_LEVEL, z, turn: [0, Math.PI - heading, 0], scale: [1, 1, 1], grounded: false })
  return [water, spray]
}
