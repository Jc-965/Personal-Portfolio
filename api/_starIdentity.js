import crypto from 'node:crypto'

// The browser generates the secret as a UUID of 36 characters, or as 32 hex
// characters where crypto.randomUUID is missing.
const MAX_SESSION_SECRET_LENGTH = 36

export function isValidSessionSecret(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_SESSION_SECRET_LENGTH
}

export function hashSessionSecret(sessionSecret) {
  return crypto.createHash('sha256').update(sessionSecret).digest('hex')
}

/**
 * Whether the session secret is the one that created the star. A star stores
 * only the secret's SHA-256 hash, so reading the public star record does not
 * reveal what is needed to edit it.
 */
export function ownsStar(star, sessionSecret) {
  if (!star || !isValidSessionSecret(sessionSecret)) return false
  if (typeof star.sessionHash !== 'string' || !star.sessionHash) return false

  const expected = Buffer.from(star.sessionHash)
  const actual = Buffer.from(hashSessionSecret(sessionSecret))
  // timingSafeEqual throws when the lengths differ.
  return expected.length === actual.length && crypto.timingSafeEqual(actual, expected)
}
