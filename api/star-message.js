import { FIREBASE_KEY_PATTERN } from './_constellationService.js'
import { firebaseRest } from './_firebaseRest.js'
import { readJsonBody, requirePost } from './_request.js'
import { guardApiRequest } from './_security.js'
import { isValidSessionSecret, ownsStar } from './_starIdentity.js'
import { MAX_STAR_MESSAGE_LENGTH, isAllowedStarMessage } from './_starModeration.js'

const FAILURE = { saved: false, allowed: false, checked: false }

// Moderates a message and saves it on a star the session owns.
export default async function handler(request, response) {
  if (!requirePost(request, response, FAILURE)) return
  if (!guardApiRequest(request, response, { route: 'star-message', limit: 12, windowMs: 60000 })) {
    return
  }
  const body = await readJsonBody(request, response, FAILURE)
  if (body === null) return

  const starKey = typeof body.starKey === 'string' ? body.starKey : ''
  const sessionSecret = body.sessionSecret
  const message = typeof body.message === 'string' ? body.message.trim() : ''

  if (!FIREBASE_KEY_PATTERN.test(starKey) || !isValidSessionSecret(sessionSecret)) {
    return response.status(400).json({ saved: false, allowed: false, checked: false, error: 'invalid_star' })
  }

  if (message.length > MAX_STAR_MESSAGE_LENGTH) {
    return response.status(400).json({ saved: false, allowed: false, checked: true, error: 'message_too_long' })
  }

  if (message && !isAllowedStarMessage(message)) {
    return response.status(200).json({ saved: false, allowed: false, checked: true, flagged: true })
  }

  let star
  try {
    star = await firebaseRest(`stars/${starKey}`)
  } catch (error) {
    console.error('Star message read failed:', error)
    return response.status(503).json({ saved: false, allowed: false, checked: true, error: 'firebase_unavailable' })
  }

  if (!star) {
    return response.status(404).json({ saved: false, allowed: false, checked: true, error: 'star_not_found' })
  }

  if (star.isMega || !ownsStar(star, sessionSecret)) {
    return response.status(403).json({ saved: false, allowed: false, checked: true, error: 'star_not_editable' })
  }

  try {
    // PATCH only the message. Writing the whole star back would undo any
    // position the visitor's drag wrote between the read above and this write.
    await firebaseRest(`stars/${starKey}`, {
      method: 'PATCH',
      body: JSON.stringify({ message }),
    })
  } catch (error) {
    console.error('Star message write failed:', error)
    return response.status(503).json({ saved: false, allowed: false, checked: true, error: 'firebase_unavailable' })
  }

  return response.status(200).json({ saved: true, allowed: true, checked: true, flagged: false })
}
