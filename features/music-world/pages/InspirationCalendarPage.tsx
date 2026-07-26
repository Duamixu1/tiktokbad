import { useRef, useState } from 'react'
import { calendarViews, type CalendarTab } from '../data/calendarViews'
import { CalendarDateStrip } from '../components/calendar/CalendarDateStrip'
import { CalendarHeader } from '../components/calendar/CalendarHeader'
import { CalendarImageView } from '../components/calendar/CalendarImageView'
import { CalendarTabs } from '../components/calendar/CalendarTabs'

type InspirationCalendarPageProps = {
  onBack: () => void
}

export function InspirationCalendarPage({ onBack }: InspirationCalendarPageProps) {
  const [activeTab, setActiveTab] = useState<CalendarTab>('DAILY')
  const content = useRef<HTMLDivElement>(null)
  const view = calendarViews[activeTab]

  const changeTab = (tab: CalendarTab) => {
    setActiveTab(tab)
    content.current?.scrollTo({ top: 0 })
  }

  return (
    <main className="inspiration-calendar">
      <CalendarHeader onBack={onBack} />
      <CalendarDateStrip />
      <CalendarTabs active={activeTab} onChange={changeTab} />
      <div ref={content} className="inspiration-calendar__content">
        <CalendarImageView
          key={activeTab}
          label={view.label}
          src={view.src}
          alt={view.alt}
        />
      </div>
    </main>
  )
}
