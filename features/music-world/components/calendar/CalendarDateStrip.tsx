const dates = [
  ['日', '20'],
  ['一', '21'],
  ['二', '22'],
  ['三', '23'],
  ['四', '24'],
  ['五', '25'],
  ['六', '26'],
] as const

export function CalendarDateStrip() {
  return (
    <div className="inspiration-calendar__dates" aria-label="7月20日至7月26日">
      {dates.map(([weekday, date]) => (
        <div className={date === '26' ? 'is-today' : undefined} key={date}>
          <span>{weekday}</span>
          <strong>{date}</strong>
          {date === '26' && <small>今天</small>}
        </div>
      ))}
    </div>
  )
}
