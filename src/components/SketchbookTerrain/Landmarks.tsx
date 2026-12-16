import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { activeWorld, groundHeight, terrainGrid, worldLayout } from './terrainCache.ts'
import { getTerrainSample } from './terrainField.ts'
import type { PlacedObject } from './placement.ts'
import { COMPANION, beside, type Site, type SiteKind } from './worldLayout.ts'
import { WATER_LEVEL } from './worlds.ts'
import { LOOK_GLSL, look } from './look.ts'
import { bench, boat, cairn, easel, firewood, hut, jetty, log, signpost, standingStones, tent } from './vegetation.ts'
import { signals } from './worldSignals.ts'
import Scatter, { type Ground, type Write } from './Scatter'

const place = (x: number, z: number, rotation: number, scale = 1): PlacedObject => ({
  position: new THREE.Vector3(x, groundHeight(x, z), z),
  rotation,
  scale,
  sample: getTerrainSample(x, z, terrainGrid()),
})

const keep: Write = () => {}
// A log seat lies on the ground beside the fire, thicker than the logs in the forest.
const seat: Write = (_item, out) => {
  out.position.y += .16
  out.scale.set(1.7, 1.5, 1.5)
}
// A boat floats with its keel under the surface, whatever the bed under it does.
const afloat: Write = (_item, out) => { out.position.y = WATER_LEVEL - .1 }
// A beached boat lies over on one side of its keel.
const tilt = new THREE.Euler()
const beached: Write = (item, out) => {
  out.position.y += .1
  out.quaternion.setFromEuler(tilt.set(0, item.rotation, .3, 'YXZ'))
}

type Prop = 'signpost' | 'easel' | 'jetty' | 'afloat' | 'beached' | 'cairn' | 'tent' | 'seat' | 'wood' | 'bench' | 'stones' | 'hut'

/**
 * The models that stand at a site and where each goes. A model's own +z axis points along `rotation`, and a
 * rotation of pi minus the heading turns it to face the way the visitor looks on arrival.
 */
function propsAt(site: Site): [Prop, PlacedObject][] {
  const heading = site.heading * Math.PI / 180
  const ahead = Math.PI - heading
  const companion = COMPANION[site.kind]
  const second = companion ? beside(site, companion[0], companion[1]) : site
  const parts: Record<SiteKind, [Prop, PlacedObject][]> = {
    // The boards face the visitor, and the painting on the easel is turned toward them too.
    trailhead: [['signpost', place(site.x, site.z, -heading)], ['easel', place(second.x, second.z, .35 - heading)]],
    dock: [['jetty', place(site.x, site.z, ahead)], ['afloat', place(second.x, second.z, ahead + .2)]],
    cairn: [['cairn', place(site.x, site.z, -heading)]],
    // The fire is the site. The tent opens toward it, and the seat lies on the visitor's side of the fire.
    camp: (() => {
      const near = beside(site, -1.4, 0)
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
    boat: (() => {
      const ashore = beside(site, -.8, 0)
      return [['beached', place(ashore.x, ashore.z, ahead + 1.1)]]
    })(),
  }
  return parts[site.kind]
}

// The flame is a cone that the vertex stage bends and stretches. Smoke rises from it as a few soft points.
function Fire({ at, getDeformOffset, revision }: Ground & { at: THREE.Vector3 }) {
  const group = useRef<THREE.Group>(null)
  const seen = useRef(-1)
  const { flame, smoke, flameMaterial, smokeMaterial } = useMemo(() => {
    const flame = new THREE.ConeGeometry(.24, .85, 7, 4, true)
    flame.translate(0, .5, 0)
    const smoke = new THREE.BufferGeometry()
    smoke.setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: 30 }, (_, i) => (i * .618) % 1), 3))
    const uniforms = look().uniforms
    const flameMaterial = new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying float vHeight;
        ${LOOK_GLSL}
        void main() {
          vHeight = position.y / .92;
          vec3 p = position;
          float lick = vHeight * vHeight;
          p.x += lick * (.11 * sin(uTime * 9. + p.y * 6.) + uWind.x * .12 * (1. + uWind.w));
          p.z += lick * (.11 * cos(uTime * 7.3 + p.y * 5.) + uWind.y * .12 * (1. + uWind.w));
          p.y *= 1. + .16 * sin(uTime * 12.7);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vHeight;
        void main() {
          vec3 colour = mix(vec3(1., .86, .42), vec3(1., .36, .08), smoothstep(.1, .8, vHeight));
          gl_FragColor = vec4(colour * (1.25 - vHeight), 1.);
        }
      `,
    })
    const smokeMaterial = new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false,
      vertexShader: /* glsl */ `
        varying float vAge;
        ${LOOK_GLSL}
        void main() {
          vAge = fract(uTime * .13 + position.x);
          vec3 p = vec3((position.y - .5) * .3, .8 + vAge * 4.6, (position.z - .5) * .3);
          p.xz += uWind.xy * vAge * vAge * (1.4 + 2.2 * uWind.w) + .22 * vAge * vec2(sin(uTime + position.y * 9.), cos(uTime * .8 + position.z * 9.));
          vec4 eye = modelViewMatrix * vec4(p, 1.);
          gl_Position = projectionMatrix * eye;
          gl_PointSize = clamp((.22 + .75 * vAge) * projectionMatrix[1][1] * 500. / max(-eye.z, .5), 1., 60.);
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vAge;
        ${LOOK_GLSL}
        void main() {
          float puff = 1. - smoothstep(.15, .5, length(gl_PointCoord - .5));
          vec3 colour = mix(uSkyLight, uSunLight, .35) * .78;
          gl_FragColor = vec4(colour, puff * .3 * smoothstep(0., .12, vAge) * (1. - vAge));
        }
      `,
    })
    return { flame, smoke, flameMaterial, smokeMaterial }
  }, [])

  useEffect(() => {
    const { uFire } = look().uniforms
    return () => {
      uFire.value.w = 0
      signals.fire = null
      flame.dispose()
      smoke.dispose()
      flameMaterial.dispose()
      smokeMaterial.dispose()
    }
  }, [flame, smoke, flameMaterial, smokeMaterial])

  useFrame(() => {
    if (!group.current || seen.current === revision.current) return
    seen.current = revision.current
    const y = at.y + getDeformOffset(at.x, at.z)
    group.current.position.set(at.x, y, at.z)
    // The fire is brightest at dusk, and by day it only warms the ground beside it.
    const strength = { dusk: 1.7, golden: .75, morning: .35 }[look().atmosphere.mood]
    look().uniforms.uFire.value.set(at.x, y + .5, at.z, strength)
    signals.fire = { x: at.x, y, z: at.z }
  })

  return (
    <group ref={group}>
      <mesh geometry={flame} material={flameMaterial} renderOrder={7} />
      <points geometry={smoke} material={smokeMaterial} frustumCulled={false} renderOrder={7} />
    </group>
  )
}

const MODELS: Record<Prop, { geometry: (kind: number) => THREE.BufferGeometry; sway: number; write: Write }> = {
  signpost: { geometry: signpost, sway: 0, write: keep },
  easel: { geometry: easel, sway: 0, write: keep },
  jetty: { geometry: jetty, sway: 0, write: keep },
  afloat: { geometry: boat, sway: 0, write: afloat },
  beached: { geometry: boat, sway: 0, write: beached },
  cairn: { geometry: cairn, sway: .42, write: keep },
  tent: { geometry: tent, sway: 0, write: keep },
  seat: { geometry: log, sway: 0, write: seat },
  wood: { geometry: firewood, sway: 0, write: keep },
  bench: { geometry: bench, sway: 0, write: keep },
  stones: { geometry: standingStones, sway: 0, write: keep },
  hut: { geometry: hut, sway: 0, write: keep },
}

/**
 * The landmark at every site of the world's layout: one model per kind of piece, drawn once for all the sites
 * that use it. The fire burns at the camp.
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
      fire: camp && new THREE.Vector3(camp.x, groundHeight(camp.x, camp.z), camp.z),
      props: [...placed].map(([prop, placements]) => ({
        key: prop, placements, geometry: MODELS[prop].geometry(kind), sway: MODELS[prop].sway, write: MODELS[prop].write,
      })),
    }
  }, [])
  return (
    <>
      {parts.props.map(({ key, ...part }) => <Scatter key={key} {...ground} {...part} doubleSided />)}
      {parts.fire && <Fire at={parts.fire} {...ground} />}
    </>
  )
}
