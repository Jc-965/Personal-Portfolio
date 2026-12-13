import { getStarTotalWeight, type Star } from './star.ts'

/**
 * The stars in the sky, with the bookkeeping that keeps realtime updates cheap:
 * a key index, so a remote move replaces one entry in place, and running counts,
 * so the statistics never rescan the list.
 */
export interface StarStore {
  stars: Star[]
  /** Database key to position in `stars`. */
  indexByKey: Map<string, number>
  /** Stars that have not been merged. */
  regularCount: number
  /** Every star placed so far: regular stars plus each mega star's merged count. */
  totalCount: number
  /** Set when a change may have altered the list of messages. The reader clears it. */
  messagesDirty: boolean
}

export function createStarStore(): StarStore {
  return { stars: [], indexByKey: new Map(), regularCount: 0, totalCount: 0, messagesDirty: true }
}

function reindex(store: StarStore): void {
  store.indexByKey.clear()
  store.stars.forEach((star, position) => {
    if (star.key) store.indexByKey.set(star.key, position)
  })
}

function applyCountDelta(store: StarStore, star: Star, sign: 1 | -1): void {
  if (star.isMega) {
    store.totalCount = Math.max(0, store.totalCount + sign * getStarTotalWeight(star))
    return
  }
  store.regularCount = Math.max(0, store.regularCount + sign)
  store.totalCount = Math.max(0, store.totalCount + sign)
}

export function replaceStarList(store: StarStore, list: Star[]): void {
  store.stars = list
  reindex(store)
  let regular = 0
  let total = 0
  list.forEach(star => {
    if (!star.isMega) regular++
    total += getStarTotalWeight(star)
  })
  store.regularCount = regular
  store.totalCount = total
  store.messagesDirty = true
}

export function insertStar(store: StarStore, star: Star): void {
  if (star.key) store.indexByKey.set(star.key, store.stars.length)
  store.stars.push(star)
  applyCountDelta(store, star, 1)
  if (star.message) store.messagesDirty = true
}

/** Replace the star at `position` and return the one it replaced. */
export function replaceStarAt(store: StarStore, position: number, star: Star): Star | null {
  const previous = store.stars[position]
  if (!previous) return null
  store.stars[position] = star
  if (star.key) store.indexByKey.set(star.key, position)
  applyCountDelta(store, previous, -1)
  applyCountDelta(store, star, 1)
  if (
    previous.message !== star.message ||
    previous.isMega !== star.isMega ||
    previous.mergedCount !== star.mergedCount
  ) {
    store.messagesDirty = true
  }
  return previous
}

export function removeStarAt(store: StarStore, position: number): Star | null {
  const [removed] = store.stars.splice(position, 1)
  reindex(store)
  if (!removed) return null
  applyCountDelta(store, removed, -1)
  if (removed.message) store.messagesDirty = true
  return removed
}

/** Position of a star by key, or by identity for a star that has no key yet. */
export function findStarPosition(store: StarStore, star: Star): number {
  if (star.key) {
    const position = store.indexByKey.get(star.key)
    if (position !== undefined) return position
  }
  return store.stars.indexOf(star)
}
