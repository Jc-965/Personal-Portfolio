import { useRef } from 'react'
import { m, useInView } from 'framer-motion'
import portfolio from '../content/portfolio.json'
import Teardown from './teardown/Teardown'
import Chapter from './chapter/Chapter'
import { CHAPTERS } from '../content/chapters'
import { TEARDOWNS } from '../content/teardown'

/**
 * The Projects section. Projects appear in portfolio.json order, and each one is told by its teardown (TEARDOWNS)
 * or its chapter (CHAPTERS). The section links to no case-study page.
 */
export default function Projects() {
  const headerRef = useRef(null)
  const headerInView = useInView(headerRef, { once: true, margin: '-50px' })

  return (
    <>
      <m.header
        ref={headerRef}
        className="section__header"
        initial={{ opacity: 0, y: 20 }}
        animate={headerInView ? { opacity: 1, y: 0 } : {}}
        transition={{ duration: 0.35 }}
      >
        <p className="section__eyebrow">
          <span className="section__eyebrow-icon">&#9670;</span>
          Projects
        </p>
        <h2>Building software that solves meaningful problems</h2>
      </m.header>

      <div className="projects__scenes">
        {portfolio.projects.map(({ id }) => {
          const teardown = TEARDOWNS[id]
          if (teardown) return <Teardown key={id} story={teardown} />
          const chapter = CHAPTERS[id]
          return chapter ? <Chapter key={id} story={chapter} /> : null
        })}
      </div>
    </>
  )
}
