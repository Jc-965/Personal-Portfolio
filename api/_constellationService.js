import crypto from 'node:crypto'
import {
  firebaseConditionalPut,
  firebaseRest,
  firebaseRestWithEtag,
} from './_firebaseRest.js'
import {
  calculateMegaStarsFromBatch,
  MERGE_THRESHOLD,
} from './_constellationMerge.js'
import { hashSessionSecret, ownsStar } from './_starIdentity.js'

// A merge lock older than this is treated as abandoned.
const MERGE_LOCK_TIMEOUT_MS = 30000
const ALLOWED_COLORS = new Set(['#00ffff', '#ff00ff', '#00ff41', '#ffcc00', '#ff3366'])

// Star keys become part of a database path, so they are limited to characters
// that cannot add a path segment.
export const FIREBASE_KEY_PATTERN = /^[A-Za-z0-9_-]{1,160}$/

function createDatabaseKey() {
  return crypto.randomBytes(18).toString('base64url')
}

export function isValidCoordinate(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
}

export function isValidStarColor(value) {
  return typeof value === 'string' && ALLOWED_COLORS.has(value.toLowerCase())
}

const countRegularStars = (stars) => stars.filter(star => !star.isMega).length

// The lock is a database record written with an ETag condition, so only one
// of several concurrent requests can claim it.
async function claimMergeLock() {
  const now = Date.now()
  const token = crypto.randomUUID()
  const { data, etag } = await firebaseRestWithEtag('metadata/mergeLock')
  if (data && typeof data.claimedAt === 'number' && now - data.claimedAt < MERGE_LOCK_TIMEOUT_MS) {
    return null
  }

  const claimed = await firebaseConditionalPut('metadata/mergeLock', { token, claimedAt: now }, etag)
  return claimed ? token : null
}

async function releaseMergeLock(token) {
  try {
    const { data, etag } = await firebaseRestWithEtag('metadata/mergeLock')
    if (data?.token === token) {
      await firebaseConditionalPut('metadata/mergeLock', null, etag)
    }
  } catch {
    // The lock expires on its own, so a failed release is not an error.
  }
}

/**
 * Merge the sky into mega stars when it holds MERGE_THRESHOLD regular stars.
 * Returns 'merged', 'not_needed', or 'busy' when another request holds the lock.
 */
async function mergeConstellationIfNeeded() {
  const initialStars = await firebaseRest('stars')
  if (countRegularStars(initialStars ? Object.values(initialStars) : []) < MERGE_THRESHOLD) {
    return 'not_needed'
  }

  const token = await claimMergeLock()
  if (!token) return 'busy'

  let cleared = false
  try {
    // Read again under the lock: another request may have merged since the
    // first read.
    const data = await firebaseRest('stars')
    const freshStars = data
      ? Object.entries(data).map(([key, star]) => ({ ...star, key }))
      : []
    if (countRegularStars(freshStars) < MERGE_THRESHOLD) return 'not_needed'

    const megaStars = calculateMegaStarsFromBatch(freshStars)
    if (megaStars.length === 0) return 'not_needed'

    // One multi-path update removes the merged stars, adds the mega stars,
    // counts the merge, and releases the lock. Only the keys read above are
    // removed, so a star created in the meantime survives.
    const updates = {}
    freshStars.forEach(star => { updates[`stars/${star.key}`] = null })
    megaStars.forEach(star => {
      updates[`stars/${createDatabaseKey()}`] = {
        ...star,
        sessionHash: hashSessionSecret(token),
      }
    })
    updates['metadata/mergeCount'] = { '.sv': { increment: 1 } }
    updates['metadata/mergeLock'] = null

    await firebaseRest('', { method: 'PATCH', body: JSON.stringify(updates) })
    cleared = true
    return 'merged'
  } finally {
    if (!cleared) await releaseMergeLock(token)
  }
}

export async function createConstellationStar({ sessionSecret, x, y, color, visitId, ownerUid }) {
  // Merge a full sky before adding the star, so the star returned to the
  // visitor is not removed by that merge straight away.
  let mergeStatus = 'busy'
  for (const delayMs of [0, 100, 250, 500]) {
    if (delayMs) await new Promise(resolve => setTimeout(resolve, delayMs))
    mergeStatus = await mergeConstellationIfNeeded()
    if (mergeStatus !== 'busy') break
  }
  if (mergeStatus === 'busy') throw new Error('constellation_merge_busy')

  const key = createDatabaseKey()
  const star = {
    x,
    y,
    color: color.toLowerCase(),
    message: '',
    timestamp: Date.now(),
    sessionHash: hashSessionSecret(sessionSecret),
    visitId,
  }
  // Set once here. No client can write this field, and the database rules
  // compare it with auth.uid to allow direct x and y writes while dragging.
  if (ownerUid) star.ownerUid = ownerUid

  await firebaseRest('', {
    method: 'PATCH',
    body: JSON.stringify({
      [`stars/${key}`]: star,
      'metadata/totalStarsEver': { '.sv': { increment: 1 } },
    }),
  })
  return { key, star }
}

function isPositionOnlyPatch(patch) {
  const keys = Object.keys(patch)
  return keys.length > 0 && keys.every(key => key === 'x' || key === 'y')
}

/**
 * Apply a validated patch to a star the session owns. Resolves to a status of
 * 'updated', 'not_found', 'forbidden', or 'conflict'.
 */
export async function updateConstellationStar({ starKey, sessionSecret, patch }) {
  // A drag sends positions several times a second, so this path checks
  // ownership and then PATCHes only x and y. The PATCH cannot overwrite a
  // colour or message edit made at the same time, and it never needs a retry.
  if (isPositionOnlyPatch(patch)) {
    const star = await firebaseRest(`stars/${starKey}`)
    if (!star) return { status: 'not_found' }
    if (star.isMega || !ownsStar(star, sessionSecret)) return { status: 'forbidden' }

    await firebaseRest(`stars/${starKey}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    })
    return { status: 'updated' }
  }

  // Other edits rewrite the star under an ETag condition. Retry when a
  // position write lands between the read and the write.
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data: star, etag } = await firebaseRestWithEtag(`stars/${starKey}`)
    if (!star) return { status: 'not_found' }
    if (star.isMega || !ownsStar(star, sessionSecret)) return { status: 'forbidden' }

    const updated = await firebaseConditionalPut(`stars/${starKey}`, { ...star, ...patch }, etag)
    if (updated) return { status: 'updated' }
  }

  return { status: 'conflict' }
}
