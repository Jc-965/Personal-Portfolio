import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { LOOK_GLSL, look } from './look.ts'
import type { PlacedObject } from './placement.ts'
import { speciesOf, treeSize, type Species } from './vegetation.ts'
import { snowbound } from './campus/season.ts'

// What a gust takes from each kind of tree. Pines shed needles, broadleaf trees their autumn leaves, and acacias
// small dry leaves. A cactus sheds nothing.
const SHED: Partial<Record<Species, string[]>> = {
  pine: ['#8a9450', '#a08a4c'],
  broadleaf: ['#e08a3c', '#e6c24c', '#c9623a'],
  acacia: ['#b9b06a', '#cdbb72'],
}

/**
 * Leaves blown off the trees, and snow blown off the pines at the glacier. Every tree holds a few points in its
 * crown. A point shows only if a gust front was passing its tree when it left, and then it streams downwind and
 * falls, so the shedding sweeps across the forest with each front. The motion is in the vertex stage.
 */
export default function WindLeaves({ trees, isMobile }: { trees: PlacedObject[]; isMobile: boolean }) {
  const { geometry, material } = useMemo(() => {
    const { world, uniforms } = look()
    const snow = world.kind === 2 || snowbound(world)
    const each = isMobile ? 1 : snow ? 5 : 4
    const origin: number[] = [], seed: number[] = [], tint: number[] = []
    const colour = new THREE.Color()
    let s = 4099
    const random = () => ((s = Math.imul(s, 1664525) + 1013904223 | 0) >>> 8) / 16777216
    for (const tree of trees) {
      const shed = SHED[speciesOf(tree, world.kind)]
      if (!shed) continue
      const size = treeSize(tree)
      for (let k = 0; k < each; k++) {
        const turn = random() * Math.PI * 2, out = random() * 1.1 * size
        origin.push(tree.position.x + Math.cos(turn) * out, tree.position.y + (2 + random() * 2.6) * size, tree.position.z + Math.sin(turn) * out)
        seed.push(random())
        colour.set(snow ? '#ffffff' : shed[Math.floor(random() * shed.length)]).toArray(tint, tint.length)
      }
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(origin, 3))
    geometry.setAttribute('seed', new THREE.Float32BufferAttribute(seed, 1))
    geometry.setAttribute('tint', new THREE.Float32BufferAttribute(tint, 3))
    const material = new THREE.ShaderMaterial({
      defines: snow ? { SNOW: '' } : {},
      // How far a point travels in a full gust, how far it falls, and its size, all in world units.
      uniforms: { ...uniforms, uLeaf: { value: snow ? new THREE.Vector3(13, 1.6, .2) : new THREE.Vector3(17, 3.4, .13) } },
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        attribute float seed;
        attribute vec3 tint;
        uniform vec3 uLeaf;
        varying float vFade;
        varying float vSpin;
        varying vec3 vTint;
        ${LOOK_GLSL}
        void main() {
          float aloft = 4.5 + seed * 3.;
          float age = fract(uTime / aloft + seed * 7.31);
          // The wind over the tree at the moment the point left it decides whether it flies at all.
          float gust = gustAt(position.xz, uTime - age * aloft);
          vec3 p = position;
          vec2 across = vec2(-uWind.y, uWind.x);
          p.xz += uWind.xy * (age * uLeaf.x * (.45 + gust) * (.6 + .8 * fract(seed * 13.7)))
            + across * (sin(age * 9. + seed * 40.) * .8 * age);
          p.y += sin(age * 3.1416) * .7 * gust - age * age * uLeaf.y + .2 * sin(age * 13. + seed * 20.);
          vFade = gust * smoothstep(0., .08, age) * (1. - smoothstep(.72, 1., age));
          vSpin = uTime * (3. + seed * 4.) + seed * 50.;
          vTint = tint;
          vec4 eye = viewMatrix * vec4(p, 1.);
          gl_Position = projectionMatrix * eye;
          gl_PointSize = step(.03, vFade) * clamp(uLeaf.z * projectionMatrix[1][1] * 500. / max(-eye.z, .5), 1.5, 20.);
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vFade;
        varying float vSpin;
        varying vec3 vTint;
        ${LOOK_GLSL}
        void main() {
          vec2 q = gl_PointCoord - .5;
        #ifdef SNOW
          float shape = 1. - smoothstep(.12, .5, length(q));
        #else
          // A leaf is a narrow ellipse that turns as it falls.
          vec2 r = vec2(q.x * cos(vSpin) - q.y * sin(vSpin), q.x * sin(vSpin) + q.y * cos(vSpin));
          float shape = 1. - smoothstep(.3, .42, length(r * vec2(1., 2.2 + sin(vSpin * .7))));
        #endif
          gl_FragColor = vec4(vTint * (uSkyLight * .6 + uSunLight * .75), shape * min(1., vFade * 1.6));
        }
      `,
    })
    return { geometry, material }
  }, [trees, isMobile])
  useEffect(() => () => {
    geometry.dispose()
    material.dispose()
  }, [geometry, material])
  if (!geometry.attributes.position.count) return null
  return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={6} />
}
