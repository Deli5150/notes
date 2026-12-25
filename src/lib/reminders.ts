import { LocalNotifications } from '@capacitor/local-notifications'
import { playAlarm, stopAlarm } from './alarm'
import { androidAlarms, onOpenDay } from './android'
import { reminderAt, timeLabel } from './tasks'
import { desktop, isAndroid } from './storage'
import { useStore } from './store'
import type { Task } from './types'

// Tasks' reminders: a task with a day and a time reminds you then. On the desktop the coming ones
// go to the main process whenever tasks change (desktop/main.cjs "Reminders"), which shows the
// system's notification on the minute, with the window hidden too (it keeps running with its
// window closed on a Mac). On Android they're scheduled with the system
// (@capacitor/local-notifications, exact alarms), so they go off with Notes closed, and are
// scheduled again whenever the tasks change. In a plain browser the page checks every 15 s.
// Clicking one opens Tasks on that day.
//
// Which reminders went off is kept per device, not synced: each device reminds you.

const SENT = 'notes:reminded'
/** A reminder missed by more than this (the computer was off) isn't shown late. */
const LATE_MS = 6 * 60 * 60_000
const MAX_SCHEDULED = 60

type OpenDay = (day: string) => void

function sent(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(SENT) || '{}') as Record<string, number>
  } catch {
    return {}
  }
}

const body = (t: Task) => [t.time ? timeLabel(t.time) : '', t.notes?.split('\n')[0] ?? ''].filter(Boolean).join(' · ')

/** Reminders now due on this device (desktop / browser), marked as sent. */
export function dueReminders(tasks: Task[], now = Date.now(), done: Record<string, number> = sent()): Task[] {
  const out: Task[] = []
  for (const t of tasks) {
    const at = reminderAt(t)
    if (t.done || t.archived || at === null || at > now || now - at > LATE_MS || done[t.id] === at) continue
    out.push(t)
  }
  return out
}

function checkDesktop(open: OpenDay) {
  const done = sent()
  const due = dueReminders(useStore.getState().tasks, Date.now(), done)
  if (!due.length) return
  for (const t of due) {
    done[t.id] = reminderAt(t)!
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      const n = new Notification(t.title || 'Reminder', { body: body(t), tag: t.id, requireInteraction: Boolean(t.alarm) })
      n.onclick = () => {
        stopAlarm()
        window.focus()
        open(t.date!)
      }
      n.onclose = () => stopAlarm()
    }
    if (t.alarm) {
      playAlarm()
      addEventListener('focus', stopAlarm, { once: true })
    }
  }
  // Forget ones from long ago.
  const cutoff = Date.now() - 30 * 86_400_000
  for (const [k, v] of Object.entries(done)) if (v < cutoff) delete done[k]
  localStorage.setItem(SENT, JSON.stringify(done))
}

/** A number id for Android's notification (a task can only have one reminder at a time). */
export function notificationId(taskId: string): number {
  let h = 0
  for (let i = 0; i < taskId.length; i++) h = (Math.imul(h, 31) + taskId.charCodeAt(i)) | 0
  return Math.abs(h) % 2_000_000_000 || 1
}

let scheduled = new Set<number>()
let asked = false

async function scheduleAndroid() {
  const now = Date.now()
  const upcoming = useStore
    .getState()
    .tasks.map((t) => ({ t, at: reminderAt(t) }))
    .filter((x): x is { t: Task; at: number } => !x.t.done && !x.t.archived && x.at !== null && x.at > now)
    .sort((a, b) => a.at - b.at)
    .slice(0, MAX_SCHEDULED)
  try {
    if (upcoming.length && !asked) {
      asked = true
      const p = await LocalNotifications.checkPermissions()
      if (p.display !== 'granted') await LocalNotifications.requestPermissions()
    }
    const pending = await LocalNotifications.getPending()
    const mine = pending.notifications.filter((n) => scheduled.has(n.id) || (n.extra as { taskId?: string } | undefined)?.taskId)
    if (mine.length) await LocalNotifications.cancel({ notifications: mine.map((n) => ({ id: n.id })) })
    // Alarm on: Notes rings these itself (TaskAlarms.java), like a clock app, at alarm volume and
    // until stopped. A notification's sound plays once, and some phones keep it quiet.
    const alarms = upcoming.filter(({ t }) => t.alarm)
    const plain = upcoming.filter(({ t }) => !t.alarm)
    await androidAlarms?.setAlarms({ alarms: alarms.map(({ t, at }) => ({ id: notificationId(t.id), at, title: t.title || 'Reminder', body: body(t), day: t.date! })) })
    if (!plain.length) return void (scheduled = new Set())
    await LocalNotifications.schedule({
      notifications: plain.map(({ t, at }) => ({
        id: notificationId(t.id),
        title: t.title || 'Reminder',
        body: body(t),
        schedule: { at: new Date(at), allowWhileIdle: true },
        extra: { taskId: t.id, day: t.date }
      }))
    })
    scheduled = new Set(plain.map(({ t }) => notificationId(t.id)))
  } catch (e) {
    console.warn('Notes: reminders couldn’t be scheduled', e)
  }
}

/** Asks for permission to show notifications (desktop: nothing to ask; browser: once). */
export async function allowReminders(): Promise<void> {
  if (isAndroid) {
    const p = await LocalNotifications.checkPermissions()
    if (p.display !== 'granted') await LocalNotifications.requestPermissions()
  } else if (!desktop && typeof Notification !== 'undefined' && Notification.permission === 'default') await Notification.requestPermission()
}

/** The coming reminders, for desktop/main.cjs (key = task and time, so a changed time reminds again). */
export function upcomingReminders(tasks: Task[], now = Date.now(), done: Record<string, number> = sent()): Array<{ key: string; at: number; title: string; body: string; day: string; alarm: boolean }> {
  return tasks
    .map((t) => ({ t, at: reminderAt(t) }))
    .filter((x): x is { t: Task; at: number } => !x.t.done && !x.t.archived && x.at !== null && x.at > now - LATE_MS && done[x.t.id] !== x.at)
    .sort((a, b) => a.at - b.at)
    .slice(0, 200)
    .map(({ t, at }) => ({ key: `${t.id}@${at}`, at, title: t.title || 'Reminder', body: body(t), day: t.date!, alarm: Boolean(t.alarm) }))
}

/** A sample reminder now, to see that notifications get through. */
export async function testReminder(alarm = false): Promise<void> {
  const title = alarm ? 'Alarms are on' : 'Reminders are on'
  const text = alarm ? 'A reminder with Alarm on rings like this.' : 'Notes will remind you like this when a task is due.'
  if (isAndroid) {
    await allowReminders()
    if (alarm) await androidAlarms?.testAlarm({ title, body: text })
    else await LocalNotifications.schedule({ notifications: [{ id: 1, title, body: text, schedule: { at: new Date(Date.now() + 1500), allowWhileIdle: true } }] })
  } else if (desktop?.testReminder) desktop.testReminder(alarm)
  else {
    await allowReminders()
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      const n = new Notification(title, { body: text, requireInteraction: alarm })
      n.onclick = n.onclose = () => stopAlarm()
    }
    if (alarm) playAlarm()
  }
}

export function startReminders(open: OpenDay): void {
  if (isAndroid) {
    let timer: ReturnType<typeof setTimeout> | null = null
    const later = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => void scheduleAndroid(), 800)
    }
    useStore.subscribe((s, p) => s.tasks !== p.tasks && later())
    later()
    onOpenDay(open)
    void LocalNotifications.addListener('localNotificationActionPerformed', (a) => {
      const day = (a.notification.extra as { day?: string } | undefined)?.day
      if (day) open(day)
    })
    return
  }
  if (desktop?.setReminders) {
    // Ones that went off before main kept track (older versions) aren't sent again.
    const send = () => desktop!.setReminders!(upcomingReminders(useStore.getState().tasks))
    let timer: ReturnType<typeof setTimeout> | null = null
    useStore.subscribe((s, p) => {
      if (s.tasks === p.tasks) return
      if (timer) clearTimeout(timer)
      timer = setTimeout(send, 300)
    })
    send()
    return
  }
  checkDesktop(open)
  setInterval(() => checkDesktop(open), 15_000)
  // Right away when a reminder is set for a time that's already passed today, or one is due now.
  useStore.subscribe((s, p) => s.tasks !== p.tasks && checkDesktop(open))
}
