import { AlarmClock, Bell, Check, ChevronRight, Flag, Link2, ListChecks, Maximize2, Plus, Repeat, Trash2 } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { NoteChip } from './TaskNotes'
import { useRef, useState } from 'react'
import { allowReminders } from '../lib/reminders'
import { isPhone } from '../lib/phone'
import { openExternal } from '../lib/storage'
import { useStore } from '../lib/store'
import { addDays, attachedNotes, colorHex, dayLabel, groupTasks, linkName, PRIORITIES, progress, REPEATS, timeLabel, today } from '../lib/tasks'
import type { Task } from '../lib/types'
import { useUi } from '../lib/ui'
import { toast } from './overlays'
import { openCard } from './Board'
import { DateField, RepeatField, Tally, TimeField } from './Pickers'
import { TitleField } from './TitleField'

// The pieces of Tasks shared by the sidebar's list and the calendar's day list: adding a task, a
// task's row (tick, flag, open in place) and its editor.

export function AllTasks({ tasks, searching }: { tasks: Task[]; searching?: boolean }) {
  const groups = groupTasks(tasks)
  const [showDone, setShowDone] = useState(false)
  const done = showDone || searching
  return (
    <section className="day-list is-all">
      <AddTask day={null} />
      {groups.map((g) =>
        g.id === 'done' ? (
          <div key={g.id}>
            <button className="task-group-label is-toggle" onClick={() => setShowDone(!showDone)}>
              <ChevronRight size={12} className={done ? 'is-open' : ''} /> Completed <span className="task-group-count">{g.tasks.length}</span>
            </button>
            {done && (
              <>
                {g.tasks.map((t) => (
                  <TaskRow key={t.id} task={t} showDate open />
                ))}
                <button className="tasks-clear" onClick={() => clearCompleted(g.tasks)}>
                  Clear Completed
                </button>
              </>
            )}
          </div>
        ) : (
          <div key={g.id}>
            <div className={`task-group-label${g.id === 'overdue' ? ' is-overdue' : ''}`}>
              {g.label} <span className="task-group-count">{g.tasks.length}</span>
            </div>
            {g.tasks.map((t) => (
              <TaskRow key={t.id} task={t} showDate={g.id !== 'today' && g.id !== 'tomorrow' && g.id !== 'someday'} open />
            ))}
          </div>
        )
      )}
      {!groups.length && <div className="tasks-empty">{searching ? 'No matching tasks.' : 'No tasks yet. Add one above, or pick a day on the calendar.'}</div>}
    </section>
  )
}

function clearCompleted(done: Task[]) {
  useStore.getState().deleteTasks(done.map((t) => t.id))
  toast(`Cleared ${done.length} completed task${done.length === 1 ? '' : 's'}`, { label: 'Undo', run: () => useStore.getState().restoreTasks(done) })
}

export function AddTask({ day }: { day: string | null }) {
  const [title, setTitle] = useState('')
  const [time, setTime] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const add = () => {
    if (!title.trim()) return
    useStore.getState().addTask({ title, date: day, time: day && time ? time : null })
    if (day && time) void allowReminders()
    setTitle('')
    setTime('')
    input.current?.focus()
  }
  return (
    <div className="task-add">
      <Plus size={16} className="task-add-icon" />
      <input
        ref={input}
        value={title}
        placeholder={day ? `Add a task for ${dayLabel(day).replace(/^(Today|Tomorrow|Yesterday)$/, (s) => s.toLowerCase())}…` : 'Add a task…'}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') add()
          if (e.key === 'Escape') setTitle('')
        }}
      />
      {day && (
        <TimeField value={time || null} onChange={(t) => setTime(t ?? '')} className="is-compact" title="Remind me at" />
      )}
      <button className="btn btn-primary btn-small" disabled={!title.trim()} onClick={add}>
        Add
      </button>
    </div>
  )
}

/** A task's link: its site's name; clicking opens it (not the task). */
export function LinkChip({ url }: { url: string }) {
  return (
    <a
      className="task-link"
      href={url}
      title={url}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        openExternal(url)
      }}
    >
      <Link2 size={10} /> {linkName(url)}
    </a>
  )
}

/** A card's labels, priority, link and checklist, as small chips (the list rows and the Board). */
export function TaskBadges({ task }: { task: Task }) {
  const labels = useStore((s) => s.settings.taskLabels)
  const [done, total] = progress(task)
  const prio = PRIORITIES.find(([p]) => p === task.priority)
  const mine = (task.labels ?? []).map((id) => labels.find((l) => l.id === id)).filter((l): l is NonNullable<typeof l> => Boolean(l))
  const notes = useStore(useShallow((s) => attachedNotes(task, s.notes)))
  if (!prio && !mine.length && !total && !task.link && !notes.length) return null
  return (
    <span className="task-badges">
      {prio && (
        <span className="task-prio" title={prio[1]} style={{ '--c': colorHex(prio[2]) } as React.CSSProperties}>
          <Tally priority={prio[0]} size={10} />
        </span>
      )}
      {mine.map((l) => (
        <span key={l.id} className="task-label" style={{ '--c': colorHex(l.color) } as React.CSSProperties}>
          {l.name}
        </span>
      ))}
      {task.link && <LinkChip url={task.link} />}
      {notes.map((n) => (
        <NoteChip key={n.id} note={n} />
      ))}
      {total > 0 && (
        <span className={`task-check-count${done === total ? ' is-all' : ''}`}>
          <ListChecks size={11} /> {done}/{total}
        </span>
      )}
    </span>
  )
}

/** `open`: a click opens the whole task (openCard), as on the Board; the sidebar's list does this
 *  everywhere (user's request, 2026-12-31), the calendar's day list only on a phone. */
export function TaskRow({ task, showDate, open }: { task: Task; showDate?: boolean; open?: boolean }) {
  const [editing, setEditing] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const store = useStore.getState()
  const overdue = !task.done && task.date && task.date < today()

  const toggle = () => {
    if (!task.done && !task.repeat) {
      // A moment to see the tick before it moves down.
      setLeaving(true)
      setTimeout(() => store.toggleTask(task.id), 260)
    } else store.toggleTask(task.id)
  }

  return (
    <div className={`task${task.done ? ' is-done' : ''}${leaving ? ' is-leaving' : ''}${editing ? ' is-editing' : ''}`}>
      <div className="task-row">
        <button className={`task-check${task.done || leaving ? ' is-on' : ''}`} onClick={toggle} title={task.done ? 'Mark as not done' : 'Mark as done'}>
          {(task.done || leaving) && <Check size={12} strokeWidth={3} />}
        </button>
        <button
          className="task-main"
          onClick={() => {
            // The calendar goes to its day.
            if (task.date && !editing) useUi.setState({ taskDay: task.date })
            // A phone (full screen) and the sidebar open the whole task.
            if (open || isPhone()) return openCard(task.id)
            setEditing(!editing)
          }}
        >
          <span className="task-title">{task.title || 'Untitled'}</span>
          {(task.time || task.repeat || (showDate && task.date) || task.notes) && (
            <span className="task-meta">
              {showDate && task.date && <span className={overdue ? 'is-overdue' : ''}>{dayLabel(task.date)}</span>}
              {task.time && (
                <span>
                  {task.alarm ? <AlarmClock size={11} /> : <Bell size={11} />} {timeLabel(task.time)}
                </span>
              )}
              {task.repeat && (
                <span>
                  <Repeat size={11} /> {REPEATS.find(([r]) => r === task.repeat)?.[1]}
                </span>
              )}
              {task.notes && <span className="task-notes-preview">{task.notes.split('\n')[0]}</span>}
            </span>
          )}
          <TaskBadges task={task} />
        </button>
        <button className={`task-flag${task.flagged ? ' is-on' : ''}`} title={task.flagged ? 'Unflag' : 'Flag'} onClick={() => store.updateTask(task.id, { flagged: !task.flagged })}>
          <Flag size={14} fill={task.flagged ? 'currentColor' : 'none'} />
        </button>
      </div>
      {editing && <TaskEditor task={task} onDone={() => setEditing(false)} />}
    </div>
  )
}

function TaskEditor({ task, onDone }: { task: Task; onDone: () => void }) {
  const store = useStore.getState()
  const set = (patch: Partial<Task>) => store.updateTask(task.id, patch)
  const remove = () => {
    store.deleteTasks([task.id])
    toast('Task deleted', { label: 'Undo', run: () => useStore.getState().restoreTasks([task]) })
  }
  return (
    <div className="task-editor">
      <TitleField className="field task-edit-title" value={task.title} placeholder="Title" autoFocus enterKeyHint="done" onChange={(title) => set({ title })} onEnter={onDone} onKeyDown={(e) => e.key === 'Escape' && onDone()} />
      <textarea className="field task-edit-notes" value={task.notes ?? ''} placeholder="Notes" rows={2} onChange={(e) => set({ notes: e.target.value || undefined })} />
      <div className="task-edit-row">
        <DateField value={task.date ?? null} onChange={(d) => set({ date: d, ...(d ? {} : { time: null, repeat: null }) })} />
        <TimeField
          value={task.time ?? null}
          alarm={task.alarm}
          onAlarm={(on) => set({ alarm: on || undefined })}
          disabled={!task.date}
          title={task.date ? 'Remind me at' : 'Pick a day first'}
          onChange={(t) => {
            set({ time: t })
            if (t) void allowReminders()
          }}
        />
        <RepeatField value={task.repeat ?? null} disabled={!task.date} none="Never" onChange={(r) => set({ repeat: r })} />
      </div>
      <div className="task-edit-row">
        <div className="task-quick">
          {[
            ['Today', today()],
            ['Tomorrow', addDays(today(), 1)],
            ['Next Week', addDays(today(), 7)]
          ].map(([label, d]) => (
            <button key={label} className={`chip${task.date === d ? ' is-on' : ''}`} onClick={() => set({ date: d })}>
              {label}
            </button>
          ))}
          <button className={`chip${!task.date ? ' is-on' : ''}`} onClick={() => set({ date: null, time: null, repeat: null })}>
            No Date
          </button>
        </div>
        <span className="tb-flex" />
        <button className="tb-btn" title="All details (labels, priority, checklist…)" onClick={() => openCard(task.id)}>
          <Maximize2 size={15} />
        </button>
        <button className="tb-btn" title="Delete task" onClick={remove}>
          <Trash2 size={15} />
        </button>
        <button className="btn btn-small" onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  )
}
