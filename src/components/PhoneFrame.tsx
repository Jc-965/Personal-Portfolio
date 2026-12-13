import { memo } from 'react'

interface PhoneFrameProps {
  src: string
  alt: string
  /** Colour of the casing's edge glow. */
  accent: string
  /** CSS aspect-ratio of the screen. It reserves the image's space before the image loads. */
  aspect: string
  className?: string
}

/** A phone bezel around a mobile screenshot: rounded casing, side keys, and an accent edge glow. */
function PhoneFrame({ src, alt, accent, aspect, className = '' }: PhoneFrameProps) {
  return (
    <figure
      className={`phone-frame ${className}`}
      style={{ '--pf-accent': accent } as React.CSSProperties}
    >
      <div className="phone-frame__device">
        <span className="phone-frame__key phone-frame__key--volume" aria-hidden="true" />
        <span className="phone-frame__key phone-frame__key--power" aria-hidden="true" />
        <div className="phone-frame__screen" style={{ aspectRatio: aspect }}>
          <img
            className="phone-frame__img"
            src={src}
            alt={alt}
            loading="lazy"
            decoding="async"
            draggable={false}
          />
          <span className="phone-frame__glare" aria-hidden="true" />
        </div>
      </div>
    </figure>
  )
}

export default memo(PhoneFrame)
