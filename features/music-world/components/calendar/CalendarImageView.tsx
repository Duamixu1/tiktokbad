import { useEffect, useState } from 'react'
import { CALENDAR_FALLBACK_SRC } from '../../data/calendarViews'

type CalendarImageViewProps = {
  label: string
  src: string
  alt: string
}

export function CalendarImageView({ label, src, alt }: CalendarImageViewProps) {
  const [loaded, setLoaded] = useState(false)
  const [displaySrc, setDisplaySrc] = useState(src)

  useEffect(() => {
    setLoaded(false)
    setDisplaySrc(src)
  }, [src])

  return (
    <div className="inspiration-calendar__image">
      {!loaded && (
        <div className="inspiration-calendar__placeholder" role="status">
          <span aria-hidden="true">♫</span>
          <p>{label}内容图待接入</p>
        </div>
      )}
      <img
        className={loaded ? 'is-loaded' : undefined}
        src={displaySrc}
        alt={alt}
        onLoad={() => setLoaded(true)}
        onError={() => {
          setLoaded(false)
          if (displaySrc !== CALENDAR_FALLBACK_SRC) {
            setDisplaySrc(CALENDAR_FALLBACK_SRC)
          }
        }}
      />
    </div>
  )
}
