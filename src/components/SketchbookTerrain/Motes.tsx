import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { LOOK_GLSL, look } from './look.ts'
import { snowbound } from './campus/season.ts'

/** Side of the cube of air around the camera that holds the motes, in world units. */
const BOX = 44

// Small things in the air that catch the light: pollen over the lake, dust in the desert, snow on the glacier, and
// fireflies at dusk. The points wrap around the camera, so a fixed number of them fills the air wherever it goes.
export default function Motes({ isMobile }: { isMobile: boolean }) {
  const { world, atmosphere } = look()
  const count = isMobile ? 110 : 300
  // Snow falls on the glacier, and on the campus in winter.
  const snowing = world.kind === 2 || snowbound(world)
  const geometry = useMemo(() => {
    const cloud = new THREE.BufferGeometry()
    const seeds = new Float32Array(count * 3)
    let s = 7919
    for (let i = 0; i < seeds.length; i++) seeds[i] = ((s = Math.imul(s, 1664525) + 1013904223 | 0) >>> 8) / 16777216
    cloud.setAttribute('position', new THREE.BufferAttribute(seeds, 3))
    return cloud
  }, [count])
  const material = useMemo(() => new THREE.ShaderMaterial({
    uniforms: {
      ...look().uniforms,
      // Fall speed, point size in world units, and how strongly the motes glow by themselves.
      uMote: { value: new THREE.Vector3(snowing ? 1.5 : .1, snowing ? .11 : .07, atmosphere.mood === 'dusk' && !snowing ? 1 : 0) },
    },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      uniform vec3 uMote;
      varying float vFade;
      varying float vBlink;
      ${LOOK_GLSL}
      void main() {
        float seed = position.x * 37. + position.z * 91.;
        vec3 drift = vec3(uWind.x, 0., uWind.y) * uTime * (.5 + uWind.z) + vec3(0., -uMote.x * uTime, 0.);
        drift += .6 * vec3(sin(uTime * .31 + seed), sin(uTime * .47 + seed * 1.7) * .5, cos(uTime * .37 + seed * 2.3));
        vec3 point = mod(position * ${BOX.toFixed(1)} + drift - cameraPosition, ${BOX.toFixed(1)}) - ${(BOX / 2).toFixed(1)} + cameraPosition;
        vec4 eye = viewMatrix * vec4(point, 1.);
        float range = -eye.z;
        vFade = smoothstep(.6, 2.5, range) * (1. - smoothstep(${(BOX * .3).toFixed(1)}, ${(BOX * .5).toFixed(1)}, range));
        vBlink = .5 + .5 * sin(uTime * (1.3 + fract(seed) * 1.7) + seed * 9.);
        gl_Position = projectionMatrix * eye;
        gl_PointSize = clamp(uMote.y * (1. + uMote.z * .8) * projectionMatrix[1][1] * 500. / max(range, .5), 1., 14.);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uMote;
      varying float vFade;
      varying float vBlink;
      ${LOOK_GLSL}
      void main() {
        float disc = 1. - smoothstep(.2, .5, length(gl_PointCoord - .5));
        vec3 lit = uSkyLight * .6 + uSunLight * .75;
        vec3 firefly = vec3(1., .92, .4) * (.3 + 1.2 * smoothstep(.55, 1., vBlink));
        gl_FragColor = vec4(mix(lit, firefly, uMote.z), disc * vFade * mix(.55, smoothstep(.4, 1., vBlink), uMote.z));
      }
    `,
  }), [atmosphere, snowing])
  useEffect(() => () => {
    geometry.dispose()
    material.dispose()
  }, [geometry, material])
  return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={6} />
}
