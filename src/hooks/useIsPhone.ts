import useMediaQuery from './useMediaQuery'

/** True while the viewport is at most 640px wide. */
export default function useIsPhone() {
  return useMediaQuery('(max-width: 640px)')
}
