import { useCallback, useMemo, useSyncExternalStore } from 'react'

/** Whether the CSS media query `query` matches. The component re-renders when the answer changes. */
export default function useMediaQuery(query: string): boolean {
  const list = useMemo(() => window.matchMedia(query), [query])
  const subscribe = useCallback((onChange: () => void) => {
    list.addEventListener('change', onChange)
    return () => list.removeEventListener('change', onChange)
  }, [list])
  return useSyncExternalStore(subscribe, () => list.matches)
}
