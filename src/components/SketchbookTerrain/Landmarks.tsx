import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { activity, leave, sit } from './activity.ts'
import { PENNANT_HEIGHT, pennant } from './fieldModels.ts'
import { provideInteraction, type Interaction } from './interact.ts'
import { activeWorld, groundHeight, terrainGrid, worldLayout } from './terrainCache.ts'
import { getTerrainSample } from './terrainField.ts'
import type { PlacedObject } from './placement.ts'
import { sunlightAt } from './population.ts'
import { BENCH_EYE, LOG_EYE, LOG_SEAT, easelAt, siteYaw } from './siteParts.ts'
import { lookingAt, nearness, paint } from './useAction.ts'
import { COMPANION, beside, type Site, type SiteKind } from './worldLayout.ts'
import { LOOK_GLSL, look } from './look.ts'
import { bench, cairn, easel, firewood, hut, jetty, log, plantMaterial, signpost, standingStones, tent } from './vegetation.ts'
import { cue, signals } from './worldSignals.ts'
import Scatter, { type Ground, type Write } from './Scatter'

const place = (x: number, z: number, rotation: number, scale = 1): PlacedObject => ({
  position: new THREE.Vector3(x, groundHeight(x, z), z),
  rotation,
  scale,
  sample: getTerrainSample(x, z, terrainGrid()),
})

const UP = new THREE.Vector3(0, 1, 0)
const keep: Write = () => {}
// A log seat lies on the ground beside the fire, thicker than the logs in the forest.
const seat: Write = (_item, out) => {
  out.position.y += .16
  out.scale.set(1.7, 1.5, 1.5)
}
type Prop = 'signpost' | 'easel' | 'jetty' | 'cairn' | 'tent' | 'seat' | 'wood' | 'bench' | 'stones' | 'hut'

/**
 * The models that stand at a site and where each goes. A model's own +z axis points along `rotation`, and a
 * rotation of pi minus the heading turns it to face the way the visitor looks on arrival. A kind without an entry
 * has no model here. The canoe at a dock and at a river landing is drawn by Canoe.tsx, because it moves.
 */
function propsAt(site: Site): [Prop, PlacedObject][] {
  const heading = siteYaw(site)
  const ahead = Math.PI - heading
  const companion = COMPANION[site.kind]
  const second = companion ? beside(site, companion[0], companion[1]) : site
  const parts: Partial<Record<SiteKind, [Prop, PlacedObject][]>> = {
    // The boards face the visitor, and the painting on the easel is turned toward them too.
    trailhead: [['signpost', place(site.x, site.z, -heading)], ['easel', place(second.x, second.z, .35 - heading)]],
    dock: [['jetty', place(site.x, site.z, ahead)]],
    cairn: [['cairn', place(site.x, site.z, -heading)]],
    // The fire is the site. The tent opens toward it, and the seat lies on the visitor's side of the fire.
    camp: (() => {
      const near = beside(site, LOG_SEAT[0], LOG_SEAT[1])
      return [
        ['wood', place(site.x, site.z, 0)],
        ['tent', place(second.x, second.z, Math.atan2(site.x - second.x, site.z - second.z))],
        ['seat', place(near.x, near.z, -heading)],
      ]
    })(),
    bench: [['bench', place(site.x, site.z, ahead)]],
    stone: [['stones', place(site.x, site.z, ahead)]],
    // The door faces the visitor, turned a little so that one side wall shows.
    hut: [['hut', place(site.x, site.z, .3 - heading)]],
  }
  return parts[site.kind] ?? []
}

/** How far from a landmark the visitor can use it. */
const REACH = 3
/** The middle of the flames above the ground, which is where a visitor looks to use the fire. */
const FLAME_HEIGHT = .45
/** Seconds for a lit fire to catch, for a doused one to die, and for the steam of a dousing to clear. */
const KINDLE_SECONDS = 1.2
const DOUSE_SECONDS = .5
const STEAM_SECONDS = 3

// The flame is a cone that the vertex stage bends and stretches. Smoke rises from it as a few soft points. The
// visitor can douse the fire and light it again, and every reader of the fire follows: its light on the ground,
// its sound, and the animals that come to it.
function Fire({ at, getDeformOffset, revision }: Ground & { at: THREE.Vector3 }) {
  const group = useRef<THREE.Group>(null)
  const seen = useRef(-1)
  // How fully the fire burns, from 0 to 1, and how much is left of the steam that dousing it sent up.
  const burn = useRef({ level: 1, steam: 0 })
  const { flame, smoke, flameMaterial, smokeMaterial, flames } = useMemo(() => {
    const flame = new THREE.ConeGeometry(.24, .85, 7, 4, true)
    flame.translate(0, .5, 0)
    const smoke = new THREE.BufferGeometry()
    smoke.setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: 30 }, (_, i) => (i * .618) % 1), 3))
    // The burn level in x and the steam in y, for both materials.
    const flames = { value: new THREE.Vector2(1, 0) }
    const uniforms = { ...look().uniforms, uBurn: flames }
    const flameMaterial = new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        uniform vec2 uBurn;
        varying float vHeight;
        ${LOOK_GLSL}
        void main() {
          vHeight = position.y / .92;
          vec3 p = position;
          float lick = vHeight * vHeight;
          p.x += lick * (.11 * sin(uTime * 9. + p.y * 6.) + uWind.x * .12 * (1. + uWind.w));
          p.z += lick * (.11 * cos(uTime * 7.3 + p.y * 5.) + uWind.y * .12 * (1. + uWind.w));
          p.y *= 1. + .16 * sin(uTime * 12.7);
          // A fire that is catching or dying is a lower, narrower flame.
          p *= vec3(.4 + .6 * uBurn.x, uBurn.x, .4 + .6 * uBurn.x);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec2 uBurn;
        varying float vHeight;
        void main() {
          vec3 colour = mix(vec3(1., .86, .42), vec3(1., .36, .08), smoothstep(.1, .8, vHeight));
          gl_FragColor = vec4(colour * (1.25 - vHeight) * uBurn.x, 1.);
        }
      `,
    })
    const smokeMaterial = new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false,
      vertexShader: /* glsl */ `
        uniform vec2 uBurn;
        varying float vAge;
        ${LOOK_GLSL}
        void main() {
          vAge = fract(uTime * .13 + position.x);
          vec3 p = vec3((position.y - .5) * .3, .8 * uBurn.x + vAge * 4.6, (position.z - .5) * .3);
          p.xz += uWind.xy * vAge * vAge * (1.4 + 2.2 * uWind.w) + .22 * vAge * vec2(sin(uTime + position.y * 9.), cos(uTime * .8 + position.z * 9.));
          vec4 eye = modelViewMatrix * vec4(p, 1.);
          gl_Position = projectionMatrix * eye;
          gl_PointSize = clamp((.22 + .75 * vAge) * (1. + .5 * uBurn.y) * projectionMatrix[1][1] * 500. / max(-eye.z, .5), 1., 60.);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec2 uBurn;
        varying float vAge;
        ${LOOK_GLSL}
        void main() {
          float puff = 1. - smoothstep(.15, .5, length(gl_PointCoord - .5));
          vec3 colour = mix(uSkyLight, uSunLight, .35) * mix(.78, 1.05, uBurn.y);
          // Steam is thicker than smoke and clears from the bottom of the column first.
          float amount = .3 * uBurn.x + .5 * uBurn.y * smoothstep(1. - uBurn.y, 1.3 - uBurn.y, vAge + .3);
          gl_FragColor = vec4(colour, puff * amount * smoothstep(0., .12, vAge) * (1. - vAge));
        }
      `,
    })
    return { flame, smoke, flameMaterial, smokeMaterial, flames }
  }, [])
  // The object that `signals.fire` points at while the fire burns.
  const hearth = useMemo(() => ({ x: at.x, y: at.y, z: at.z }), [at])

  useEffect(() => {
    const { uFire } = look().uniforms
    const camp = signals.campfire
    camp.present = camp.lit = true
    return () => {
      uFire.value.w = 0
      signals.fire = null
      camp.present = camp.lit = false
      flame.dispose()
      smoke.dispose()
      flameMaterial.dispose()
      smokeMaterial.dispose()
    }
  }, [flame, smoke, flameMaterial, smokeMaterial])

  // The visitor lights or douses the fire from beside it.
  useEffect(() => {
    const camp = signals.campfire
    const toggle = () => {
      camp.lit = !camp.lit
      if (!camp.lit) burn.current.steam = 1
      cue(camp.lit ? 'kindle' : 'douse', camp.x, camp.y + .4, camp.z)
    }
    const offer: Interaction = { id: 'fire', label: '', distance: 0, act: toggle }
    return provideInteraction(view => {
      if (activity.kind === 'canoe') return null
      const y = camp.y + FLAME_HEIGHT
      offer.distance = nearness(view, camp.x, y, camp.z, REACH)
      if (offer.distance === Infinity) return null
      // From a seat only a look straight at the flames offers the fire, so the prompt otherwise says "Stand up".
      if (activity.kind === 'sit' && !lookingAt(view, camp.x, y, camp.z)) return null
      offer.label = camp.lit ? 'Douse the fire' : 'Light the fire'
      return offer
    })
  }, [])

  useFrame((_, delta) => {
    const fire = burn.current, camp = signals.campfire
    const changing = fire.level !== Number(camp.lit) || fire.steam > 0
    if (!group.current || (!changing && seen.current === revision.current)) return
    seen.current = revision.current
    const step = Math.min(.05, delta)
    fire.level = camp.lit ? Math.min(1, fire.level + step / KINDLE_SECONDS) : Math.max(0, fire.level - step / DOUSE_SECONDS)
    fire.steam = Math.max(0, fire.steam - step / STEAM_SECONDS)
    flames.value.set(fire.level, fire.steam)
    const y = at.y + getDeformOffset(at.x, at.z)
    group.current.position.set(at.x, y, at.z)
    group.current.visible = fire.level > 0 || fire.steam > 0
    // The fire is brightest at dusk, and by day it only warms the ground beside it.
    const strength = { dusk: 1.7, golden: .75, morning: .35 }[look().atmosphere.mood]
    look().uniforms.uFire.value.set(at.x, y + .5, at.z, strength * fire.level)
    camp.x = hearth.x
    camp.y = hearth.y = y
    camp.z = hearth.z
    signals.fire = camp.lit ? hearth : null
  })

  return (
    <group ref={group}>
      <mesh geometry={flame} material={flameMaterial} renderOrder={7} />
      <points geometry={smoke} material={smokeMaterial} frustumCulled={false} renderOrder={7} />
    </group>
  )
}

/** Height on the cairn's stick of the foot of the pennant when it is lowered and when it flies. */
const PENNANT_LOW = 1.58
const PENNANT_HIGH = 3 - PENNANT_HEIGHT
/** Seconds to run the pennant up or down. */
const HOIST_SECONDS = .9

// The pennant of every cairn, drawn apart from the stones so that the visitor can run it up the stick and take it
// down again. It starts lowered.
function Pennants({ cairns, getDeformOffset, revision }: Ground & { cairns: Site[] }) {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const seen = useRef(-1)
  const { geometry, material, flags, scratch } = useMemo(() => {
    const geometry = pennant()
    geometry.setAttribute('lit', new THREE.InstancedBufferAttribute(
      Float32Array.from(cairns, cairn => sunlightAt(cairn.x, cairn.z)), 1))
    return {
      geometry,
      material: plantMaterial(.42, true),
      // `raised` is what the visitor chose, and `level` follows it from 0 to 1.
      flags: cairns.map(cairn => ({ raised: false, level: 0, ground: groundHeight(cairn.x, cairn.z) })),
      scratch: { matrix: new THREE.Matrix4(), position: new THREE.Vector3(), turn: new THREE.Quaternion(), scale: new THREE.Vector3(1, 1, 1) },
    }
  }, [cairns])
  useEffect(() => () => {
    geometry.dispose()
    material.dispose()
  }, [geometry, material])

  useEffect(() => {
    const offer: Interaction = { id: 'flag', label: '', distance: 0, act: () => {} }
    const acts = cairns.map((cairn, index) => () => {
      const flag = flags[index]
      flag.raised = !flag.raised
      cue('flag', cairn.x, flag.ground + 2.4, cairn.z)
    })
    return provideInteraction(view => {
      if (activity.kind !== 'walk') return null
      offer.distance = Infinity
      for (let i = 0; i < cairns.length; i++) {
        const rank = nearness(view, cairns[i].x, flags[i].ground + 1.3, cairns[i].z, REACH)
        if (rank >= offer.distance) continue
        offer.distance = rank
        offer.id = 'flag:' + i
        offer.label = flags[i].raised ? 'Lower the flag' : 'Raise the flag'
        offer.act = acts[i]
      }
      return offer.distance === Infinity ? null : offer
    })
  }, [cairns, flags])

  useFrame((_, delta) => {
    const instances = mesh.current
    if (!instances) return
    let moving = seen.current !== revision.current
    for (let i = 0; !moving && i < flags.length; i++) moving = flags[i].level !== Number(flags[i].raised)
    if (!moving) return
    seen.current = revision.current
    const step = Math.min(.05, delta) / HOIST_SECONDS
    for (let i = 0; i < flags.length; i++) {
      const flag = flags[i], cairn = cairns[i]
      flag.level = flag.raised ? Math.min(1, flag.level + step) : Math.max(0, flag.level - step)
      // The pennant starts and stops gently on its way along the stick.
      const eased = flag.level * flag.level * (3 - 2 * flag.level)
      scratch.position.set(cairn.x, flag.ground + getDeformOffset(cairn.x, cairn.z) + PENNANT_LOW
        + (PENNANT_HIGH - PENNANT_LOW) * eased, cairn.z)
      scratch.turn.setFromAxisAngle(UP, -siteYaw(cairn))
      instances.setMatrixAt(i, scratch.matrix.compose(scratch.position, scratch.turn, scratch.scale))
    }
    instances.instanceMatrix.needsUpdate = true
  })

  return <instancedMesh ref={mesh} args={[geometry, material, cairns.length]} frustumCulled={false} />
}

const MODELS: Record<Prop, { geometry: (kind: number) => THREE.BufferGeometry; sway: number; write: Write }> = {
  signpost: { geometry: signpost, sway: 0, write: keep },
  easel: { geometry: easel, sway: 0, write: keep },
  jetty: { geometry: jetty, sway: 0, write: keep },
  cairn: { geometry: cairn, sway: .42, write: keep },
  tent: { geometry: tent, sway: 0, write: keep },
  seat: { geometry: log, sway: 0, write: seat },
  wood: { geometry: firewood, sway: 0, write: keep },
  bench: { geometry: bench, sway: 0, write: keep },
  stones: { geometry: standingStones, sway: 0, write: keep },
  hut: { geometry: hut, sway: 0, write: keep },
}

/** Something at a site that the visitor can use: where its middle is, what the prompt says, and what using it does. */
interface Usable {
  id: string
  label: string
  x: number
  y: number
  z: number
  act: () => void
}

// The seats and the easel of every site. A bench and the log by a fire seat the visitor, and painting at the
// easel takes the photo.
function usablesOf(sites: Site[]) {
  const things: Usable[] = []
  for (const site of sites) {
    const yaw = siteYaw(site)
    if (site.kind === 'bench') {
      things.push({ id: 'bench:' + site.label, label: 'Sit', x: site.x, y: groundHeight(site.x, site.z) + .7, z: site.z,
        act() {
          sit(site.x, site.z, BENCH_EYE, yaw)
          cue('creak', site.x, groundHeight(site.x, site.z) + .6, site.z)
        } })
    } else if (site.kind === 'camp') {
      const seat = beside(site, LOG_SEAT[0], LOG_SEAT[1])
      things.push({ id: 'log:' + site.label, label: 'Sit by the fire', x: seat.x, y: groundHeight(seat.x, seat.z) + .3, z: seat.z,
        act() {
          // The seat looks a little down, toward the fire.
          sit(seat.x, seat.z, LOG_EYE, yaw, -.2)
        } })
    } else if (site.kind === 'trailhead') {
      const stand = easelAt(site)
      things.push({ id: 'easel:' + site.label, label: 'Paint the view', x: stand.x, y: groundHeight(stand.x, stand.z) + 1.2, z: stand.z,
        act() {
          paint()
        } })
    }
  }
  return things
}

/** Where "Stand up" ranks among the things in reach, so an animal that comes up to a seated visitor ranks first. */
const STAND_RANK = 4

/**
 * The landmark at every site of the world's layout: one model per kind of piece, drawn once for all the sites
 * that use it. The fire burns at the camp. The visitor can sit on a bench or by the fire, light and douse the
 * fire, raise the cairn's flag, and paint at the easel.
 */
export default function Landmarks(ground: Ground) {
  const parts = useMemo(() => {
    const { kind } = activeWorld()
    const sites = worldLayout().sites
    const placed = new Map<Prop, PlacedObject[]>()
    for (const site of sites) {
      for (const [prop, item] of propsAt(site)) placed.set(prop, [...(placed.get(prop) ?? []), item])
    }
    const camp = sites.find(site => site.kind === 'camp')
    return {
      fire: camp && { at: new THREE.Vector3(camp.x, groundHeight(camp.x, camp.z), camp.z) },
      cairns: sites.filter(site => site.kind === 'cairn'),
      usables: usablesOf(sites),
      props: [...placed].map(([prop, placements]) => {
        const geometry = MODELS[prop].geometry(kind)
        // The pennant is the last triangle of the cairn model, and Pennants draws it.
        if (prop === 'cairn') geometry.setDrawRange(0, geometry.attributes.position.count - 3)
        return { key: prop, placements, geometry, sway: MODELS[prop].sway, write: MODELS[prop].write }
      }),
    }
  }, [])

  useEffect(() => {
    const { usables } = parts
    const offer: Interaction = { id: '', label: '', distance: 0, act: leave }
    return provideInteraction(view => {
      if (activity.kind === 'sit') {
        offer.id = 'stand'
        offer.label = 'Stand up'
        offer.distance = STAND_RANK
        offer.act = leave
        return offer
      }
      if (activity.kind !== 'walk') return null
      offer.distance = Infinity
      for (let i = 0; i < usables.length; i++) {
        const thing = usables[i]
        const rank = nearness(view, thing.x, thing.y, thing.z, REACH)
        if (rank >= offer.distance) continue
        offer.distance = rank
        offer.id = thing.id
        offer.label = thing.label
        offer.act = thing.act
      }
      return offer.distance === Infinity ? null : offer
    })
  }, [parts])

  return (
    <>
      {parts.props.map(({ key, ...part }) => <Scatter key={key} {...ground} {...part} doubleSided />)}
      {parts.fire && <Fire {...parts.fire} {...ground} />}
      {parts.cairns.length > 0 && <Pennants cairns={parts.cairns} {...ground} />}
    </>
  )
}
