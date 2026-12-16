import { bakedBuffers } from '../worldBake.ts'
import { bakeCampus } from './bake.ts'

// The dataset arrives with the request. Importing it here would give the worker a second copy of it.
self.onmessage = event => {
  const baked = bakeCampus(event.data.world, event.data.data)
  self.postMessage(baked, { transfer: bakedBuffers(baked) })
}
