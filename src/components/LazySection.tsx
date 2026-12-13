import { Suspense, useEffect, useRef, useState, type ComponentType } from 'react'

interface LazySectionProps {
  id: string
  className: string
  component: ComponentType
  /** IntersectionObserver rootMargin: how far from the viewport the content mounts. */
  margin: string
  /** Mount on the first render, as a direct load of a page inside this section needs. */
  eager?: boolean
  /**
   * Mount immediately for crawler user agents. False keeps the viewport gate
   * for sections with nothing to index, such as the live constellation.
   */
  crawlerEager?: boolean
}

const sectionPlaceholder = <div className="section__placeholder" aria-hidden="true" />

// Search crawlers render the page at a fixed tall viewport without scrolling,
// so a section gated on IntersectionObserver can remain a placeholder in the
// indexed HTML. Crawler user agents mount every section at first render.
const isCrawler = /bot|crawl|spider|slurp|bingpreview/i.test(navigator.userAgent)

/**
 * A page section that shows a placeholder until it nears the viewport and then mounts `component`. The section
 * element and its id are in the page from the first render, so anchor links and the navbar always have a target.
 */
export default function LazySection({
  id,
  className,
  component: Component,
  margin,
  crawlerEager = true,
  eager = false,
}: LazySectionProps) {
  const ref = useRef<HTMLElement>(null)
  const [inView, setInView] = useState(() => eager || (crawlerEager && isCrawler))

  useEffect(() => {
    if (inView || !ref.current) return

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return
        setInView(true)
        observer.disconnect()
      },
      { rootMargin: margin },
    )
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [inView, margin])

  return (
    <section id={id} className={className} ref={ref}>
      {inView ? (
        <Suspense fallback={sectionPlaceholder}>
          <Component />
        </Suspense>
      ) : (
        sectionPlaceholder
      )}
    </section>
  )
}
