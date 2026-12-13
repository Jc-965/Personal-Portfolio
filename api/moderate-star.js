import { readJsonBody, requirePost } from './_request.js'
import { guardApiRequest } from './_security.js'
import { MAX_STAR_MESSAGE_LENGTH, isAllowedStarMessage } from './_starModeration.js'

const FAILURE = { allowed: false, checked: false }

// Checks a message without saving it. The client calls this for a message it
// can only keep locally. /api/star-message runs the same check before it
// stores a message.
export default async function handler(request, response) {
  if (!requirePost(request, response, FAILURE)) return
  if (!guardApiRequest(request, response, { route: 'moderate-star', limit: 30, windowMs: 60000 })) {
    return
  }
  const body = await readJsonBody(request, response, FAILURE)
  if (body === null) return

  const message = typeof body.message === 'string' ? body.message.trim() : ''
  if (!message) {
    return response.status(200).json({ allowed: true, checked: true })
  }

  if (message.length > MAX_STAR_MESSAGE_LENGTH) {
    return response.status(400).json({ allowed: false, checked: true, error: 'message_too_long' })
  }

  const flagged = !isAllowedStarMessage(message)

  return response.status(200).json({
    allowed: !flagged,
    checked: true,
    flagged,
  })
}
