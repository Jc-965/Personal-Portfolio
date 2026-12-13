import { Component, type ErrorInfo, type ReactNode } from 'react'

interface ErrorBoundaryProps {
  children: ReactNode
  /** Rendered in place of the children after one of them throws. Defaults to nothing. */
  fallback?: ReactNode
  /** Names the boundary in the console and in the analytics event. */
  label?: string
}

interface ErrorBoundaryState {
  hasError: boolean
}

/**
 * Contains an error thrown while rendering its subtree and shows the fallback instead. Without a boundary, one
 * failing section or canvas (a lost WebGL context, for example) would unmount the whole page.
 */
class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    const boundary = this.props.label || 'Unknown'
    console.error(`[ErrorBoundary: ${boundary}]`, error, info.componentStack)

    if (import.meta.env.PROD) {
      void import('@vercel/analytics').then(({ track }) => {
        track('client_error', { boundary, errorName: error.name })
      }).catch(() => undefined)
    }
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback ?? null
    }
    return this.props.children
  }
}

export default ErrorBoundary
