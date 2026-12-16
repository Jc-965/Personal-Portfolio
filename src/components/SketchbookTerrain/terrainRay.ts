import type { Ray, Vector3 } from 'three'
import { TERRAIN_HALF_SIZE } from './terrainField.ts'
import type { TerrainHeightSampler } from './sketchbookCamera.ts'

// Intersect the visible, edited landscape. Testing the plane's triangles instead walks the entire
// mesh and returns the undisturbed y=0 plane, even when the pointer is over a high ridge.
export function hitTerrain(ray: Ray, heightAt: TerrainHeightSampler, hit: Vector3, roofAt?: TerrainHeightSampler) {
  const step = .55
  let above = false
  for (let t = 0; t < 330; t += step) {
    ray.at(t, hit)
    if (Math.abs(hit.x) > TERRAIN_HALF_SIZE || Math.abs(hit.z) > TERRAIN_HALF_SIZE) {
      above = false
      continue
    }
    if (roofAt && hit.y <= roofAt(hit.x, hit.z)) return false
    if (hit.y > heightAt(hit.x, hit.z)) {
      above = true
      continue
    }
    if (!above) continue
    let lo = t - step
    let hi = t
    for (let i = 0; i < 6; i++) {
      const mid = (lo + hi) / 2
      ray.at(mid, hit)
      if (hit.y > heightAt(hit.x, hit.z)) lo = mid
      else hi = mid
    }
    ray.at(hi, hit)
    return true
  }
  return false
}
