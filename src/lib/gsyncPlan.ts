import type { Task } from './types'

// What Tasks' sync with Google has to do, worked out without touching the network (gsync.ts
// carries it out), so it can be tested.
//
// Google Tasks, both ways: every task that isn't archived has a twin in Notes' "Delta Notes" list.
// `task.google` = { the twin's id, when they last matched }. Whichever side changed since then
// wins (both: the newer). Google Tasks only keeps a due *date*, a title, notes and done, so a
// task's time, priority, labels and column stay in Notes. A task deleted in Notes is listed in
// settings.googleGone (synced) until a device deletes its twin; one deleted in Google goes.
//
// Google Calendar shows Google Tasks with a day by itself, so that's how tasks get there too.

export interface GTask {
  id: string
  title?: string
  notes?: string
  status: 'needsAction' | 'completed'
  /** RFC 3339, midnight UTC of the day. */
  due?: string
  completed?: string
  updated: string
  deleted?: boolean
  hidden?: boolean
}

/** The fields Google Tasks keeps, as Notes would send them. */
export function toGoogle(t: Task): Partial<Omit<GTask, 'due' | 'completed'>> & { due: string | null; completed?: string | null } {
  return {
    title: t.title,
    notes: t.notes ?? '',
    due: t.date ? `${t.date}T00:00:00.000Z` : null,
    status: t.done ? 'completed' : 'needsAction',
    ...(t.done ? {} : { completed: null })
  }
}

/** A Google task's fields as a change to a Notes task. */
export function fromGoogle(g: GTask, t?: Task): Partial<Task> {
  const date = g.due ? g.due.slice(0, 10) : null
  const done = g.status === 'completed'
  return {
    title: g.title ?? '',
    notes: g.notes?.trim() ? g.notes : undefined,
    date,
    // The time stays while it's still on a day (Google doesn't have one).
    time: date ? (t?.time ?? null) : null,
    done,
    doneAt: done ? (t?.done ? t.doneAt : g.completed ? Date.parse(g.completed) : Date.now()) : undefined
  }
}

/** Whether the two say different things (in what Google Tasks keeps). */
export function differs(t: Task, g: GTask): boolean {
  const mine = toGoogle(t)
  return (mine.title ?? '') !== (g.title ?? '') || (mine.notes ?? '') !== (g.notes ?? '') || (mine.due ?? '').slice(0, 10) !== (g.due ?? '').slice(0, 10) || mine.status !== g.status
}

export type TaskOp =
  /** A new twin in Google for this task. */
  | { kind: 'create'; task: Task }
  /** Notes' side is newer: send it. */
  | { kind: 'update'; task: Task; gid: string }
  /** Delete in Google (deleted or archived in Notes, or a duplicate). */
  | { kind: 'delete'; gid: string }
  /** Archived here: its twin goes, and the link with it. */
  | { kind: 'unlink'; id: string }
  /** Made in Google: a new task here. */
  | { kind: 'import'; g: GTask }
  /** Google's side is newer: take it. */
  | { kind: 'apply'; id: string; g: GTask }
  /** Deleted in Google: delete it here. */
  | { kind: 'drop'; id: string }

const time = (g: GTask) => Date.parse(g.updated) || 0
const SLACK_MS = 1000
/** Twins made by two devices for one task are made within this of each other. */
const TWIN_MS = 10 * 60_000

export function planTasks(tasks: Task[], remote: GTask[], gone: string[]): TaskOp[] {
  const ops: TaskOp[] = []
  const goneSet = new Set(gone)
  const byId = new Map(remote.map((g) => [g.id, g]))
  const linked = new Map<string, Task>()
  for (const t of tasks) if (t.google) linked.set(t.google.id, t)
  const applied = new Set<string>()

  for (const g of remote) {
    if (goneSet.has(g.id)) {
      if (!g.deleted) ops.push({ kind: 'delete', gid: g.id })
      continue
    }
    const t = linked.get(g.id)
    if (t) {
      if (t.archived) continue
      if (g.deleted) {
        ops.push({ kind: 'drop', id: t.id })
        applied.add(t.id)
        continue
      }
      const theirs = time(g) > t.google!.at + SLACK_MS
      const mine = t.updatedAt > t.google!.at + SLACK_MS
      if (theirs && (!mine || time(g) >= t.updatedAt) && differs(t, g)) {
        ops.push({ kind: 'apply', id: t.id, g })
        applied.add(t.id)
      }
      continue
    }
    if (g.deleted || !g.title?.trim()) continue
    // Two devices made a twin for the same task at once: one link won, the other twin goes.
    const twin = tasks.find(
      (x) =>
        x.google &&
        x.google.id !== g.id &&
        Math.abs(time(g) - x.google.at) < TWIN_MS &&
        byId.has(x.google.id) &&
        !byId.get(x.google.id)!.deleted &&
        x.title === g.title &&
        (x.date ?? '') === (g.due ?? '').slice(0, 10)
    )
    if (twin) ops.push({ kind: 'delete', gid: g.id })
    else ops.push({ kind: 'import', g })
  }

  for (const t of tasks) {
    if (applied.has(t.id)) continue
    if (t.archived) {
      if (t.google) {
        if (byId.has(t.google.id) && !byId.get(t.google.id)!.deleted) ops.push({ kind: 'delete', gid: t.google.id })
        ops.push({ kind: 'unlink', id: t.id })
      }
      continue
    }
    if (!t.google || !byId.has(t.google.id)) {
      // New, or its twin is gone from Google altogether (not just deleted): make one.
      if (!t.google || !goneSet.has(t.google.id)) ops.push({ kind: 'create', task: t })
      continue
    }
    const g = byId.get(t.google.id)!
    if (!g.deleted && t.updatedAt > t.google.at + SLACK_MS && differs(t, g)) ops.push({ kind: 'update', task: t, gid: g.id })
  }
  return ops
}
