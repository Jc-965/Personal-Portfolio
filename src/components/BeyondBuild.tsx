import { useRef } from 'react'
import { m, useInView } from 'framer-motion'
import { Smartphone, Compass, Music } from 'lucide-react'
import useCardTilt from '../hooks/useCardTilt'

interface LifeStat {
  label: string
  value: string
}

interface LifeItem {
  id: string
  icon: React.ReactNode
  title: string
  subtitle: string
  accent: string
  stats: LifeStat[]
  bullets: string[]
}

const items: LifeItem[] = [
  {
    id: 'arcadia',
    icon: <Smartphone size={18} />,
    title: 'Arcadia App Development',
    subtitle: 'Developer & Treasurer',
    accent: '#3aa39b',
    stats: [
      { label: 'STUDENT USERS', value: '2K+' },
      { label: 'EVENTS', value: '50+' },
    ],
    bullets: [
      'Worked with school administrators to design app features for students and faculty.',
      'Managed the club’s finances and outreach as treasurer.',
    ],
  },
  {
    id: 'eagle',
    icon: <Compass size={18} />,
    title: 'Eagle Scout',
    subtitle: 'Boy Scouts of America',
    accent: '#b38e5d',
    stats: [
      { label: 'PROJECT HOURS', value: '200+' },
      { label: 'VOLUNTEERS', value: '15' },
    ],
    bullets: [
      'Led a 200+ hour service project to build wooden signs and a large outdoor banner for a local elementary school.',
      'Coordinated 15 volunteers and managed project logistics.',
      'Mentored younger Scouts in the troop.',
    ],
  },
  {
    id: 'clarinet',
    icon: <Music size={18} />,
    title: 'Clarinetist',
    subtitle: 'Soloist & Performer',
    accent: '#9c7fae',
    stats: [
      { label: 'YEARS', value: '4' },
      { label: 'REHEARSAL HRS / YR', value: '200+' },
    ],
    bullets: [
      'Perform with Carnegie Mellon’s All-University Orchestra.',
      'Selected for the California All-State Honor Band and performed as a soloist in high school.',
      'Performed with the Pasadena Symphony and Pops.',
    ],
  },
]

/** Resting rotation in degrees and vertical offset in px for each card, so the row looks scattered. */
const poses = [
  { rot: -1.6, dy: 0 },
  { rot: 1.1, dy: 46 },
  { rot: -0.6, dy: 18 },
]

function LifeCard({ item, index }: { item: LifeItem; index: number }) {
  const ref = useRef(null)
  const inView = useInView(ref, { once: true, margin: '-60px' })
  const { ref: tiltRef, tiltProps } = useCardTilt({ max: 7, perspective: 1100 })
  const pose = poses[index % poses.length]

  return (
    <m.div
      ref={ref}
      className="life-card-wrap"
      initial={{ opacity: 0, y: 30 }}
      animate={inView ? { opacity: 1, y: 0 } : {}}
      transition={{ duration: 0.55, delay: index * 0.1, ease: [0.22, 1, 0.36, 1] }}
    >
      <div
        className="life-card-pose"
        style={{ '--pose-rot': `${pose.rot}deg`, '--pose-dy': `${pose.dy}px` } as React.CSSProperties}
      >
        <article
          ref={tiltRef}
          {...tiltProps}
          className="life-card"
          data-cursor
          style={{ '--life-accent': item.accent } as React.CSSProperties}
        >
          <span className="life-card__corner life-card__corner--tl" aria-hidden="true" />
          <span className="life-card__corner life-card__corner--tr" aria-hidden="true" />
          <span className="life-card__corner life-card__corner--bl" aria-hidden="true" />
          <span className="life-card__corner life-card__corner--br" aria-hidden="true" />

          <div className="life-card__head">
            <span className="life-card__badge">{item.icon}</span>
            <div>
              <h3 className="life-card__title">{item.title}</h3>
              <span className="life-card__subtitle">{item.subtitle}</span>
            </div>
          </div>

          <div className="life-card__stats">
            {item.stats.map((s) => (
              <div key={s.label} className="life-card__stat">
                <span className="life-card__stat-value">{s.value}</span>
                <span className="life-card__stat-label">{s.label}</span>
              </div>
            ))}
          </div>

          <ul className="life-card__list">
            {item.bullets.map((b, i) => (
              <li key={i}>
                <span className="life-card__bullet">›</span>
                <span>{b}</span>
              </li>
            ))}
          </ul>
        </article>
      </div>
    </m.div>
  )
}

export default function BeyondBuild() {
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
          Beyond the build
        </p>
        <h2>Outside the code</h2>
      </m.header>

      <div className="life-scatter">
        {/* Draws nothing. It is the section's scroll anchor (see beyond-build.css). */}
        <div className="life-scatter__bg" aria-hidden="true" />
        <div className="life-scatter__cards">
          {items.map((item, i) => (
            <LifeCard key={item.id} item={item} index={i} />
          ))}
        </div>
      </div>
    </>
  )
}
