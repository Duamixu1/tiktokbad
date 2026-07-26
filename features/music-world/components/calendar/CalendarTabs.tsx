import { calendarViews, type CalendarTab } from '../../data/calendarViews'

type CalendarTabsProps = {
  active: CalendarTab
  onChange: (tab: CalendarTab) => void
}

const tabs: CalendarTab[] = ['DAILY', 'WEEKLY', 'MONTHLY']

export function CalendarTabs({ active, onChange }: CalendarTabsProps) {
  return (
    <nav className="inspiration-calendar__tabs" aria-label="日历内容视图">
      {tabs.map((tab) => (
        <button
          key={tab}
          type="button"
          aria-pressed={active === tab}
          onClick={() => onChange(tab)}
        >
          {calendarViews[tab].label}
        </button>
      ))}
    </nav>
  )
}
