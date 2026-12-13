import { storageGet, storageSet } from '../../utils/safeStorage'
import { createId, parseCachedStars, parseFiniteNumber, type Star } from './star'

// localStorage keys. Renaming one discards what a returning visitor has stored.
const STARS_KEY = 'constellation-stars'
const TOTAL_KEY = 'constellation-totalStarsEver'
const MERGE_COUNT_KEY = 'constellation-mergeCount'
const SESSION_KEY = 'constellation-session'

function readNumber(key: string): number | null {
  const saved = storageGet(key)
  return saved == null ? null : parseFiniteNumber(saved)
}

/** The sky as last seen, shown until live data arrives and whenever it cannot. */
export function readCachedStars(): Star[] {
  return parseCachedStars(storageGet(STARS_KEY))
}

export function writeCachedStars(stars: Star[]): void {
  storageSet(STARS_KEY, JSON.stringify(stars))
}

export function readCachedTotal(): number | null {
  return readNumber(TOTAL_KEY)
}

export function writeCachedTotal(total: number): void {
  storageSet(TOTAL_KEY, String(total))
}

export function readCachedMergeCount(): number | null {
  return readNumber(MERGE_COUNT_KEY)
}

export function writeCachedMergeCount(count: number): void {
  storageSet(MERGE_COUNT_KEY, String(count))
}

let sessionSecret: string | null = null

/**
 * The secret that proves this browser owns its stars. The API stores only its
 * SHA-256 hash on a star and compares hashes before every edit. It is held in
 * memory as well, so the page keeps one secret when storage is unavailable.
 */
export function getSessionSecret(): string {
  if (sessionSecret) return sessionSecret
  sessionSecret = storageGet(SESSION_KEY)
  if (!sessionSecret) {
    sessionSecret = createId()
    storageSet(SESSION_KEY, sessionSecret)
  }
  return sessionSecret
}
