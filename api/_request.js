// The largest valid body is a short message with a star key and a session
// secret, a few hundred bytes of JSON.
const MAX_BODY_BYTES = 4096

function payloadTooLarge() {
  return Object.assign(new Error('payload_too_large'), { statusCode: 413 })
}

/**
 * Return the request's JSON body. Throws an error with statusCode 413 when a
 * string or streamed body is larger than MAX_BODY_BYTES, and a parse error when
 * it is not JSON. A body the platform has already parsed is returned as it is.
 */
export async function readJson(request) {
  if (request.body && typeof request.body === 'object') return request.body
  if (typeof request.body === 'string') {
    if (Buffer.byteLength(request.body) > MAX_BODY_BYTES) throw payloadTooLarge()
    return JSON.parse(request.body || '{}')
  }

  // Stop reading as soon as the limit is passed, so an unbounded stream is
  // never buffered.
  const chunks = []
  let total = 0
  for await (const chunk of request) {
    total += chunk.length
    if (total > MAX_BODY_BYTES) throw payloadTooLarge()
    chunks.push(Buffer.from(chunk))
  }

  const raw = Buffer.concat(chunks).toString('utf8')
  return raw ? JSON.parse(raw) : {}
}

/**
 * Accept only POST. Otherwise write a 405 response and return false.
 * `failure` holds the fields that the route's error responses always carry,
 * because each route has its own response shape.
 */
export function requirePost(request, response, failure) {
  if (request.method === 'POST') return true
  response.setHeader('Allow', 'POST')
  response.status(405).json({ ...failure, error: 'method_not_allowed' })
  return false
}

/**
 * Return the parsed request body. Otherwise write a 413 or 400 response in the
 * route's failure shape and return null.
 */
export async function readJsonBody(request, response, failure) {
  let body
  try {
    body = await readJson(request)
  } catch (error) {
    const tooLarge = error?.statusCode === 413
    response.status(tooLarge ? 413 : 400).json({
      ...failure,
      error: tooLarge ? 'payload_too_large' : 'invalid_json',
    })
    return null
  }

  // A body of `null` is valid JSON, but the handlers read fields from it.
  if (body === null) {
    response.status(400).json({ ...failure, error: 'invalid_json' })
    return null
  }
  return body
}
