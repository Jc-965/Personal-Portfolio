import { bakeWorld, bakedBuffers } from './worldBake.ts'

self.onmessage = event => {
  const baked = bakeWorld(event.data)
  self.postMessage(baked, { transfer: bakedBuffers(baked) })
}
