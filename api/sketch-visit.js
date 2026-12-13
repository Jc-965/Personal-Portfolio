import { firebaseRest } from './_firebaseRest.js'
import { requirePost } from './_request.js'
import { guardApiRequest } from './_security.js'

// Counts a visit to the hidden sketchbook and returns the new total.
export default async function handler(request, response) {
  if (!requirePost(request, response, { ok: false })) return
  if (!guardApiRequest(request, response, { route: 'sketch-visit', limit: 10, windowMs: 60000 })) return

  try {
    await firebaseRest('metadata/sketchVisitors', {
      method: 'PUT',
      body: JSON.stringify({ '.sv': { increment: 1 } }),
    })
    const count = await firebaseRest('metadata/sketchVisitors')
    return response.status(200).json({ ok: true, count: Number(count) || 1 })
  } catch (error) {
    console.error('Sketch visitor count failed:', error)
    return response.status(503).json({ ok: false, error: 'firebase_unavailable' })
  }
}
