import { AlarmClock, Bell, CalendarDays, ChevronDown, Flag, Link2, Repeat, Signal, Tag, X } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { allowReminders } from '../lib/reminders'
import { desktop } from '../lib/storage'
import { useStore } from '../lib/store'
import { colorHex, dayLabel, linkName, PRIORITIES, REPEATS, timeLabel } from '../lib/tasks'
import { applyTheme } from '../lib/themes'
import type { TaskPriority, TaskRepeat } from '../lib/types'
import { useUi } from '../lib/ui'
import { startWindowSync } from '../lib/windows'
import { openDialog, OverlayHost, toast } from './overlays'
import { DateMenu, Drop, DropItem, LinkMenu, Tally, TimeMenu } from './Pickers'
import { FormAttachedNotes } from './TaskNotes'
import { TitleField } from './TitleField'

// Making a task in one go: the Quick Task panel (⌃⌘T from anywhere on the desktop, a window of its
// own made by desktop/main.cjs createTaskWin) and the same form as a dialog in the app (the big
// New Task button in Tasks, ⌘N there, and on Android). Each option is one button with a
// dropdown (Pickers.tsx Drop), so the form stays short; the day has a round mini calendar.

const MOD = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform) ? '⌘' : 'Ctrl+'

type Open = 'date' | 'time' | 'repeat' | 'priority' | 'labels' | 'link' | null

/** One option's button: what's picked (or its name), and a caret. */
function Pick({ icon, text, set, open, color, onClick }: { icon: ReactNode; text: string; set: boolean; open: boolean; color?: string; onClick: (e: React.MouseEvent<HTMLElement>) => void }) {
  return (
    <button className={`pick${set ? ' is-set' : ''}${open ? ' is-open' : ''}`} style={color ? ({ '--c': color } as React.CSSProperties) : undefined} onClick={onClick}>
      {icon}
      <span>{text}</span>
      <ChevronDown size={12} className="pick-caret" />
    </button>
  )
}

export function TaskForm({ day: startDay, noteIds: startNotes, onDone, onCancel, panel }: { day?: string | null; noteIds?: string[]; onDone: (day: string | null) => void; onCancel: () => void; panel?: boolean }) {
  const labels = useStore(useShallow((s) => s.settings.taskLabels))
  const [title, setTitle] = useState('')
  const [notes, setNotes] = useState('')
  const [day, setDay] = useState<string | null>(startDay ?? null)
  const [time, setTime] = useState('')
  const [alarm, setAlarm] = useState(false)
  const [repeat, setRepeat] = useState<TaskRepeat | ''>('')
  const [priority, setPriority] = useState<TaskPriority | ''>('')
  const [flagged, setFlagged] = useState(false)
  const [chosen, setChosen] = useState<string[]>([])
  const [link, setLink] = useState<string | null>(null)
  const [noteIds, setNoteIds] = useState<string[]>(startNotes ?? [])
  const [open, setOpen] = useState<Open>(null)
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const input = useRef<HTMLTextAreaElement>(null)

  useEffect(() => input.current?.focus(), [])

  const toggle = (which: Open, e: React.MouseEvent<HTMLElement>) => {
    setAnchor(e.currentTarget)
    setOpen(open === which ? null : which)
  }
  const close = () => setOpen(null)

  const add = () => {
    if (!title.trim()) return input.current?.focus()
    useStore.getState().addTask({
      title,
      notes: notes.trim() ? notes : undefined,
      date: day,
      time: day && time ? time : null,
      alarm: day && time && alarm ? true : undefined,
      repeat: day && repeat ? repeat : null,
      priority: priority || null,
      flagged: flagged || undefined,
      labels: chosen.length ? chosen : undefined,
      link: link ?? undefined,
      noteIds: noteIds.length ? noteIds : undefined
    })
    if (day && time) void allowReminders()
    onDone(day)
  }

  const prio = PRIORITIES.find(([p]) => p === priority)
  const mine = labels.filter((l) => chosen.includes(l.id))
  const pickDay = (d: string | null) => {
    setDay(d)
    if (!d) {
      setTime('')
      setRepeat('')
    }
    close()
  }

  let drop: ReactNode = null
  if (open === 'link')
    drop = (
      <LinkMenu
        value={link}
        onPick={(l) => {
          setLink(l)
          close()
        }}
      />
    )
  else if (open === 'date') drop = <DateMenu value={day} onPick={pickDay} />
  else if (open === 'time')
    drop = (
      <TimeMenu
        value={time || null}
        alarm={alarm}
        onAlarm={setAlarm}
        onPick={(t, done = true) => {
          setTime(t ?? '')
          if (done) close()
        }}
      />
    )
  else if (open === 'repeat')
    drop = (
      <>
        {[['', 'Doesn’t Repeat'] as [TaskRepeat | '', string], ...REPEATS].map(([r, name]) => (
          <DropItem
            key={r}
            label={name}
            on={repeat === r}
            onClick={() => {
              setRepeat(r)
              close()
            }}
          />
        ))}
      </>
    )
  else if (open === 'priority')
    drop = (
      <>
        {PRIORITIES.map(([p, name, color]) => (
          <DropItem
            key={p}
            label={name}
            icon={<Tally priority={p} color={colorHex(color)} />}
            on={priority === p}
            onClick={() => {
              setPriority(p)
              close()
            }}
          />
        ))}
        {priority && (
          <>
            <div className="drop-sep" />
            <DropItem
              label="No Priority"
              onClick={() => {
                setPriority('')
                close()
              }}
            />
          </>
        )}
      </>
    )
  else if (open === 'labels')
    // Stays open: several can be picked.
    drop = labels.length ? (
      labels.map((l) => <DropItem key={l.id} label={l.name} icon={<span className="drop-dot" style={{ background: colorHex(l.color) }} />} on={chosen.includes(l.id)} onClick={() => setChosen(chosen.includes(l.id) ? chosen.filter((x) => x !== l.id) : [...chosen, l.id])} />)
    ) : (
      <div className="drop-empty">No labels yet. Make some on the Board.</div>
    )

  return (
    <div
      className={`task-form${panel ? ' is-panel' : ''}`}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          if (open) close()
          else onCancel()
        } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
          e.preventDefault()
          add()
        }
      }}
    >
      <div className="task-form-head">
        <span className="task-form-check" />
        <TitleField ref={input} className="task-form-title" value={title} placeholder="New task" enterKeyHint="done" onChange={setTitle} onEnter={add} />
        <button className={`task-form-flag${flagged ? ' is-on' : ''}`} title={flagged ? 'Flagged' : 'Flag'} onClick={() => setFlagged(!flagged)}>
          <Flag size={15} fill={flagged ? 'currentColor' : 'none'} />
        </button>
      </div>
      <textarea className="task-form-notes" value={notes} placeholder="Notes" rows={2} onChange={(e) => setNotes(e.target.value)} />
      <FormAttachedNotes ids={noteIds} onChange={setNoteIds} />

      <div className="task-form-picks">
        <Pick open={open === 'date'} onClick={(e) => toggle('date', e)} icon={<CalendarDays size={14} />} text={day ? dayLabel(day) : 'Date'} set={Boolean(day)} />
        {day && <Pick open={open === 'time'} onClick={(e) => toggle('time', e)} icon={time && alarm ? <AlarmClock size={14} /> : <Bell size={14} />} text={time ? timeLabel(time) : 'Remind Me'} set={Boolean(time)} />}
        {day && <Pick open={open === 'repeat'} onClick={(e) => toggle('repeat', e)} icon={<Repeat size={14} />} text={repeat ? (REPEATS.find(([r]) => r === repeat)?.[1] ?? 'Repeat') : 'Repeat'} set={Boolean(repeat)} />}
        <Pick open={open === 'priority'} onClick={(e) => toggle('priority', e)} icon={prio ? <Tally priority={prio[0]} color={colorHex(prio[2])} /> : <Signal size={14} />} text={prio ? prio[1] : 'Priority'} set={Boolean(prio)} color={prio ? colorHex(prio[2]) : undefined} />
        <Pick open={open === 'labels'} onClick={(e) => toggle('labels', e)} icon={<Tag size={14} />} text={mine.length ? mine.map((l) => l.name).join(', ') : 'Labels'} set={mine.length > 0} />
        <Pick open={open === 'link'} onClick={(e) => toggle('link', e)} icon={<Link2 size={14} />} text={link ? linkName(link) : 'Link'} set={Boolean(link)} />
        {day && (
          <button className="pick pick-clear" title="No date" onClick={() => pickDay(null)}>
            <X size={13} />
          </button>
        )}
      </div>

      <div className="task-form-foot">
        {panel && (
          <button className="task-form-link" onClick={() => desktop?.quickTask.openTasks(day)}>
            Open Tasks
          </button>
        )}
        <span className="tb-flex" />
        <button className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn btn-primary" disabled={!title.trim()} onClick={add} title={`${MOD}Return`}>
          Add Task
        </button>
      </div>
      {open && anchor && drop && (
        <Drop anchor={anchor} onClose={close} grow={panel}>
          {drop}
        </Drop>
      )}
    </div>
  )
}

/** The New Task dialog in the app, on `day` if given (else the day picked in Tasks, if one), with
 *  notes attached if given (a note's menu → Attach to Task → New Task). */
export function newTask(day?: string | null, opts: { noteIds?: string[] } = {}): void {
  const ui = useUi.getState()
  const start = day !== undefined ? day : ui.tasks && ui.taskMode === 'calendar' ? ui.taskDay : null
  openDialog((close) => (
    <TaskForm
      day={start}
      noteIds={opts.noteIds}
      onCancel={close}
      onDone={(d) => {
        close()
        toast(d ? `Task added for ${dayLabel(d).replace(/^(Today|Tomorrow)$/, (x) => x.toLowerCase())}` : 'Task added')
      }}
    />
  ))
}

/** The page in the Quick Task window (desktop/main.cjs #task). It asks to grow to fit a dropdown. */
export function QuickTaskWindow() {
  const loaded = useStore((s) => s.loaded)
  const theme = useStore(useShallow((s) => [s.settings.theme, s.settings.appearance, s.settings.translucent] as const))
  const [round, setRound] = useState(0)

  useEffect(() => {
    void useStore.getState().hydrate()
    startWindowSync()
    document.body.classList.add('is-float-window', 'is-task-window')
    // A fresh form each time it's shown.
    return desktop?.quickTask.onShown(() => setRound((r) => r + 1))
  }, [])

  useEffect(() => {
    applyTheme(theme[0], theme[1], theme[2] && Boolean(desktop?.translucency))
  }, [theme])

  // The window is as tall as the form, or the open dropdown under it.
  useEffect(() => {
    if (!loaded) return
    let last = 0
    const fit = () => {
      const bottoms = [...document.querySelectorAll('.task-form, .drop')].map((el) => el.getBoundingClientRect().bottom)
      const h = Math.ceil(Math.max(0, ...bottoms) + 14)
      if (h > 40 && Math.abs(h - last) > 1) {
        last = h
        desktop?.quickTask.resize(h)
      }
    }
    const obs = new ResizeObserver(fit)
    const watch = () => document.querySelectorAll('.task-form, .drop').forEach((el) => obs.observe(el))
    const mo = new MutationObserver(() => {
      watch()
      requestAnimationFrame(fit)
    })
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] })
    watch()
    fit()
    return () => {
      obs.disconnect()
      mo.disconnect()
    }
  }, [loaded])

  if (!loaded) return null
  return (
    <div className="quick-task">
      <div className="quick-task-bar">
        <span>Quick Task</span>
        <span className="quick-task-keys">esc</span>
      </div>
      <TaskForm key={round} panel onCancel={() => desktop?.quickTask.hide()} onDone={() => desktop?.quickTask.hide()} />
      <OverlayHost />
    </div>
  )
}
