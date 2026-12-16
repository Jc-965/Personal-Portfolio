import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { LOOK_GLSL, look } from './look.ts'

const skyVertexShader = /* glsl */ `
varying vec3 vDirection;

void main() {
  vDirection = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

// The gradient and the glow come from the shared look, so the haze on distant land matches the sky behind it.
// On top of that this stage draws the solar disc, the stars at dusk, and one layer of drifting cloud.
const skyFragmentShader = /* glsl */ `
precision highp float;

varying vec3 vDirection;
uniform float uStars;
uniform float uClouds;
${LOOK_GLSL}

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float cover(vec2 q) {
  vec4 broad = texture2D(uNoise, q);
  vec4 fine = texture2D(uNoise, q * 2.3 + .37);
  return broad.r * .5 + broad.g * .3 + fine.b * .14 + fine.a * .06;
}

void main() {
  vec3 dir = normalize(vDirection);
  vec3 sky = skyGradient(dir);

  if (uStars > 0. && dir.y > .04) {
    vec2 cell = dir.xz / (dir.y + .4) * 46.;
    vec2 id = floor(cell);
    vec2 centre = .5 + (vec2(hash(id + 3.), hash(id + 7.)) - .5) * .6;
    float star = step(.982, hash(id)) * (1. - smoothstep(.0, .26, length(fract(cell) - centre)));
    float twinkle = .6 + .4 * sin(uTime * (1. + hash(id) * 2.) + hash(id) * 40.);
    sky += star * twinkle * uStars * smoothstep(.04, .45, dir.y);
  }

  float away = distance(dir, uSun);
  sky += uGlow * .3 * exp(-away * 8.);
  sky = mix(sky, uSunLight * 1.2 + .2, 1. - smoothstep(.05, .056, away));

  // One flat layer of cloud overhead, carried by the wind. The edge facing the sun is lit.
  vec2 q = dir.xz / (max(dir.y, 0.) + .16) * .11 + uWind.xy * uTime * .0024;
  float amount = cover(q);
  float edge = mix(.68, .5, uClouds);
  float body = smoothstep(edge, edge + .07, amount);
  if (body > 0.) {
    float sunward = amount - cover(q + normalize(uSun.xz + 1e-4) * .022);
    float lit = smoothstep(-.02, .09, sunward);
    vec3 cloud = mix(mix(uSkyLight, uHaze, .55) * 1.08, mix(uSunLight, vec3(1.), .45) * 1.1, .28 + .72 * lit);
    sky = mix(sky, cloud, body * smoothstep(.015, .2, dir.y) * .92);
  }

  gl_FragColor = vec4(sky, 1.0);
}
`

/** The sky. It follows the camera, so the horizon stays at the same distance wherever the visitor walks. */
export default function SkyDome({ isMobile }: { isMobile: boolean }) {
  const meshRef = useRef<THREE.Mesh>(null)
  const geometry = useMemo(
    () => new THREE.SphereGeometry(410, isMobile ? 24 : 32, isMobile ? 16 : 22),
    [isMobile],
  )
  const material = useMemo(() => new THREE.ShaderMaterial({
    uniforms: look().uniforms,
    vertexShader: skyVertexShader,
    fragmentShader: skyFragmentShader,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  }), [])

  useEffect(() => {
    return () => {
      geometry.dispose()
      material.dispose()
    }
  }, [geometry, material])

  useFrame(({ camera }) => {
    if (!meshRef.current) return
    meshRef.current.position.copy(camera.position)
  })

  return <mesh ref={meshRef} renderOrder={100} geometry={geometry} material={material} frustumCulled={false} />
}
