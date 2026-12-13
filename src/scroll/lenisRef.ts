import type Lenis from 'lenis'

/**
 * The Lenis instance while smooth scrolling is running, otherwise null. The
 * type-only import keeps Lenis out of any bundle that reads this. Code that
 * moves the page must go through Lenis while it is active, because Lenis
 * writes its own eased position over a native scroll that is in progress.
 */
export const lenisRef: { current: Lenis | null } = { current: null }
