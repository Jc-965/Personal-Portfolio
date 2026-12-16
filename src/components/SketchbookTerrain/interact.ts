// Things the visitor can use in Explore: a bench, the campfire, an animal, the water's edge.
//
// A system that owns something usable registers a provider. The input code asks every provider for the nearest
// thing along the visitor's view, shows its label as a prompt, and runs its action when the visitor uses it.
import type * as THREE from 'three'

/** Where the visitor stands and looks, in world units. `direction` is a unit vector. */
export interface View {
  position: THREE.Vector3
  direction: THREE.Vector3
}

/** One usable thing, as a provider reports it. */
export interface Interaction {
  /** A stable name, such as 'bench' or 'animal:3'. The prompt stays in place while the id stays the same. */
  id: string
  /** The verb phrase shown in the prompt, such as 'Sit' or 'Pet the deer'. */
  label: string
  /** Distance from the visitor in world units. The nearest interaction wins. */
  distance: number
  act: () => void
}

/** Reports the one thing this system offers from a view, or null. It runs often, so it must not allocate. */
export type InteractionProvider = (view: View) => Interaction | null

const providers = new Set<InteractionProvider>()

/** Register a provider. Returns a function that removes it. */
export function provideInteraction(provider: InteractionProvider) {
  providers.add(provider)
  return () => { providers.delete(provider) }
}

/** The nearest thing the visitor can use from this view, or null. */
export function nearestInteraction(view: View): Interaction | null {
  let best: Interaction | null = null
  for (const provider of providers) {
    const found = provider(view)
    if (found && (!best || found.distance < best.distance)) best = found
  }
  return best
}
