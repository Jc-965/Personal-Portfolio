import { useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { LOOK_GLSL, look } from './look.ts'
import { WATER_LEVEL } from './worlds.ts'

// One sheet at the water level that reaches the horizon. The land stays above or below it, and the depth test cuts
// the sheet into lakes, rivers, and the open water beyond the valley as the visitor moves soil. The terrain paints
// the bed, the wet sand, and the foam. This sheet adds the reflection of the sky and the sun on top. It writes
// depth, so the ink pass sees a flat surface and draws no lines for the bed underneath.
//
// The polygon offset moves the sheet back by a few steps of the depth buffer. Ground at the waterline then wins the
// depth test outright, where it would otherwise tie with the sheet far from the camera.
export default function Water() {
  const uniforms = useMemo(() => ({
    ...look().uniforms,
    // Where and when the walker last disturbed the surface.
    wake: { value: new THREE.Vector3(0, 0, -10) },
  }), [])
  useFrame(({ clock, camera }) => {
    const t = clock.elapsedTime
    const wake = uniforms.wake.value
    if (camera.position.y < WATER_LEVEL + 3 && t - wake.z > .85 &&
      Math.hypot(camera.position.x - wake.x, camera.position.z - wake.y) > .6) {
      wake.set(camera.position.x, camera.position.z, t)
    }
  })
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position-y={WATER_LEVEL} renderOrder={5} frustumCulled={false}>
      <planeGeometry args={[1500, 1500]}/>
      <shaderMaterial transparent polygonOffset polygonOffsetFactor={1} polygonOffsetUnits={4} uniforms={uniforms}
        vertexShader={/* glsl */ `
          varying vec3 point;
          void main(){
            point = (modelMatrix * vec4(position,1.)).xyz;
            gl_Position = projectionMatrix * viewMatrix * vec4(point,1.);
          }
        `}
        fragmentShader={/* glsl */ `
          varying vec3 point;
          uniform vec3 uShallows;
          uniform vec3 uDeep;
          uniform vec3 wake;
          ${LOOK_GLSL}
          void main(){
            vec2 p = point.xz;
            vec3 toEye = cameraPosition - point;
            float range = length(toEye);
            vec3 view = toEye / range;
            // Ripples close to the eye. Far water stays a calm mirror.
            float detail = 1. - smoothstep(24., 150., range);
            vec2 along = uWind.xy;
            vec2 across = vec2(-along.y, along.x);
            float swell = sin(dot(p, along) * 1.05 + uTime * .85);
            float chop = sin(dot(p, across) * 1.7 - uTime * 1.15 + swell);
            float fine = sin(dot(p, along + across) * 3.7 + uTime * 1.9 + chop * .6);
            float age = max(0., uTime - wake.z);
            float ring = abs(distance(p, wake.xy) - age * 5.);
            float wave = (1. - smoothstep(.02, .16, ring)) * (1. - smoothstep(.5, 1.8, age));
            vec3 n = normalize(vec3((.04 * chop + .022 * fine) * detail, 1., (.04 * swell - .022 * fine) * detail + wave * .28));
            vec3 mirrored = reflect(-view, n);
            mirrored.y = abs(mirrored.y);
            float fresnel = .04 + .96 * pow(1. - max(0., dot(view, n)), 4.);
            vec3 mirror = skyGradient(mirrored);
            vec3 body = mix(uDeep, uShallows, .22) * (uSkyLight * .72 + uSunLight * .3);
            vec3 colour = mix(body, mirror, fresnel * .92);
            // The sun's own reflection, and a long path of broken glints under it.
            float glint = pow(max(0., dot(mirrored, uSun)), 260.);
            vec3 flatSun = normalize(vec3(uSun.x, uSun.y * .22, uSun.z));
            float path = pow(max(0., dot(normalize(vec3(mirrored.x, mirrored.y * .22, mirrored.z)), flatSun)), 46.);
            // Two fine layers of noise sliding past each other make glints that never line up into a pattern.
            vec2 flow = p * .09 + along * uTime * .016;
            float sparkle = smoothstep(.3, .46, texture2D(uNoise, flow).a * texture2D(uNoise, flow * 2.3 - across * uTime * .021).b);
            colour += uSunLight * (glint * 1.5 + path * sparkle * .55 * (.3 + .7 * detail));
            colour += mirror * wave * .4;
            gl_FragColor = vec4(aerial(colour, point), mix(.6, .97, fresnel));
          }
        `}/>
    </mesh>
  )
}
