import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { seededRandom } from '../seededRandom.ts'
import { activeWorld, groundHeight } from '../terrainCache.ts'
import { signals } from '../worldSignals.ts'

/** Wingspan of a flock bird in world units. */
const SIZE = 1.15

// A bird seen from far below: a sliver of body and two wings. The wing tips sit at y = 1, so the instance's
// vertical scale alone raises and lowers them, and a whole flock flaps without a shader of its own.
function silhouette() {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    .5, 0, 0, -.4, 0, .08, -.4, 0, -.08,
    .2, 0, .04, -.22, 0, .04, -.06, 1, 1,
    .2, 0, -.04, -.06, 1, -1, -.22, 0, -.04,
  ], 3))
  return geometry
}

/**
 * A small flock that wheels high over the valley, for life in the distance. Each bird holds a place on a ring
 * around a centre that drifts across the sky, keeps a little apart from its neighbours, and banks into its turns.
 * The whole flock is one instanced draw call.
 */
export default function Flock({ isMobile }: { isMobile: boolean }) {
  const count = isMobile ? 8 : 14
  const mesh = useRef<THREE.InstancedMesh>(null)
  const geometry = useMemo(() => silhouette(), [])
  const material = useMemo(() => new THREE.MeshBasicMaterial({ color: '#25232c', side: THREE.DoubleSide, fog: false }), [])
  const flock = useMemo(() => {
    const random = seededRandom(activeWorld().seed * 31 + 5)
    const position = new Float32Array(count * 3), velocity = new Float32Array(count * 3)
    // Per bird: its angle on the ring, the ring's radius, its height in the flock, and its wingbeat phase.
    const slot = new Float32Array(count * 4)
    const start = random() * 6.28
    for (let i = 0; i < count; i++) {
      slot.set([random() * 6.28, 5 + random() * 9, (random() - .5) * 5, random() * 6.28], i * 4)
      position.set([Math.cos(start) * 30 + (random() - .5) * 14, 36 + random() * 4, Math.sin(start) * 30 + (random() - .5) * 14], i * 3)
      velocity.set([-Math.sin(start) * 8, 0, Math.cos(start) * 8], i * 3)
    }
    return { position, velocity, slot, time: random() * 100, altitude: 36, offsetA: random() * 6.28, offsetB: random() * 6.28 }
  }, [count])
  const bird = useMemo(() => {
    const object = new THREE.Object3D()
    object.rotation.order = 'YZX'
    return object
  }, [])
  useEffect(() => () => {
    geometry.dispose()
    material.dispose()
  }, [geometry, material])

  useFrame((_, delta) => {
    const instances = mesh.current
    if (!instances) return
    const dt = Math.min(.05, delta)
    const { position, velocity, slot } = flock
    flock.time += dt
    const t = flock.time

    // The centre wanders over the valley and keeps well clear of the ground under it.
    const centreX = Math.sin(t * .043 + flock.offsetA) * 34 + Math.sin(t * .017) * 10 + signals.wind.x * 6
    const centreZ = Math.cos(t * .031 + flock.offsetB) * 32 + Math.cos(t * .013) * 10 + signals.wind.z * 6
    flock.altitude += (Math.max(34, groundHeight(centreX, centreZ) + 22) - flock.altitude) * Math.min(1, dt * .5)
    const centreY = flock.altitude + Math.sin(t * .11) * 3
    // The soundscape places the flock's calls at its centre.
    if (signals.listening) {
      signals.flock.x = centreX
      signals.flock.y = centreY
      signals.flock.z = centreZ
      signals.flock.count = count
    }

    for (let i = 0; i < count; i++) {
      const p = i * 3, s = i * 4
      // Steer toward this bird's place on the turning ring.
      const angle = slot[s] + t * .5
      let ax = (centreX + Math.cos(angle) * slot[s + 1] - position[p]) * .9
      let ay = (centreY + slot[s + 2] - position[p + 1]) * .9
      let az = (centreZ + Math.sin(angle) * slot[s + 1] - position[p + 2]) * .9
      // Keep a wingspan or two from the others.
      for (let j = 0; j < count; j++) {
        if (j === i) continue
        const dx = position[p] - position[j * 3], dy = position[p + 1] - position[j * 3 + 1], dz = position[p + 2] - position[j * 3 + 2]
        const d2 = dx * dx + dy * dy + dz * dz
        if (d2 < 9 && d2 > 1e-4) {
          const push = (3 - Math.sqrt(d2)) * 2.5 / Math.sqrt(d2)
          ax += dx * push
          ay += dy * push
          az += dz * push
        }
      }
      const before = Math.atan2(-velocity[p + 2], velocity[p])
      velocity[p] += ax * dt
      velocity[p + 1] += ay * dt
      velocity[p + 2] += az * dt
      // Birds neither hover nor dart: hold the speed between a glide and a sprint.
      const speed = Math.hypot(velocity[p], velocity[p + 1], velocity[p + 2])
      const held = Math.min(11, Math.max(6.5, speed)) / (speed || 1)
      velocity[p] *= held
      velocity[p + 1] *= held * (1 - Math.min(1, dt * 1.5))
      velocity[p + 2] *= held
      position[p] += velocity[p] * dt
      position[p + 1] += velocity[p + 1] * dt
      position[p + 2] += velocity[p + 2] * dt

      const yaw = Math.atan2(-velocity[p + 2], velocity[p])
      const turn = Math.atan2(Math.sin(yaw - before), Math.cos(yaw - before)) / dt
      // Flap in bursts with short glides between, wings held in a shallow V.
      slot[s + 3] += dt * (10 + i % 4)
      const gliding = Math.sin(t * .35 + i * 1.9) > .55
      const lift = gliding ? .22 : Math.sin(slot[s + 3]) * .6
      bird.position.set(position[p], position[p + 1], position[p + 2])
      bird.rotation.set(Math.max(-.8, Math.min(.8, -turn * .6)), yaw, Math.atan2(velocity[p + 1], Math.hypot(velocity[p], velocity[p + 2])))
      bird.scale.set(SIZE, SIZE * lift, SIZE)
      bird.updateMatrix()
      instances.setMatrixAt(i, bird.matrix)
    }
    instances.instanceMatrix.needsUpdate = true
  })

  return <instancedMesh ref={mesh} args={[geometry, material, count]} frustumCulled={false} />
}
