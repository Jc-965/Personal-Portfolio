// Request guards for the API routes: a same-origin check and a per-IP rate
// limit. The limiter counts in process memory, so each serverless instance
// counts separately and a cold start resets it. That is enough for a
// low-traffic site. Enforcing one limit across instances needs a shared store.

const RATE_LIMIT_STORE = new Map()
const MAX_TRACKED_KEYS = 5000

function sweepExpired(now) {
  for (const [key, entry] of RATE_LIMIT_STORE) {
    if (now >= entry.resetAt) RATE_LIMIT_STORE.delete(key)
  }
}

export function getClientIp(request) {
  const headers = request.headers || {}
  // Vercel sets x-real-ip at its edge, so prefer it to the x-forwarded-for
  // chain, which a client can extend.
  const realIp = headers['x-real-ip']
  if (typeof realIp === 'string' && realIp.trim()) return realIp.trim()

  const forwarded = headers['x-forwarded-for']
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim()
  }

  return request.socket?.remoteAddress || 'unknown'
}

/** Count one request against a fixed window of `windowMs` for `key`. */
export function checkRateLimit(key, { limit, windowMs }) {
  const now = Date.now()
  // Bound the store: drop expired entries first, then the oldest key.
  if (RATE_LIMIT_STORE.size >= MAX_TRACKED_KEYS && !RATE_LIMIT_STORE.has(key)) {
    sweepExpired(now)
    if (RATE_LIMIT_STORE.size >= MAX_TRACKED_KEYS) {
      const oldestKey = RATE_LIMIT_STORE.keys().next().value
      if (oldestKey) RATE_LIMIT_STORE.delete(oldestKey)
    }
  }

  const entry = RATE_LIMIT_STORE.get(key)
  if (!entry || now >= entry.resetAt) {
    RATE_LIMIT_STORE.set(key, { count: 1, resetAt: now + windowMs })
    return { allowed: true, retryAfterSec: 0 }
  }

  if (entry.count >= limit) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) }
  }

  entry.count += 1
  return { allowed: true, retryAfterSec: 0 }
}

// CORS stops another site from reading the response to a POST, but the POST
// itself still reaches the API and would write. Browsers attach an Origin
// header to such requests, so an Origin whose host differs from the request
// host is rejected. A request without an Origin (a non-browser client) passes
// this check and is left to the rate limiter.
export function isSameOriginRequest(request) {
  const headers = request.headers || {}
  const origin = headers.origin
  if (!origin) return true

  const host = headers.host
  if (!host) return false

  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}

/**
 * Apply the same-origin check and the per-IP rate limit for `route`. Returns
 * true when the handler may continue. Otherwise writes a 403 or 429 response
 * and returns false.
 */
export function guardApiRequest(request, response, { route, limit, windowMs }) {
  if (!isSameOriginRequest(request)) {
    response.status(403).json({ allowed: false, checked: false, error: 'forbidden_origin' })
    return false
  }

  const { allowed, retryAfterSec } = checkRateLimit(`${route}:${getClientIp(request)}`, { limit, windowMs })
  if (!allowed) {
    response.setHeader('Retry-After', String(retryAfterSec))
    response.status(429).json({ allowed: false, checked: false, error: 'rate_limited' })
    return false
  }

  return true
}
