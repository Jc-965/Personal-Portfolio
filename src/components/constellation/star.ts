/** A star after normalizeStar, as the sky keeps and draws it. */
export interface Star {
  /** Position as a fraction of the sky's width and height, from 0 to 1. */
  x: number
  y: number
  color: string
  message: string
  timestamp: number
  /** Database key. The optimistic star has none until the server assigns it. */
  key?: string
  /** Id of the page visit that placed the star. */
  visitId?: string
  isMega?: boolean
  /** How many stars a mega star replaced. */
  mergedCount?: number
  /**
   * Anonymous-auth uid recorded at creation. When it matches this browser's
   * uid, position updates go straight to Firebase instead of through the API.
   */
  ownerUid?: string
}

export type EditableStarPatch = Partial<Pick<Star, 'x' | 'y' | 'color' | 'message'>>

// The server performs the merge. These mirror api/_constellationMerge.js for
// the intro text and the fallback merge count.
export const MERGE_THRESHOLD = 250
export const MEGA_STAR_COUNT = 10

/**
 * The colours a visitor can pick. The API accepts only these
 * (ALLOWED_COLORS in api/_constellationService.js).
 */
export const STAR_COLORS = [
  { value: '#00ffff', label: 'Cyan' },
  { value: '#ff00ff', label: 'Magenta' },
  { value: '#00ff41', label: 'Green' },
  { value: '#ffcc00', label: 'Yellow' },
  { value: '#ff3366', label: 'Red' },
]

const FALLBACK_COLOR = '#00ffff'
// Fraction of the sky kept clear at each edge when placing a new star.
const VISIT_STAR_MARGIN = 0.08
const SPAWN_CANDIDATES = 14

type RandomSource = Pick<Crypto, 'getRandomValues'> & Partial<Pick<Crypto, 'randomUUID'>>

/**
 * A random id for the visit and the session secret: a UUID, or 128 random bits
 * as hex where randomUUID is missing (older browsers and insecure contexts).
 * Both forms fit the API's limits on these fields.
 */
export function createId(random: RandomSource = globalThis.crypto): string {
  if (typeof random.randomUUID === 'function') return random.randomUUID()
  const bytes = random.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

/** Identifies the star this page load placed, before and after it has a database key. */
export const PAGE_VISIT_ID = createId()

export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

export function parseFiniteNumber(value: unknown): number | null {
  const numberValue = Number(value)
  return Number.isFinite(numberValue) ? numberValue : null
}

/**
 * Validate a star from the database or the local cache. Returns null when the
 * record has no usable position. A missing colour falls back to the default,
 * because an invalid colour string makes the canvas gradient throw.
 */
export function normalizeStar(key: string | undefined, raw: unknown): Star | null {
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Partial<Star>
  const x = parseFiniteNumber(value.x)
  const y = parseFiniteNumber(value.y)
  if (x == null || y == null) return null

  const mergedCount = parseFiniteNumber(value.mergedCount)
  const star: Star = {
    x: clamp01(x),
    y: clamp01(y),
    color: typeof value.color === 'string' && value.color ? value.color : FALLBACK_COLOR,
    message: typeof value.message === 'string' ? value.message : '',
    timestamp: parseFiniteNumber(value.timestamp) ?? 0,
    isMega: value.isMega === true,
  }
  if (key) star.key = key
  else if (typeof value.key === 'string') star.key = value.key
  if (typeof value.visitId === 'string') star.visitId = value.visitId
  if (mergedCount != null) star.mergedCount = mergedCount
  if (typeof value.ownerUid === 'string') star.ownerUid = value.ownerUid
  return star
}

/** Parse the cached star list from localStorage, dropping entries that fail validation. */
export function parseCachedStars(saved: string | null): Star[] {
  if (!saved) return []
  try {
    const parsed = JSON.parse(saved) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .map(entry => normalizeStar(undefined, entry))
      .filter((star): star is Star => star !== null)
  } catch {
    return []
  }
}

/**
 * Key for a star's entries in the animation maps. The optimistic visit star
 * has no database key, so it uses the page's visit id until the server assigns
 * one (see migrateMotionIdentity).
 */
export function getMotionKey(star: Star): string | null {
  if (star.key) return star.key
  return star.visitId === PAGE_VISIT_ID ? PAGE_VISIT_ID : null
}

export function isVisitStar(star: Star, visitStar: Star | null): boolean {
  if (!visitStar) return false
  if (visitStar.key != null && star.key != null) return star.key === visitStar.key
  return star === visitStar
}

/**
 * Find this page's star in a list: by the hint's key, then by the hint's
 * identity, then the newest star carrying this page's visit id.
 */
export function getVisitStar(stars: Star[], visitStarHint: Star | null = null): Star | null {
  if (visitStarHint?.key) {
    const byKey = stars.find(star => star.key === visitStarHint.key)
    if (byKey) return byKey
  }
  if (visitStarHint && stars.includes(visitStarHint)) return visitStarHint

  const visitMatches = stars.filter(star => star.visitId === PAGE_VISIT_ID)
  if (visitMatches.length === 0) return null
  return visitMatches.reduce((latest, star) =>
    star.timestamp >= latest.timestamp ? star : latest
  )
}

/** How many placed stars a star stands for: a mega star counts everything merged into it. */
export function getStarTotalWeight(star: Star): number {
  return star.isMega ? Math.max(1, star.mergedCount || 1) : 1
}

// Estimate used until the metadata node reports the real merge count.
export function getFallbackMergeCount(stars: Star[], totalCount: number): number {
  return stars.some(star => star.isMega)
    ? Math.max(1, Math.floor(totalCount / MERGE_THRESHOLD))
    : 0
}

// The metadata counter is authoritative, but the local count runs ahead of it
// while the visitor's own star is still being created.
export function getDisplayedTotal(derivedTotal: number, metadataTotal: number | null): number {
  return metadataTotal == null ? derivedTotal : Math.max(metadataTotal, derivedTotal)
}

/**
 * Merge local edits the server has not echoed yet into its copy of the
 * visitor's star. Without this, a drag snaps backwards each time the echo of
 * an older write arrives. Returns the star to show and the edits still pending.
 */
export function reconcilePendingPatch(
  incoming: Star,
  pending: EditableStarPatch,
): { star: Star; unresolved: EditableStarPatch } {
  const unresolved: EditableStarPatch = {}
  const keepIfUnconfirmed = <K extends keyof EditableStarPatch>(field: K) => {
    const value = pending[field]
    if (value !== undefined && value !== incoming[field]) unresolved[field] = value
  }
  keepIfUnconfirmed('x')
  keepIfUnconfirmed('y')
  keepIfUnconfirmed('color')
  keepIfUnconfirmed('message')
  return { star: { ...incoming, ...unresolved }, unresolved }
}

function randomStarCoordinate(random: () => number): number {
  return VISIT_STAR_MARGIN + random() * (1 - VISIT_STAR_MARGIN * 2)
}

/**
 * Pick a spawn point away from existing stars: sample random candidates and
 * keep the one whose nearest star is furthest away.
 */
export function findOpenSpawnPoint(
  stars: Star[],
  random: () => number = Math.random,
): { x: number; y: number } {
  let best = { x: randomStarCoordinate(random), y: randomStarCoordinate(random) }
  if (stars.length === 0) return best

  let bestDistance = -1
  for (let i = 0; i < SPAWN_CANDIDATES; i++) {
    const candidate = i === 0
      ? best
      : { x: randomStarCoordinate(random), y: randomStarCoordinate(random) }
    let minDistance = Infinity
    for (const star of stars) {
      const distance = Math.hypot(star.x - candidate.x, star.y - candidate.y)
      if (distance < minDistance) minDistance = distance
    }
    if (minDistance > bestDistance) {
      bestDistance = minDistance
      best = candidate
    }
  }
  return best
}
