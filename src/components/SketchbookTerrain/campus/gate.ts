// The door between the sketchbook and its campus world. The campus needs a map dataset and its own models, which
// load in a separate chunk the first time the campus is chosen. The rest of the sketchbook imports only this file
// and season.ts, and asks this one for the loaded campus, so the other worlds do not pay for the dataset.
import type { World } from '../worlds.ts'
import { CAMPUS } from './season.ts'

export { CAMPUS }

type CampusModule = typeof import('./index.ts')

let loaded: CampusModule | undefined
let loading: Promise<CampusModule> | undefined

/** Load the campus chunk. Repeated calls share one request, and a failed request can be tried again. */
export function loadCampus() {
  return (loading ??= import('./index.ts').then(module => (loaded = module), error => {
    loading = undefined
    throw error
  }))
}

/** The campus chunk, once it has loaded and while the given world is the campus. Undefined otherwise. */
export const campusFor = (world: World) => (world.kind === CAMPUS ? loaded : undefined)
