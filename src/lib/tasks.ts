import type { Note, Task, TaskColumn, TaskPriority, TaskRepeat } from './types'

// Tasks' dates: each task's day is a plain YYYY-MM-DD (the calendar day, wherever you are), with an
// optional reminder time. These are the pure parts: days, grouping, repeating.

export const dayKey = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export function parseDay(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export const addDays = (key: string, n: number): string => {
  const d = parseDay(key)
  d.setDate(d.getDate() + n)
  return dayKey(d)
}

export const today = (now = new Date()): string => dayKey(now)

/** When its reminder goes off (ms), if it has one. */
export function reminderAt(t: Pick<Task, 'date' | 'time'>): number | null {
  if (!t.date || !t.time) return null
  const [h, m] = t.time.split(':').map(Number)
  const d = parseDay(t.date)
  d.setHours(h || 0, m || 0, 0, 0)
  return d.getTime()
}

/** The 6 × 7 days shown for a month (Sunday or Monday first), as keys. */
export function monthGrid(year: number, month: number, weekStart: 0 | 1 = 0): string[] {
  const first = new Date(year, month, 1)
  const back = (first.getDay() - weekStart + 7) % 7
  const start = new Date(year, month, 1 - back)
  return Array.from({ length: 42 }, (_, i) => dayKey(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)))
}

/** The next day a repeating task is for, after `from`. */
export function nextDate(from: string, repeat: TaskRepeat): string {
  const d = parseDay(from)
  if (repeat === 'daily') d.setDate(d.getDate() + 1)
  else if (repeat === 'weekly') d.setDate(d.getDate() + 7)
  else if (repeat === 'weekdays') {
    do d.setDate(d.getDate() + 1)
    while (d.getDay() === 0 || d.getDay() === 6)
  } else if (repeat === 'monthly' || repeat === 'yearly') {
    const day = d.getDate()
    const target = new Date(d.getFullYear() + (repeat === 'yearly' ? 1 : 0), d.getMonth() + (repeat === 'monthly' ? 1 : 0), 1)
    // The 31st in a shorter month: its last day.
    const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
    target.setDate(Math.min(day, last))
    return dayKey(target)
  }
  return dayKey(d)
}

export const REPEATS: Array<[TaskRepeat, string]> = [
  ['daily', 'Every day'],
  ['weekdays', 'Every weekday'],
  ['weekly', 'Every week'],
  ['monthly', 'Every month'],
  ['yearly', 'Every year']
]

/** Open first, by time (all-day ones first), flagged first, then oldest first; done ones last. */
export function sortTasks(list: Task[]): Task[] {
  return [...list].sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1
    if (a.done && b.done) return (b.doneAt ?? 0) - (a.doneAt ?? 0)
    if ((a.date ?? '') !== (b.date ?? '')) return (a.date ?? '9999') < (b.date ?? '9999') ? -1 : 1
    if ((a.time ?? '') !== (b.time ?? '')) return (a.time ?? '') < (b.time ?? '') ? -1 : 1
    if (Boolean(a.flagged) !== Boolean(b.flagged)) return a.flagged ? -1 : 1
    return a.createdAt - b.createdAt
  })
}

export type TaskGroup = { id: string; label: string; tasks: Task[] }

/** All Tasks: Overdue, Today, Tomorrow, This Week, Later, Someday, then Completed. */
export function groupTasks(tasks: Task[], now = new Date()): TaskGroup[] {
  const t = today(now)
  const tomorrow = addDays(t, 1)
  const week = addDays(t, 7)
  const groups: TaskGroup[] = [
    { id: 'overdue', label: 'Overdue', tasks: [] },
    { id: 'today', label: 'Today', tasks: [] },
    { id: 'tomorrow', label: 'Tomorrow', tasks: [] },
    { id: 'week', label: 'Next 7 Days', tasks: [] },
    { id: 'later', label: 'Later', tasks: [] },
    { id: 'someday', label: 'No Date', tasks: [] },
    { id: 'done', label: 'Completed', tasks: [] }
  ]
  const by = Object.fromEntries(groups.map((g) => [g.id, g]))
  for (const task of tasks) {
    if (task.archived) continue
    const d = task.date
    const id = task.done ? 'done' : !d ? 'someday' : d < t ? 'overdue' : d === t ? 'today' : d === tomorrow ? 'tomorrow' : d <= week ? 'week' : 'later'
    by[id].tasks.push(task)
  }
  for (const g of groups) g.tasks = sortTasks(g.tasks)
  return groups.filter((g) => g.tasks.length)
}

/** Open tasks for today or before (the sidebar's count). */
export const dueCount = (tasks: Task[], now = new Date()): number => {
  const t = today(now)
  return tasks.filter((x) => !x.done && !x.archived && x.date && x.date <= t).length
}

/** "Today", "Tomorrow", "Yesterday", else "Mon, Dec 22" (with the year if it isn't this one). */
export function dayLabel(key: string, now = new Date()): string {
  const t = today(now)
  if (key === t) return 'Today'
  if (key === addDays(t, 1)) return 'Tomorrow'
  if (key === addDays(t, -1)) return 'Yesterday'
  const d = parseDay(key)
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) })
}

/** "9:30 AM" (this device's clock style). */
export const timeLabel = (time: string): string => {
  const [h, m] = time.split(':').map(Number)
  return new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

// ── The Board ───────────────────────────────────────────────────────────────────────────────

/** Colours for columns and labels: a name, kept in the data, and how it shows. */
export const TASK_COLORS: Array<[string, string]> = [
  ['gray', '#8e8e93'],
  ['red', '#ff453a'],
  ['orange', '#ff9f0a'],
  ['yellow', '#ffd60a'],
  ['green', '#30d158'],
  ['teal', '#40c8e0'],
  ['blue', '#0a84ff'],
  ['purple', '#bf5af2'],
  ['pink', '#ff375f']
]
export const colorHex = (name?: string): string => TASK_COLORS.find(([n]) => n === name)?.[1] ?? '#8e8e93'

export const PRIORITIES: Array<[TaskPriority, string, string]> = [
  ['urgent', 'Urgent', 'red'],
  ['high', 'High', 'orange'],
  ['medium', 'Medium', 'yellow'],
  ['low', 'Low', 'blue']
]
/** A typed link as a full address (https:// added when there's none), or null if it isn't one. */
export function cleanLink(text: string): string | null {
  const t = text.trim()
  if (!t) return null
  const full = /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`
  try {
    const u = new URL(full)
    if (/^https?:$/.test(u.protocol) && !u.hostname.includes('.') && u.hostname !== 'localhost') return null
    return u.href
  } catch {
    return null
  }
}

/** The notes attached to a task that are still there (deleted ones, and ones another device
 *  removed, are left out), in the order they were attached. */
export function attachedNotes(task: Pick<Task, 'noteIds'>, notes: Note[]): Note[] {
  if (!task.noteIds?.length) return []
  const byId = new Map(notes.map((n) => [n.id, n]))
  return task.noteIds.map((id) => byId.get(id)).filter((n): n is Note => Boolean(n && !n.deletedAt))
}

/** Attaches the notes to the task, or takes them off if they're all on it already. */
export function toggleNotes(task: Pick<Task, 'noteIds'>, ids: string[]): string[] | undefined {
  const have = task.noteIds ?? []
  const next = ids.every((id) => have.includes(id)) ? have.filter((id) => !ids.includes(id)) : [...have, ...ids.filter((id) => !have.includes(id))]
  return next.length ? next : undefined
}

/** Tasks still to do (not done, not archived): dated ones first by day, then the rest, newest first. */
export function openTasks(tasks: Task[]): Task[] {
  return tasks
    .filter((t) => !t.done && !t.archived)
    .sort((a, b) => (a.date && b.date ? a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '') : a.date ? -1 : b.date ? 1 : b.createdAt - a.createdAt))
}

/** A link's short name: its site without www. */
export function linkName(url: string): string {
  try {
    const u = new URL(url)
    return u.hostname ? u.hostname.replace(/^www\./, '') : url
  } catch {
    return url
  }
}

/** Each priority's tally marks: low one, medium two, high three, urgent four. */
export const TALLY: Record<TaskPriority, number> = { low: 1, medium: 2, high: 3, urgent: 4 }
const RANK: Record<TaskPriority, number> = { urgent: 0, high: 1, medium: 2, low: 3 }

/** The column a task shows in: done ones in the Done column, others in theirs (or the first). */
export function columnOf(task: Task, columns: TaskColumn[]): string {
  const doneCol = columns.find((c) => c.done)
  if (task.done && doneCol) return doneCol.id
  const own = columns.find((c) => c.id === task.column && !c.done)
  return own?.id ?? columns.find((c) => !c.done)?.id ?? columns[0]?.id ?? ''
}

const byOrder = (a: Task, b: Task) => (a.order ?? a.createdAt) - (b.order ?? b.createdAt) || a.createdAt - b.createdAt

/** Each column's cards, in order (archived ones left out). */
export function boardColumns(tasks: Task[], columns: TaskColumn[]): Map<string, Task[]> {
  const out = new Map<string, Task[]>(columns.map((c) => [c.id, []]))
  for (const t of tasks) {
    if (t.archived) continue
    out.get(columnOf(t, columns))?.push(t)
  }
  for (const list of out.values()) list.sort(byOrder)
  return out
}

/**
 * Moving a card to `index` in `columnId`: the fields that change (its column, its order between
 * its new neighbours, and done if the column is the Done one).
 */
export function moveTo(task: Task, columnId: string, index: number, board: Map<string, Task[]>, columns: TaskColumn[]): Partial<Task> {
  const list = (board.get(columnId) ?? []).filter((t) => t.id !== task.id)
  const before = list[index - 1]
  const after = list[index]
  const o = (t: Task) => t.order ?? t.createdAt
  const order = before && after ? (o(before) + o(after)) / 2 : before ? o(before) + 1024 : after ? o(after) - 1024 : Date.now()
  const col = columns.find((c) => c.id === columnId)
  const patch: Partial<Task> = { order }
  if (col?.done) {
    if (!task.done) Object.assign(patch, { done: true, doneAt: Date.now() })
  } else {
    patch.column = columnId
    if (task.done) Object.assign(patch, { done: false, doneAt: undefined })
  }
  return patch
}

export type BoardSort = 'due' | 'priority' | 'title' | 'created'

/** Orders for a column sorted once (Sort by…): its cards' new `order`s. */
export function sortedOrders(list: Task[], by: BoardSort): Array<[string, number]> {
  const sorted = [...list].sort((a, b) => {
    if (by === 'due') return (a.date ?? '9999') < (b.date ?? '9999') ? -1 : (a.date ?? '9999') > (b.date ?? '9999') ? 1 : (a.time ?? '') < (b.time ?? '') ? -1 : 1
    if (by === 'priority') return (a.priority ? RANK[a.priority] : 9) - (b.priority ? RANK[b.priority] : 9)
    if (by === 'title') return a.title.localeCompare(b.title)
    return a.createdAt - b.createdAt
  })
  return sorted.map((t, i) => [t.id, (i + 1) * 1024])
}

/** A card's checklist progress, as [done, total]. */
export const progress = (t: Task): [number, number] => [t.checklist?.filter((c) => c.done).length ?? 0, t.checklist?.length ?? 0]

/** The locale's first day of the week (Sunday or Monday). */
export const WEEK_START: 0 | 1 = (() => {
  try {
    const info = (new Intl.Locale(navigator.language) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } })
    const first = info.getWeekInfo?.().firstDay ?? info.weekInfo?.firstDay ?? 7
    return first === 1 ? 1 : 0
  } catch {
    return 0
  }
})()
