import useMediaQuery from './useMediaQuery'

/** True when the primary pointer is coarse or cannot hover, or the device has a touch screen. */
export default function useTouchDevice() {
  return useMediaQuery('(hover: none), (pointer: coarse)') || navigator.maxTouchPoints > 0
}
