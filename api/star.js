import {
  createConstellationStar,
  FIREBASE_KEY_PATTERN,
  isValidCoordinate,
  isValidStarColor,
  updateConstellationStar,
} from './_constellationService.js'
import { readJsonBody, requirePost } from './_request.js'
import { guardApiRequest } from './_security.js'
import { isValidSessionSecret } from './_starIdentity.js'

const FAILURE = { ok: false }
const VISIT_ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/
const OWNER_UID_PATTERN = /^[A-Za-z0-9_-]{6,128}$/

// Requests per minute for one IP address. A drag can send about 12 position
// updates a second.
function rateLimitFor(action) {
  if (action === 'update') return { route: 'star-update', limit: 900 }
  if (action === 'create') return { route: 'star-create', limit: 20 }
  return { route: 'star-invalid', limit: 40 }
}

function invalid(response, error = 'invalid_star') {
  return response.status(400).json({ ok: false, error })
}

async function createStar(body, response) {
  const visitId = typeof body.visitId === 'string' ? body.visitId : ''
  if (
    !isValidCoordinate(body.x) ||
    !isValidCoordinate(body.y) ||
    !isValidStarColor(body.color) ||
    !VISIT_ID_PATTERN.test(visitId)
  ) {
    return invalid(response)
  }

  // The anonymous-auth uid enables direct position writes. It is optional: a
  // missing or malformed uid is dropped and the visitor's position updates go
  // through this API, so it never fails the creation.
  const ownerUid = typeof body.ownerUid === 'string' && OWNER_UID_PATTERN.test(body.ownerUid)
    ? body.ownerUid
    : undefined

  const result = await createConstellationStar({
    sessionSecret: body.sessionSecret,
    x: body.x,
    y: body.y,
    color: body.color,
    visitId,
    ownerUid,
  })
  return response.status(200).json({ ok: true, starKey: result.key, star: result.star })
}

async function updateStar(body, response) {
  const starKey = typeof body.starKey === 'string' ? body.starKey : ''
  const rawPatch = body.patch && typeof body.patch === 'object' ? body.patch : null
  if (!FIREBASE_KEY_PATTERN.test(starKey) || !rawPatch) return invalid(response)

  // Copy only the editable fields. A position needs both coordinates.
  const patch = {}
  if ('x' in rawPatch || 'y' in rawPatch) {
    if (!isValidCoordinate(rawPatch.x) || !isValidCoordinate(rawPatch.y)) return invalid(response)
    patch.x = rawPatch.x
    patch.y = rawPatch.y
  }
  if ('color' in rawPatch) {
    if (!isValidStarColor(rawPatch.color)) return invalid(response)
    patch.color = rawPatch.color.toLowerCase()
  }
  if (Object.keys(patch).length === 0) return invalid(response, 'empty_patch')

  const result = await updateConstellationStar({ starKey, sessionSecret: body.sessionSecret, patch })
  if (result.status === 'not_found') return response.status(404).json({ ok: false, error: 'star_not_found' })
  if (result.status === 'forbidden') return response.status(403).json({ ok: false, error: 'star_not_editable' })
  if (result.status === 'conflict') return response.status(409).json({ ok: false, error: 'star_changed' })
  return response.status(200).json({ ok: true })
}

// Creates the visitor's star, and applies position and colour edits to a star
// the session owns. Messages go through /api/star-message.
export default async function handler(request, response) {
  if (!requirePost(request, response, FAILURE)) return
  // The rate limit depends on the action, so the body is read before the guard.
  const body = await readJsonBody(request, response, FAILURE)
  if (body === null) return
  if (!guardApiRequest(request, response, { ...rateLimitFor(body.action), windowMs: 60000 })) return

  if (!isValidSessionSecret(body.sessionSecret)) return invalid(response)

  try {
    if (body.action === 'create') return await createStar(body, response)
    if (body.action === 'update') return await updateStar(body, response)
    return invalid(response, 'invalid_action')
  } catch (error) {
    console.error('Constellation star operation failed:', error)
    return response.status(503).json({ ok: false, error: 'firebase_unavailable' })
  }
}
