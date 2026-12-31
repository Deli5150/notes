import { App as CapApp } from '@capacitor/app'
import { create } from 'zustand'
import { androidCalendar, type PhoneCalendar } from './android'
import { calendarEvents } from './calendarEvents'
import { useStore } from './store'

// Tasks in Google Calendar (user's request, 2026-12-30), Android only and always on (user's
// request: no switch). Dated tasks become events in the phone's main Google calendar through
// Android's calendar provider (CalendarSync.java), and the phone's Google account sync takes them
// to Google Calendar everywhere. No Google sign-in, so no OAuth verification. One way. Notes asks
// for the calendar permission once, at start (settings.googleCalendarAsked); Settings → Tasks can
// ask again. Only one device writes (settings.calendarDevice, synced), so two Android devices don't
// double every event: the first to start takes it, and Settings has "Use This Device".

interface CalendarState {
  /** The calendar permission is granted (null = not known yet). */
  allowed: boolean | null
  busy: boolean
  error: string
  lastRun: number
}

export const useCalendarSync = create<CalendarState>(() => ({ allowed: null, busy: false, error: '', lastRun: 0 }))

export const calendarAvailable = (): boolean => Boolean(androidCalendar)

/** This device's own id (never synced), to tell which device keeps the calendar. */
export function deviceId(): string {
  let id = localStorage.getItem('notes-device')
  if (!id) {
    id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    localStorage.setItem('notes-device', id)
  }
  return id
}

/** This device puts tasks in the calendar (taking it over from another if it had it). */
export const isCalendarDevice = (): boolean => useStore.getState().settings.calendarDevice === deviceId()

/** The phone's Google calendars Notes may write to, main ones first. */
export async function phoneCalendars(): Promise<PhoneCalendar[]> {
  if (!androidCalendar) return []
  const { calendars } = await androidCalendar.calendars()
  return [...calendars].sort((a, b) => Number(b.primary) - Number(a.primary) || a.account.localeCompare(b.account))
}

/** Asks for the calendar permission (Settings → Tasks → Allow); false if Android won't ask any more. */
export async function allowCalendar(): Promise<boolean> {
  if (!androidCalendar) return false
  const { granted } = await androidCalendar.calendarAccess({ ask: true })
  useCalendarSync.setState({ allowed: granted })
  if (granted) await syncCalendar()
  return granted
}

/** Puts them in another of the phone's calendars (their events move with them). */
export async function chooseCalendar(c: PhoneCalendar): Promise<void> {
  useStore.getState().setSettings({ googleCalendarId: c.id, googleCalendarName: c.account || c.name })
  await syncCalendar()
}

/** This device keeps the calendar from now on. */
export async function useThisDevice(): Promise<void> {
  useStore.getState().setSettings({ calendarDevice: deviceId() })
  await syncCalendar()
}

let running: Promise<void> | null = null
let cleared = false
let again = false

/** Makes the calendar match the tasks now (if this device keeps it and may use the calendar). */
export async function syncCalendar(): Promise<void> {
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    do {
      again = false
      if (!androidCalendar) return
      const { granted } = await androidCalendar.calendarAccess({ ask: false }).catch(() => ({ granted: false }))
      useCalendarSync.setState({ allowed: granted })
      if (!granted) return
      // Nobody keeps it yet: this device does.
      if (!useStore.getState().settings.calendarDevice) useStore.getState().setSettings({ calendarDevice: deviceId() })
      if (!isCalendarDevice()) {
        // Another device took it over: take this one's events out, so they aren't doubled.
        if (!cleared) await androidCalendar.clearCalendar().catch(() => undefined)
        cleared = true
        return
      }
      cleared = false
      useCalendarSync.setState({ busy: true })
      try {
        let { googleCalendarId: id } = useStore.getState().settings
        const calendars = await phoneCalendars()
        if (!id || !calendars.some((c) => c.id === id)) {
          const pick = calendars.find((c) => c.primary) ?? calendars[0]
          if (!pick) throw new Error('There’s no Google calendar on this phone. Add your Google account in Android Settings → Accounts, with Calendar sync on.')
          id = pick.id
          useStore.getState().setSettings({ googleCalendarId: pick.id, googleCalendarName: pick.account || pick.name })
        }
        const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
        await androidCalendar.syncCalendar({ calendarId: id, events: calendarEvents(useStore.getState().tasks, zone) })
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

/** Asks for the permission the first time, then keeps the calendar in step: at start, when Notes
 *  comes back (the permission may have been given in Android's settings), and after task changes. */
export function startCalendar(): void {
  if (!androidCalendar) return
  const cal = androidCalendar
  let timer: ReturnType<typeof setTimeout> | null = null
  const later = (ms = 1500) => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => void syncCalendar(), ms)
  }
  useStore.subscribe((s, p) => {
    if (s.tasks !== p.tasks || s.settings.calendarDevice !== p.settings.calendarDevice) later()
  })
  void CapApp.addListener('appStateChange', ({ isActive }) => isActive && later(500))
  // A moment after start, so the question doesn't land on the first frame.
  setTimeout(async () => {
    const { granted } = await cal.calendarAccess({ ask: false }).catch(() => ({ granted: false }))
    if (!granted && !useStore.getState().settings.googleCalendarAsked) {
      useStore.getState().setSettings({ googleCalendarAsked: true })
      await cal.calendarAccess({ ask: true }).catch(() => undefined)
    }
    void syncCalendar()
  }, 2500)
}
