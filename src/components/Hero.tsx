import AsciiWorld from './hero/AsciiWorld'
import portfolio from '../content/portfolio.json'

export default function Hero({ onOpenSketchbook, onNearSketchbook }: { onOpenSketchbook: () => void; onNearSketchbook?: () => void }) {
  const { profile } = portfolio
  const [first, ...rest] = profile.name.split(' ')
  const lines = [first, rest.join(' ')].filter(Boolean)

  return (
    <section className="hero" id="top" aria-labelledby="hero-name">
      <AsciiWorld title={lines.join('\n').toUpperCase()} />
      <div className="hero__stage">
        <button type="button" className="hero__gate" data-target-cursor="off" data-quiet-cursor="" aria-label="Open Jesse’s sketchbook"
          onClick={onOpenSketchbook} onPointerEnter={onNearSketchbook} onFocus={onNearSketchbook} />
        <div className="hero__copy">
          <h1 id="hero-name" className="hero__name">
            <span>{first}</span> <span>{rest.join(' ')}</span>
          </h1>
          <p className="hero__role">{profile.role}</p>
          <p className="hero__claim">{profile.claim}</p>
        </div>
      </div>
    </section>
  )
}
