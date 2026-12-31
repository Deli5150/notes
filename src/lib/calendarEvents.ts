import type { CalendarEvent } from './android'
import type { Task } from './types'

// Which tasks go into Google Calendar, and as what (pure, tests/calendar.test.ts; src/lib/calendar.ts
// sends them to the phone's calendar).

/** How long a task with a time is in the calendar. */
export const EVENT_MINUTES = 30

/**
 * Open tasks with a day become events: with a time, a 30-minute event then (in this device's time
 * zone); without, an all-day event. Done, archived and undated tasks stay out. A repeating task is
 * on its current day only (ticking it moves it, and its event, to the next).
 */
export function calendarEvents(tasks: Task[], timeZone: string): CalendarEvent[] {
  const out: CalendarEvent[] = []
  for (const t of tasks) {
    if (t.done || t.archived || !t.date || !/^\d{4}-\d{2}-\d{2}$/.test(t.date)) continue
    const [y, m, d] = t.date.split('-').map(Number)
    const time = t.time && /^\d{2}:\d{2}$/.test(t.time) ? t.time.split(':').map(Number) : null
    const start = time ? new Date(y, m - 1, d, time[0], time[1]).getTime() : Date.UTC(y, m - 1, d)
    const end = time ? start + EVENT_MINUTES * 60_000 : Date.UTC(y, m - 1, d + 1)
    out.push({ key: t.id, title: t.title.trim() || 'Untitled task', description: describe(t), allDay: !time, start, end, timeZone })
  }
  return out
}

function describe(t: Task): string {
  const parts: string[] = []
  if (t.notes?.trim()) parts.push(t.notes.trim())
  const list = (t.checklist ?? []).filter((i) => i.text.trim())
  if (list.length) parts.push(list.map((i) => `${i.done ? '☑' : '☐'} ${i.text.trim()}`).join('\n'))
  if (t.link) parts.push(t.link)
  parts.push('From Delta Notes')
  return parts.join('\n\n')
}
