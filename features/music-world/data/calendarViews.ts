export type CalendarTab = 'DAILY' | 'WEEKLY' | 'MONTHLY'

export const CALENDAR_FALLBACK_SRC = '/music-world/calendar/default-calendar-cover.svg'

export const calendarViews = {
  DAILY: {
    label: '今日灵感',
    src: '/music-world/calendar/daily-content.webp',
    alt: '今日曲风灵感推荐',
  },
  WEEKLY: {
    label: '本周榜单',
    src: '/music-world/calendar/weekly-content.webp',
    alt: '本周曲风音乐榜单',
  },
  MONTHLY: {
    label: '月度趋势',
    src: '/music-world/calendar/monthly-content.webp',
    alt: '月度曲风趋势总结',
  },
} as const satisfies Record<CalendarTab, {
  label: string
  src: string
  alt: string
}>
