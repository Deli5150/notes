import { Check, FileText, ListPlus, ListTodo, Lock, Plus, Search, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { isPhone } from '../lib/phone'
import { noteById, useStore } from '../lib/store'
import { attachedNotes, dayLabel, openTasks, timeLabel, toggleNotes } from '../lib/tasks'
import { DEFAULT_FOLDER, type Note, type Task } from '../lib/types'
import { useUi } from '../lib/ui'
import { openDialog, toast, type MenuItem } from './overlays'
import { newTask } from './QuickTask'

// Notes attached to tasks (task.noteIds, user's request 2026-12-26): a task's details screen has
// Attach Note (a searchable list of notes), a note's menu has Attach to Task, and each attached
// note is a chip on the task that opens it.

const noteName = (n: Note) => n.title || 'New Note'

/** Opens an attached note in Notes (leaving Tasks), in its folder if a different folder is showing. */
export function openAttachedNote(id: string, before?: () => void): void {
  const note = noteById(id)
  if (!note || note.deletedAt) return toast('That note was deleted')
  before?.()
  const ui = useUi.getState()
  const source = ui.source
  if (source.kind === 'trash' || (source.kind === 'folder' && source.id !== note.folderId)) ui.select({ kind: 'folder', id: note.folderId || DEFAULT_FOLDER })
  useUi.getState().open(id)
  if (isPhone()) useUi.setState({ phoneNote: true })
}

/** An attached note on a task: its title; clicking opens it (not the task). */
export function NoteChip({ note, onOpen, onRemove }: { note: Note; onOpen?: () => void; onRemove?: () => void }) {
  return (
    <span className="task-note-chip">
      <button
        className="task-link is-note"
        title={`Open “${noteName(note)}”`}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          openAttachedNote(note.id, onOpen)
        }}
      >
        {note.locked ? <Lock size={10} /> : <FileText size={10} />} <span>{noteName(note)}</span>
      </button>
      {onRemove && (
        <button className="task-note-remove" title="Detach this note" aria-label={`Detach ${noteName(note)}`} onClick={onRemove}>
          <X size={11} />
        </button>
      )}
    </span>
  )
}

interface PickItem {
  id: string
  label: string
  sub?: string
  icon?: ReactNode
  checked?: boolean
}

/** A list to pick one thing from, with a search field (notes or tasks). Resolves with its id, or null. */
function pickFrom(opts: { title: string; placeholder: string; empty: string; items: PickItem[]; extra?: { label: string; icon: ReactNode; id: string } }): Promise<string | null> {
  return new Promise((resolve) => {
    let done = false
    const finish = (id: string | null, close: () => void) => {
      if (done) return
      done = true
      close()
      resolve(id)
    }
    // Closed by tapping outside it instead: nothing is picked and this never resolves, which is fine.
    openDialog((close) => <PickList {...opts} pick={(id) => finish(id, close)} />)
  })
}

function PickList({ title, placeholder, empty, items, extra, pick }: { title: string; placeholder: string; empty: string; items: PickItem[]; extra?: { label: string; icon: ReactNode; id: string }; pick: (id: string | null) => void }) {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? items.filter((it) => `${it.label} ${it.sub ?? ''}`.toLowerCase().includes(q)) : items
  }, [items, query])
  useEffect(() => {
    // On a phone the keyboard would cover half the list: search only when asked.
    if (!isPhone()) input.current?.focus()
  }, [])
  useEffect(() => setIndex(0), [query])
  return (
    <div
      className="picker"
      onKeyDown={(e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          setIndex((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % Math.max(1, list.length))
        } else if (e.key === 'Enter' && list[index]) {
          e.preventDefault()
          pick(list[index].id)
        } else if (e.key === 'Escape') pick(null)
      }}
    >
      <div className="picker-head">
        <div className="picker-title">{title}</div>
        <button className="tb-btn" title="Close" onClick={() => pick(null)}>
          <X size={16} />
        </button>
      </div>
      <label className="search-field picker-search">
        <Search size={14} />
        <input ref={input} value={query} placeholder={placeholder} onChange={(e) => setQuery(e.target.value)} />
      </label>
      <div className="picker-list">
        {extra && !query && (
          <button className="picker-item is-extra" onClick={() => pick(extra.id)}>
            <span className="picker-icon">{extra.icon}</span>
            <span className="picker-label">{extra.label}</span>
          </button>
        )}
        {list.map((it, i) => (
          <button key={it.id} className={`picker-item${i === index ? ' is-on' : ''}`} onMouseEnter={() => setIndex(i)} onClick={() => pick(it.id)}>
            <span className="picker-icon">{it.icon}</span>
            <span className="picker-text">
              <span className="picker-label">{it.label}</span>
              {it.sub && <span className="picker-sub">{it.sub}</span>}
            </span>
            {it.checked && <Check size={15} className="picker-check" />}
          </button>
        ))}
        {!list.length && <div className="picker-empty">{empty}</div>}
      </div>
    </div>
  )
}

/** Picks a note to attach (notes already on the task are left out). */
function pickNote(exclude: string[]): Promise<string | null> {
  const { notes, folders } = useStore.getState()
  const folderName = (id: string) => (id === DEFAULT_FOLDER ? 'Unfiled' : folders.find((f) => f.id === id)?.name)
  const items = notes
    .filter((n) => !n.deletedAt && !n.external && !exclude.includes(n.id))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((n) => ({ id: n.id, label: noteName(n), sub: folderName(n.folderId), icon: n.locked ? <Lock size={15} /> : <FileText size={15} /> }))
  return pickFrom({ title: 'Attach a Note', placeholder: 'Search notes', empty: 'No notes to attach', items })
}

const taskWhen = (t: Task) => (t.date ? `${dayLabel(t.date)}${t.time ? `, ${timeLabel(t.time)}` : ''}` : undefined)

/** Attaches the notes to a task (or takes them off it), and says so. */
function attachTo(task: Task, ids: string[]): void {
  const on = ids.every((id) => task.noteIds?.includes(id))
  useStore.getState().updateTask(task.id, { noteIds: toggleNotes(task, ids) })
  const what = ids.length === 1 ? 'Note' : `${ids.length} notes`
  toast(on ? `${what} detached from “${task.title}”` : `${what} attached to “${task.title}”`)
}

/** A note's menu → Attach to Task: a new task with it, or one of the tasks still to do (ticked when
 *  it's on one already; picking that again detaches it). */
export function attachToTaskMenu(notes: Note[]): MenuItem[] {
  const ids = notes.map((n) => n.id)
  const tasks = openTasks(useStore.getState().tasks)
  const on = (t: Task) => ids.every((id) => t.noteIds?.includes(id))
  const shown = tasks.slice(0, 8)
  return [
    { label: 'New Task…', icon: <ListPlus size={14} />, onClick: () => newTask(undefined, { noteIds: ids }) },
    ...(shown.length ? [{ separator: true } as MenuItem] : []),
    ...shown.map((t) => ({ label: t.title, checked: on(t), shortcut: t.date ? dayLabel(t.date) : undefined, onClick: () => attachTo(t, ids) })),
    ...(tasks.length > shown.length
      ? [
          { separator: true } as MenuItem,
          {
            label: 'All Tasks…',
            icon: <ListTodo size={14} />,
            onClick: () =>
              void pickFrom({
                title: 'Attach to a Task',
                placeholder: 'Search tasks',
                empty: 'No tasks match',
                items: tasks.map((t) => ({ id: t.id, label: t.title, sub: taskWhen(t), icon: <ListTodo size={15} />, checked: on(t) })),
                extra: { id: '+new', label: 'New Task…', icon: <ListPlus size={15} /> }
              }).then((id) => {
                if (id === '+new') return newTask(undefined, { noteIds: ids })
                const t = id && useStore.getState().tasks.find((x) => x.id === id)
                if (t) attachTo(t, ids)
              })
          }
        ]
      : [])
  ]
}

/** The task details screen's Notes: a chip per attached note, and Attach Note. */
export function CardAttachedNotes({ task, close }: { task: Task; close: () => void }) {
  const notes = useStore(useShallow((s) => attachedNotes(task, s.notes)))
  const set = (noteIds: string[] | undefined) => useStore.getState().updateTask(task.id, { noteIds })
  return (
    <div className="cd-notes">
      {notes.map((n) => (
        <NoteChip key={n.id} note={n} onOpen={close} onRemove={() => set(toggleNotes(task, [n.id]))} />
      ))}
      <button className="cd-chip is-add" onClick={() => void pickNote(task.noteIds ?? []).then((id) => id && set(toggleNotes(useStore.getState().tasks.find((t) => t.id === task.id) ?? task, [id])))}>
        <Plus size={12} /> Attach Note
      </button>
    </div>
  )
}

/** The New Task form's attached notes (from a note's menu → Attach to Task → New Task). */
export function FormAttachedNotes({ ids, onChange }: { ids: string[]; onChange: (ids: string[]) => void }) {
  const notes = useStore(useShallow((s) => attachedNotes({ noteIds: ids }, s.notes)))
  if (!notes.length) return null
  return (
    <div className="task-form-notes-list">
      {notes.map((n) => (
        <span key={n.id} className="task-note-chip">
          <span className="task-link is-note">
            <FileText size={10} /> <span>{noteName(n)}</span>
          </span>
          <button className="task-note-remove" title="Detach this note" aria-label={`Detach ${noteName(n)}`} onClick={() => onChange(ids.filter((x) => x !== n.id))}>
            <X size={11} />
          </button>
        </span>
      ))}
    </div>
  )
}
