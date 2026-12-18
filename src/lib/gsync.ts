import { create } from 'zustand'
import { androidTaskSync } from './android'
import { planTasks, fromGoogle, toGoogle, type GTask } from './gsyncPlan'
import { fakeService } from './services/net'
import { desktop, isAndroid, secrets, type FetchInit } from './storage'
import { useStore } from './store'
import { uid } from './defaults'
import { GOOGLE_TASKS } from './flags'
import type { Task } from './types'

// Tasks ↔ Google Tasks (Settings → Tasks), so they're in the Google Tasks app and Google Calendar
// too. What to do is worked out in gsyncPlan.ts; this signs in, talks to Google and applies the
// answers. Each device with it on signs in on its own (desktop/google.cjs `taskSync`, Android
// `androidTaskSync`; Connected Services' Google Tasks folders share that sign-in); the list id and the links on tasks are synced with everything else, so
// devices share them.
// Runs a few seconds after tasks change, every 5 minutes, and when Notes comes to the front.

const TASKS_API = 'https://tasks.googleapis.com/tasks/v1'
const NAME = 'Delta Notes'

export const useGoogleTasks = create<{ busy: boolean; error?: string; lastRun?: number }>(() => ({ busy: false }))

export class GoogleSignedOut extends Error {}

interface Res {
  status: number
  ok: boolean
  text: string
}

async function call(url: string, init: FetchInit = {}): Promise<Res> {
  const fake = fakeService()
  const json = init.body ? { ...init, headers: { 'Content-Type': 'application/json', ...init.headers } } : init
  let res: Res
  if (fake) res = await fake(url, json)
  else if (desktop) res = await desktop.google.taskSync.fetch(url, json)
  else if (isAndroid) res = await androidTaskSync.fetch(url, json).catch((e) => Promise.reject(new GoogleSignedOut((e as Error).message)))
  else throw new Error('Google Tasks needs the Notes app.')
  if (res.status === 401) throw new GoogleSignedOut('Signed out of Google. Sign in again in Settings → Tasks.')
  return res
}

class GoogleError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message)
  }
}

async function api<T>(what: string, url: string, init: FetchInit = {}): Promise<T> {
  const res = await call(url, init)
  if (!res.ok) {
    let reason = ''
    try {
      reason = (JSON.parse(res.text) as { error?: { message?: string } }).error?.message ?? ''
    } catch {}
    if (res.status === 403 && /has not been used|is disabled/i.test(reason)) reason = `${what} isn’t turned on for Notes’ Google project yet.`
    throw new GoogleError(res.status, reason || `${what} answered ${res.status}.`)
  }
  return (res.text ? JSON.parse(res.text) : null) as T
}

// ── Signing in ────────────────────────────────────────────────────────────────────────────────

export function googleTasksSignedIn(): boolean {
  if (fakeService()) return true
  if (desktop) return desktop.google.taskSync.signedIn()
  if (isAndroid) return androidTaskSync.signedIn()
  return false
}

export async function connectGoogle(): Promise<void> {
  let email: string | undefined
  if (fakeService()) email = 'you@example.com'
  else if (googleTasksSignedIn()) email = undefined // already signed in through Connected Services: just look up the email
  else if (desktop) email = await desktop.google.taskSync.signIn()
  else if (isAndroid) await androidTaskSync.signIn()
  else throw new Error('Google Tasks needs the Notes app.')
  if (!email) {
    const me = await call('https://www.googleapis.com/oauth2/v3/userinfo').catch(() => null)
    try {
      email = me?.ok ? (JSON.parse(me.text) as { email?: string }).email : undefined
    } catch {}
  }
  useStore.getState().setSettings({ googleTasksAccount: email ?? 'Google account' })
  useGoogleTasks.setState({ error: undefined })
}

export async function disconnectGoogle(): Promise<void> {
  // Connected Services' Google Tasks folders share this sign-in: keep it while they're connected.
  const shared = (await secrets.get('gtasks-token').catch(() => null)) === 'google'
  if (!shared && desktop) await desktop.google.taskSync.signOut()
  else if (!shared && isAndroid) await androidTaskSync.signOut()
  useStore.getState().setSettings({ googleTasks: false, googleTasksAccount: undefined })
}

// ── Google Tasks ────────────────────────────────────────────────────────────────────────────

async function ensureList(): Promise<string> {
  const known = useStore.getState().settings.googleTasksList
  if (known) {
    try {
      await api('Google Tasks', `${TASKS_API}/users/@me/lists/${encodeURIComponent(known)}`)
      return known
    } catch (e) {
      if (!(e instanceof GoogleError && e.status === 404)) throw e
    }
  }
  const lists = await api<{ items?: Array<{ id: string; title: string }> }>('Google Tasks', `${TASKS_API}/users/@me/lists?maxResults=100`)
  let id = lists.items?.find((l) => l.title === NAME)?.id
  id ??= (await api<{ id: string }>('Google Tasks', `${TASKS_API}/users/@me/lists`, { method: 'POST', body: JSON.stringify({ title: NAME }) })).id
  useStore.getState().setSettings({ googleTasksList: id })
  return id
}

async function remoteTasks(list: string): Promise<GTask[]> {
  const out: GTask[] = []
  let pageToken: string | undefined
  for (let page = 0; page < 50; page++) {
    const q = new URLSearchParams({ showCompleted: 'true', showHidden: 'true', showDeleted: 'true', maxResults: '100' })
    if (pageToken) q.set('pageToken', pageToken)
    const res = await api<{ items?: GTask[]; nextPageToken?: string }>('Google Tasks', `${TASKS_API}/lists/${encodeURIComponent(list)}/tasks?${q}`)
    out.push(...(res.items ?? []))
    pageToken = res.nextPageToken
    if (!pageToken) return out
  }
  // Not all of it: better to do nothing than to make twins of what wasn't read.
  throw new Error('Your Delta Notes list in Google Tasks is too long to read.')
}

/** Changes tasks without stamping them as edited (so they aren't sent straight back). */
function patchQuietly(patches: Map<string, Partial<Task>>, add: Task[] = [], drop: Set<string> = new Set()) {
  if (!patches.size && !add.length && !drop.size) return
  useStore.setState((s) => ({ tasks: [...s.tasks.filter((t) => !drop.has(t.id)).map((t) => (patches.has(t.id) ? { ...t, ...patches.get(t.id) } : t)), ...add] }))
}

async function syncTasks(): Promise<void> {
  const list = await ensureList()
  const base = `${TASKS_API}/lists/${encodeURIComponent(list)}/tasks`
  const remote = await remoteTasks(list)
  const { tasks, settings } = useStore.getState()
  const ops = planTasks(tasks, remote, settings.googleGone)
  const patches = new Map<string, Partial<Task>>()
  const add: Task[] = []
  const drop = new Set<string>()
  const link = (id: string, gid: string, at: number) => patches.set(id, { ...patches.get(id), google: { id: gid, at } })
  for (const op of ops) {
    if (op.kind === 'create') {
      const g = await api<GTask>('Google Tasks', base, { method: 'POST', body: JSON.stringify(toGoogle(op.task)) })
      link(op.task.id, g.id, Math.max(Date.parse(g.updated) || Date.now(), op.task.updatedAt))
    } else if (op.kind === 'update') {
      try {
        const g = await api<GTask>('Google Tasks', `${base}/${encodeURIComponent(op.gid)}`, { method: 'PATCH', body: JSON.stringify(toGoogle(op.task)) })
        link(op.task.id, g.id, Math.max(Date.parse(g.updated) || Date.now(), op.task.updatedAt))
      } catch (e) {
        if (!(e instanceof GoogleError && e.status === 404)) throw e
        const g = await api<GTask>('Google Tasks', base, { method: 'POST', body: JSON.stringify(toGoogle(op.task)) })
        link(op.task.id, g.id, Math.max(Date.parse(g.updated) || Date.now(), op.task.updatedAt))
      }
    } else if (op.kind === 'delete') {
      await api('Google Tasks', `${base}/${encodeURIComponent(op.gid)}`, { method: 'DELETE' }).catch((e) => {
        if (!(e instanceof GoogleError && (e.status === 404 || e.status === 410))) throw e
      })
    } else if (op.kind === 'unlink') {
      patches.set(op.id, { ...patches.get(op.id), google: null })
    } else if (op.kind === 'apply') {
      const t = tasks.find((x) => x.id === op.id)!
      const at = Math.max(Date.parse(op.g.updated) || 0, t.updatedAt) + 1
      patches.set(op.id, { ...fromGoogle(op.g, t), google: { id: op.g.id, at }, updatedAt: at })
    } else if (op.kind === 'import') {
      const at = Date.parse(op.g.updated) || Date.now()
      add.push({ id: uid(), createdAt: at, updatedAt: at, ...fromGoogle(op.g), title: op.g.title ?? '', done: op.g.status === 'completed', google: { id: op.g.id, at } })
    } else if (op.kind === 'drop') drop.add(op.id)
  }
  patchQuietly(patches, add, drop)
  // Every deleted twin is dealt with now (deleted, or not in Google any more).
  if (settings.googleGone.length) {
    const handled = new Set(settings.googleGone)
    useStore.getState().setSettings({ googleGone: useStore.getState().settings.googleGone.filter((id) => !handled.has(id)) })
  }
}

// ── Running ─────────────────────────────────────────────────────────────────────────────────

let running: Promise<void> | null = null
let again = false

/** Syncs now (or right after the run that's going). */
export function syncGoogleTasks(): Promise<void> {
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    const s = useStore.getState().settings
    if (!GOOGLE_TASKS || !s.googleTasks || !googleTasksSignedIn()) return
    useGoogleTasks.setState({ busy: true })
    const error = await syncTasks().then(
      () => undefined,
      (e) => message(e)
    )
    useGoogleTasks.setState({ busy: false, error, lastRun: error ? useGoogleTasks.getState().lastRun : Date.now() })
  })().finally(() => {
    running = null
    if (again) {
      again = false
      void syncGoogleTasks()
    }
  })
  return running
}

const message = (e: unknown): string => (e instanceof GoogleSignedOut ? 'Signed out of Google. Sign in again in Settings → Tasks.' : (e as Error).message || 'Google didn’t answer.')

let started = false
let timer: ReturnType<typeof setTimeout> | null = null

/** Keeps Google up to date in the background (call once the store has loaded). */
export function startGoogleTasks(): void {
  if (started || !GOOGLE_TASKS) return
  started = true
  const soon = (ms: number) => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => void syncGoogleTasks(), ms)
  }
  useStore.subscribe((s, prev) => {
    if (s.tasks !== prev.tasks) soon(4000)
    else if (s.settings.googleTasks !== prev.settings.googleTasks) soon(300)
  })
  soon(3000)
  setInterval(() => void syncGoogleTasks(), 5 * 60_000)
  window.addEventListener('focus', () => soon(1000))
}
