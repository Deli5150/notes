// The alarm sound for reminders with Alarm on (Task.alarm), on the desktop and in a browser.
// Android rings through its own notification channel instead (NotesNativePlugin "task-alarms").
// desktop/main.cjs asks the main window to start it when such a reminder goes off (the window
// may be hidden; audio still plays) and to stop it when the notification is clicked or closed
// or Notes comes to the front. It stops by itself after a while.

/** public/sounds/alarm.mp3, made for Notes (30 s of rising beeps). */
const SOUND = '/sounds/alarm.mp3'
const MAX_MS = 2 * 60_000

let audio: HTMLAudioElement | null = null
let timer: ReturnType<typeof setTimeout> | null = null

export function playAlarm(): void {
  if (audio) return
  const a = new Audio(SOUND)
  a.loop = true
  audio = a
  a.play().catch((e) => {
    console.warn('Notes: the alarm couldn’t play', e)
    if (audio === a) audio = null
  })
  timer = setTimeout(stopAlarm, MAX_MS)
}

export function stopAlarm(): void {
  if (timer) clearTimeout(timer)
  timer = null
  if (!audio) return
  audio.pause()
  audio = null
}

export const alarmPlaying = (): boolean => audio !== null
