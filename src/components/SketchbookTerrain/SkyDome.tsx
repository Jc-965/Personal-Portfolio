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
// On top of that this stage draws the solar disc, the stars at dusk, one layer of drifting cloud, and the two
// rare events: a shooting star, and the aurora over the glacier.
const skyFragmentShader = /* glsl */ `
precision highp float;

varying vec3 vDirection;
uniform float uStars;
uniform float uClouds;
// Where a shooting star began as a unit direction, and how far through its flight it is. Negative when none flies.
uniform vec4 uMeteor;
// The way the shooting star travels across the sky, as a unit vector.
uniform vec3 uMeteorWay;
// Brightness of the aurora, 0 to 1.
uniform float uAurora;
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

  if (uAurora > 0. && dir.y > .03) {
    // Curtains hang across the side of the sky that faces away from the sun. Each is bright along its lower hem
    // and fades upward, with rays that run its height and drift along it.
    vec2 north = -normalize(uSun.xz + 1e-4);
    vec2 above = dir.xz / (dir.y + .32);
    float along = dot(above, vec2(-north.y, north.x));
    float far = dot(above, north);
    float glow = 0.;
    float lift = 0.;
    for (int i = 0; i < 3; i++) {
      float k = float(i);
      float hem = far - .5 - k * .52 - .26 * sin(along * (1.1 + k * .37) + uTime * (.06 + k * .02) + k * 2.1)
        - .08 * sin(along * 3.3 - uTime * .1 + k);
      float band = exp(-max(hem, 0.) * 11.) * exp(min(hem, 0.) * 3.4);
      float rays = .5 + .5 * sin(along * 34. + 2.2 * sin(along * 6. + uTime * .45) + k * 5.);
      glow += band * (.45 + .55 * rays) * (1. - k * .22);
      lift += band * clamp(-hem * 1.6, 0., 1.);
    }
    vec3 curtain = mix(vec3(.25, 1., .6), vec3(.6, .35, 1.), clamp(lift / max(glow, .001), 0., 1.));
    sky += curtain * glow * uAurora * .6 * smoothstep(.03, .22, dir.y);
  }

  if (uMeteor.w >= 0.) {
    // The head runs along its way and leaves a short tail that fades behind it.
    vec3 head = normalize(uMeteor.xyz + uMeteorWay * uMeteor.w * .42);
    vec3 back = dir - head;
    float behind = dot(back, -uMeteorWay);
    float off = length(back + uMeteorWay * behind);
    float streak = (1. - smoothstep(.0012, .0045, off)) * step(0., behind) * exp(-behind * 26.) * sin(uMeteor.w * 3.1416);
    sky += vec3(1., .96, .86) * streak * 1.8;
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

/** Seconds a shooting star takes to cross its piece of sky. */
const METEOR_SECONDS = 1.1
/** Seconds after arrival before the aurora starts to rise, and seconds it takes to reach full strength. */
const AURORA_DELAY = 6
const AURORA_RISE = 18

/**
 * The sky. It follows the camera, so the horizon stays at the same distance wherever the visitor walks. It also
 * runs the two rare events of a dusk sky.
 */
export default function SkyDome({ isMobile }: { isMobile: boolean }) {
  const meshRef = useRef<THREE.Mesh>(null)
  const geometry = useMemo(
    () => new THREE.SphereGeometry(410, isMobile ? 24 : 32, isMobile ? 16 : 22),
    [isMobile],
  )
  const { material, events } = useMemo(() => {
    const { uniforms, world, atmosphere } = look()
    const events = {
      meteor: new THREE.Vector4(0, 1, 0, -1),
      way: new THREE.Vector3(1, 0, 0),
      aurora: { value: 0 },
      // Stars are out at dusk under a sky that is not overcast. The aurora belongs to the glacier.
      starry: atmosphere.stars > .4,
      polar: world.kind === 2 && atmosphere.stars > .4,
    }
    const material = new THREE.ShaderMaterial({
      uniforms: { ...uniforms, uMeteor: { value: events.meteor }, uMeteorWay: { value: events.way }, uAurora: events.aurora },
      vertexShader: skyVertexShader,
      fragmentShader: skyFragmentShader,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    })
    return { material, events }
  }, [])

  useEffect(() => {
    return () => {
      geometry.dispose()
      material.dispose()
    }
  }, [geometry, material])

  // `began` is when the scene first drew, `next` is when the next shooting star is due, and `flying` is when the
  // current one started. All are in seconds of the scene clock.
  const timing = useRef({ began: -1, next: -1, flying: -1 })
  const scratch = useMemo(() => ({ forward: new THREE.Vector3(), start: new THREE.Vector3() }), [])
  useFrame(({ camera, clock }) => {
    if (!meshRef.current) return
    meshRef.current.position.copy(camera.position)
    if (!events.starry) return
    const now = clock.elapsedTime
    const time = timing.current
    if (time.began < 0) {
      time.began = now
      time.next = now + 14 + Math.random() * 30
    }
    const { forward, start } = scratch

    if (time.flying >= 0) {
      const flight = (now - time.flying) / METEOR_SECONDS
      events.meteor.w = flight < 1 ? flight : -1
      if (flight >= 1) time.flying = -1
    } else if (now >= time.next) {
      // A shooting star starts in the upper part of the view, to one side, and falls across it at a slant.
      time.next = now + 35 + Math.random() * 70
      time.flying = now
      camera.getWorldDirection(forward)
      const heading = Math.atan2(forward.x, -forward.z) + (Math.random() - .5) * .9
      const height = .42 + Math.random() * .3
      start.set(Math.sin(heading) * Math.cos(height), Math.sin(height), -Math.cos(heading) * Math.cos(height))
      events.meteor.set(start.x, start.y, start.z, 0)
      const side = Math.random() < .5 ? 1 : -1
      events.way.set(Math.cos(heading) * side, -.55 - Math.random() * .3, Math.sin(heading) * side).normalize()
    }

    if (events.polar) {
      // The aurora rises a little after arrival and then breathes slowly for as long as the visitor stays.
      const risen = THREE.MathUtils.smoothstep(now - time.began, AURORA_DELAY, AURORA_DELAY + AURORA_RISE)
      events.aurora.value = risen * (.72 + .28 * Math.sin(now * .09))
    }
  })

  return <mesh ref={meshRef} renderOrder={100} geometry={geometry} material={material} frustumCulled={false} />
}
