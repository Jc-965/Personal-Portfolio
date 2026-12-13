import useMediaQuery from '../hooks/useMediaQuery'

const FINE_POINTER_QUERY = '(hover: hover) and (pointer: fine)'
const CUSTOM_CURSOR_CLASS = 'has-custom-cursor'

/** The custom cursor replaces the native one for a mouse or trackpad on a device with no touch screen. */
export const shouldUseCustomCursor = () =>
  window.matchMedia(FINE_POINTER_QUERY).matches && navigator.maxTouchPoints === 0

/** shouldUseCustomCursor as a value that follows the pointer media query. */
export const useCustomCursor = () => useMediaQuery(FINE_POINTER_QUERY) && navigator.maxTouchPoints === 0

/** Hides the native cursor with a class and an inline style on both the root element and the body. */
export const applyNativeCursorSuppression = () => {
  const root = document.documentElement
  const body = document.body

  root.classList.add(CUSTOM_CURSOR_CLASS)
  body.classList.add(CUSTOM_CURSOR_CLASS)
  root.style.setProperty('cursor', 'none', 'important')
  body.style.setProperty('cursor', 'none', 'important')
}

export const clearNativeCursorSuppression = () => {
  const root = document.documentElement
  const body = document.body

  root.classList.remove(CUSTOM_CURSOR_CLASS)
  body.classList.remove(CUSTOM_CURSOR_CLASS)
  root.style.removeProperty('cursor')
  body.style.removeProperty('cursor')
}

/**
 * Hides the native cursor before React mounts, and hides it again each time the window regains focus or the page
 * is shown. main.tsx calls this once.
 */
export const bootstrapNativeCursorSuppression = () => {
  if (!shouldUseCustomCursor()) return

  const scheduleApply = () => {
    window.requestAnimationFrame(() => {
      applyNativeCursorSuppression()
    })
  }

  const handleVisibilityChange = () => {
    if (!document.hidden) {
      scheduleApply()
    }
  }

  applyNativeCursorSuppression()

  window.addEventListener('focus', scheduleApply, { passive: true })
  window.addEventListener('pageshow', scheduleApply, { passive: true })
  window.addEventListener('mouseenter', scheduleApply, { passive: true })
  document.addEventListener('visibilitychange', handleVisibilityChange)
}
