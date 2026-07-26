type CalendarHeaderProps = {
  onBack: () => void
}

export function CalendarHeader({ onBack }: CalendarHeaderProps) {
  return (
    <header className="inspiration-calendar__header">
      <button type="button" aria-label="返回音乐馆" onClick={onBack}>
        <span aria-hidden="true">←</span>
      </button>
      <h1>曲风灵感日历</h1>
      <span>生活记录</span>
    </header>
  )
}
