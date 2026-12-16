import * as THREE from 'three'
import type { CameraOverride, TerrainHeightSampler } from './sketchbookCamera.ts'
import { worldLayout } from './terrainCache.ts'

export const collectSceneSubjects = (group: THREE.Group | null) =>
  group?.children.map(child => child.getWorldPosition(new THREE.Vector3())) ?? []

/** Pick a different composition from the first print, accounting for sculpted hills and wandering animals. */
export function getRecommendedCaptureView(
  camera: THREE.Camera | null,
  subjects: THREE.Vector3[],
  ground: TerrainHeightSampler,
  focus?: THREE.Vector3 | null,
): CameraOverride {
  const facing = camera?.getWorldDirection(new THREE.Vector3())
  const portrait = camera instanceof THREE.PerspectiveCamera && camera.aspect < .8
  let bestScore = -Infinity
  let best: CameraOverride | undefined
  // The layout of the world supplies its frames: toward the sun across the water, the high point from its lit
  // side, the main channel, and two of the places that carry a landmark.
  for (const [index, frame] of worldLayout().scenic.entries()) {
    const position = new THREE.Vector3(...frame.pos)
    const lookAt = new THREE.Vector3(...frame.look)
    if (focus) {
      // Pull the subject just below centre. Sample the line of sight from several banks.
      lookAt.copy(focus)
      lookAt.y = Math.max(ground(focus.x, focus.z), focus.y) + 1.7
      const bearing = Math.atan2(position.x - focus.x, position.z - focus.z)
      const radius = portrait ? 26 : 20
      position.set(focus.x + radius * Math.sin(bearing), lookAt.y + 8, focus.z + radius * Math.cos(bearing))
    }
    const direction = lookAt.clone().sub(position).normalize()

    // Raise the lens and target together to clear new hills without losing the horizon.
    let lift = 0
    for (let i = 0; i <= 10; i++) {
      const t = i / 10
      const x = THREE.MathUtils.lerp(position.x, lookAt.x, t)
      const z = THREE.MathUtils.lerp(position.z, lookAt.z, t)
      const y = THREE.MathUtils.lerp(position.y, lookAt.y, t)
      const clearance = ground(x, z) + (focus ? 1 : 2) - y
      lift = Math.max(lift, focus ? clearance / Math.max(.1, 1 - t) : clearance)
    }
    position.y += lift
    if (!focus) lookAt.y += lift

    // Prefer the frame toward the sun unless the first print already has it from this bank.
    // That frame keeps the sun and the water together even in a narrow print.
    const sunset = index === 0 ? (portrait ? 1.6 : 1) : 0
    let score = sunset - lift * .6
    if (camera && facing) {
      const alignment = Math.max(0, direction.dot(facing))
      const proximity = Math.max(0, 1 - position.distanceTo(camera.position) / 32)
      score -= 3 * alignment ** 6 * proximity
    }
    for (const subject of subjects) {
      if (position.distanceToSquared(subject) < 64) score -= 2
    }
    if (!best || score > bestScore) {
      bestScore = score
      best = { position, lookAt }
    }
  }
  return best!
}
