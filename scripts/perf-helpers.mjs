// Playwright helpers shared by the measurement scripts (npm run perf:*).

/**
 * Answer every /api/ request with an empty JSON object, so a measurement never
 * writes visitor data and never waits on the network.
 */
export function stubApi(context) {
  return context.route('**/api/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }))
}

/**
 * Scroll a pinned section to a point on its scroll track. At 0 the section's
 * top meets the top of the viewport, and at 1 its bottom meets the bottom.
 */
export function scrollThrough(section, progress = 0) {
  return section.evaluate((el, at) => window.scrollTo({
    top: el.getBoundingClientRect().top + window.scrollY + (el.clientHeight - innerHeight) * at,
    behavior: 'instant',
  }), progress)
}

/** Wait until a project stage draws with WebGL, which it marks with the is-gl class. */
export function waitForStageGl(page, selector, timeout) {
  return page.waitForFunction((target) => document.querySelector(target)?.classList.contains('is-gl'), selector, { timeout })
}

/** The page's WebGL renderer string, which shows whether a run reached the hardware GPU. */
export function gpuRenderer(page) {
  return page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2')
    const debug = gl?.getExtension('WEBGL_debug_renderer_info')
    const name = debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : 'unknown'
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    return name
  })
}

/** The value at quantile `q` of an ascending array, or 0 for an empty array. */
export function quantile(sorted, q) {
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0
}
