import { create } from 'zustand'
import { androidCalendar, type PhoneCalendar } from './android'
import { calendarEvents } from './calendarEvents'
import { useStore } from './store'

// Tasks in Google Calendar (user's request, 2026-12-30), Android only: dated tasks become events in
// a Google calendar on the phone (their main one by default) through Android's calendar provider
// (CalendarSync.java), and the phone's Google account sync takes them to Google Calendar
// everywhere. No Google sign-in, so no OAuth verification. One way, per device
// (settings.googleCalendar*). Tasks made on another device arrive here through Sync, and go into
// the calendar when Notes runs on this phone.

interface CalendarState {
  busy: boolean
  error: string
  lastRun: number
}

export const useCalendarSync = create<CalendarState>(() => ({ busy: false, error: '', lastRun: 0 }))

export const calendarAvailable = (): boolean => Boolean(androidCalendar)

/** The phone's Google calendars Notes may write to, main ones first. */
export async function phoneCalendars(): Promise<PhoneCalendar[]> {
  if (!androidCalendar) return []
  const { calendars } = await androidCalendar.calendars()
  return [...calendars].sort((a, b) => Number(b.primary) - Number(a.primary) || a.account.localeCompare(b.account))
}

/** Asks for the calendar permission, picks the main Google calendar and puts the tasks in it. */
export async function turnOnCalendar(): Promise<void> {
  if (!androidCalendar) throw new Error('Google Calendar works from the Android app.')
  const { granted } = await androidCalendar.calendarAccess({ ask: true })
  if (!granted) throw new Error('Notes needs to be allowed to use your calendar. You can allow it in Android Settings → Apps → Notes → Permissions.')
  const calendars = await phoneCalendars()
  const s = useStore.getState().settings
  const pick = calendars.find((c) => c.id === s.googleCalendarId) ?? calendars.find((c) => c.primary) ?? calendars[0]
  if (!pick) throw new Error('There’s no Google calendar on this phone. Add your Google account in Android Settings → Accounts, with Calendar sync on, then try again.')
  useStore.getState().setSettings({ googleCalendar: true, googleCalendarId: pick.id, googleCalendarName: pick.account || pick.name })
  await syncCalendar()
}

/** Puts them in another of the phone's calendars (their events move with them). */
export async function chooseCalendar(c: PhoneCalendar): Promise<void> {
  useStore.getState().setSettings({ googleCalendarId: c.id, googleCalendarName: c.account || c.name })
  await syncCalendar()
}

/** Stops, and takes Notes' events out of the calendar. */
export async function turnOffCalendar(): Promise<void> {
  useStore.getState().setSettings({ googleCalendar: false })
  useCalendarSync.setState({ error: '' })
  await androidCalendar?.clearCalendar()
}

let running: Promise<void> | null = null
let again = false

/** Makes the calendar match the tasks now. */
export async function syncCalendar(): Promise<void> {
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    do {
      again = false
      const { settings, tasks } = useStore.getState()
      if (!androidCalendar || !settings.googleCalendar || !settings.googleCalendarId) return
      useCalendarSync.setState({ busy: true })
      try {
        const { granted } = await androidCalendar.calendarAccess({ ask: false })
        if (!granted) throw new Error('Notes isn’t allowed to use your calendar any more. Turn Google Calendar off and on again to allow it.')
        const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
        await androidCalendar.syncCalendar({ calendarId: settings.googleCalendarId, events: calendarEvents(tasks, zone) })
        useCalendarSync.setState({ error: '', lastRun: Date.now() })
      } catch (e) {
        useCalendarSync.setState({ error: (e as Error).message })
      } finally {
        useCalendarSync.setState({ busy: false })
      }
    } while (again)
  })().finally(() => {
    running = null
  })
  return running
}

/** Keeps the calendar in step: at start, and soon after tasks change. */
export function startCalendar(): void {
  if (!androidCalendar) return
  let timer: ReturnType<typeof setTimeout> | null = null
  const later = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => void syncCalendar(), 1500)
  }
  useStore.subscribe((s, p) => {
    if (s.tasks !== p.tasks) later()
  })
  later()
}
