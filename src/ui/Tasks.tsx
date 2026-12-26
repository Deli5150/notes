import { CalendarDays, ChevronLeft, ChevronRight, KanbanSquare } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { backToList, usePhone } from '../lib/phone'
import { useStore } from '../lib/store'
import { dayKey, dayLabel, monthGrid, parseDay, sortTasks, timeLabel, today, WEEK_START } from '../lib/tasks'
import type { Task } from '../lib/types'
import { useUi } from '../lib/ui'
import { Board } from './Board'
import { AddTask, TaskRow } from './TaskParts'

// Tasks, in the note's place while the sidebar shows the task list (TaskList.tsx): a month calendar
// with each day's tasks on it and the chosen day's list under it, or the Board (Board.tsx, kanban
// columns). A task with a time is a reminder (src/lib/reminders.ts). Opened from the sidebar's
// Notes | Tasks switch, View → Tasks, or a reminder.


const WEEKDAYS = Array.from({ length: 7 }, (_, i) => new Date(2023, 0, 1 + WEEK_START + i).toLocaleDateString(undefined, { weekday: 'short' }))

export function useTaskCount(): number {
  const tasks = useStore((s) => s.tasks)
  const [day, setDay] = useState(today())
  useEffect(() => {
    const t = setInterval(() => setDay(today()), 60_000)
    return () => clearInterval(t)
  }, [])
  return useMemo(() => tasks.filter((x) => !x.done && !x.archived && x.date && x.date <= day).length, [tasks, day])
}

export function TasksView() {
  const phone = usePhone()
  const tasks = useStore((s) => s.tasks)
  const mode = useUi((s) => s.taskMode)
  const day = useUi((s) => s.taskDay) ?? today()
  const [month, setMonth] = useState(() => {
    const d = parseDay(day)
    return { y: d.getFullYear(), m: d.getMonth() }
  })
  // A reminder (or the menu) opening another day: show its month.
  useEffect(() => {
    const d = parseDay(day)
    setMonth((cur) => (cur.y === d.getFullYear() && cur.m === d.getMonth() ? cur : { y: d.getFullYear(), m: d.getMonth() }))
  }, [day])

  const byDay = useMemo(() => {
    const map = new Map<string, Task[]>()
    for (const t of tasks) if (t.date && !t.archived) map.set(t.date, [...(map.get(t.date) ?? []), t])
    for (const [k, v] of map) map.set(k, sortTasks(v))
    return map
  }, [tasks])

  const setDay = (d: string) => useUi.setState({ taskDay: d })
  const shift = (n: number) => setMonth(({ y, m }) => ({ y: m + n < 0 ? y - 1 : m + n > 11 ? y + 1 : y, m: (m + n + 12) % 12 }))
  const goToday = () => {
    const t = new Date()
    setMonth({ y: t.getFullYear(), m: t.getMonth() })
    useUi.setState({ taskDay: dayKey(t), taskMode: 'calendar' })
  }
  // A phone's header has room for "Dec 2026", not "December 2026", beside its buttons.
  const title = new Date(month.y, month.m, 1).toLocaleDateString(undefined, { month: phone ? 'short' : 'long', year: 'numeric' })

  return (
    <div className={`tasks${phone ? ' is-phone' : ''}`}>
      <div className="tasks-head">
        {phone && (
          <button className="tb-btn" title="Back" onClick={backToList}>
            <ChevronLeft size={20} />
          </button>
        )}
        <div className="tasks-title">
          {mode === 'calendar' ? (
            <>
              <span className="tasks-month">{title}</span>
              <span className="tasks-nav">
                <button className="tb-btn" title="Previous month" onClick={() => shift(-1)}>
                  <ChevronLeft size={16} />
                </button>
                <button className="tb-btn" title="Next month" onClick={() => shift(1)}>
                  <ChevronRight size={16} />
                </button>
              </span>
            </>
          ) : (
            <span className="tasks-month">Board</span>
          )}
        </div>
        <span className="tb-flex" />
        {mode === 'calendar' && (
          <button className="btn btn-small" onClick={goToday}>
            Today
          </button>
        )}
        <div className="tb-seg is-wide">
          <button className={mode === 'calendar' ? 'is-on' : ''} onClick={() => useUi.setState({ taskMode: 'calendar' })} title="Calendar">
            <CalendarDays size={14} />
            {!phone && <span className="tasks-seg-label">Calendar</span>}
          </button>
          <button className={mode === 'board' ? 'is-on' : ''} onClick={() => useUi.setState({ taskMode: 'board' })} title="Board">
            <KanbanSquare size={14} />
            <span className="tasks-seg-label">Board</span>
          </button>
        </div>
      </div>
      {mode === 'calendar' ? (
        <div className="tasks-scroll">
          <Month year={month.y} month={month.m} selected={day} byDay={byDay} onPick={setDay} compact={phone} />
          <DayList day={day} tasks={byDay.get(day) ?? []} overdue={day === today() ? sortTasks(tasks.filter((t) => !t.done && !t.archived && t.date && t.date < day)) : []} />
        </div>
      ) : (
        <Board />
      )}
    </div>
  )
}

function Month({ year, month, selected, byDay, onPick, compact }: { year: number; month: number; selected: string; byDay: Map<string, Task[]>; onPick: (d: string) => void; compact: boolean }) {
  const days = monthGrid(year, month, WEEK_START)
  const t = today()
  const inMonth = `${year}-${String(month + 1).padStart(2, '0')}`
  // Six rows only when the month needs them.
  const shown = days.slice(35).some((d) => d.startsWith(inMonth)) ? days : days.slice(0, 35)
  return (
    <div className="cal">
      <div className="cal-weekdays">
        {WEEKDAYS.map((w) => (
          <span key={w}>{w}</span>
        ))}
      </div>
      <div className="cal-grid">
        {shown.map((d) => {
          const list = byDay.get(d) ?? []
          const open = list.filter((x) => !x.done)
          const cls = ['cal-day', d.startsWith(inMonth) ? '' : 'is-other', d === t ? 'is-today' : '', d === selected ? 'is-selected' : '', d < t && open.length ? 'has-overdue' : ''].filter(Boolean).join(' ')
          return (
            <button key={d} className={cls} onClick={() => onPick(d)} aria-label={`${dayLabel(d)}, ${list.length} task${list.length === 1 ? '' : 's'}`}>
              <span className="cal-num">{parseDay(d).getDate()}</span>
              {compact ? (
                list.length > 0 && (
                  <span className="cal-dots">
                    {list.slice(0, 3).map((x) => (
                      <i key={x.id} className={x.done ? 'is-done' : x.flagged ? 'is-flagged' : ''} />
                    ))}
                  </span>
                )
              ) : (
                <span className="cal-chips">
                  {list.slice(0, 3).map((x) => (
                    <span key={x.id} className={`cal-chip${x.done ? ' is-done' : ''}${x.flagged ? ' is-flagged' : ''}`}>
                      {x.time && <span className="cal-chip-time">{timeLabel(x.time).replace(/:00(?=\s|$)/, '')}</span>}
                      {x.title || 'Untitled'}
                    </span>
                  ))}
                  {list.length > 3 && <span className="cal-more">+{list.length - 3} more</span>}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function DayList({ day, tasks, overdue }: { day: string; tasks: Task[]; overdue: Task[] }) {
  const open = tasks.filter((t) => !t.done).length
  return (
    <section className="day-list">
      <div className="day-head">
        <span className="day-title">{dayLabel(day)}</span>
        {dayLabel(day) !== parseDay(day).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) && (
          <span className="day-sub">{parseDay(day).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</span>
        )}
        <span className="tb-flex" />
        {tasks.length > 0 && <span className="day-count">{open ? `${open} to do` : 'All done'}</span>}
      </div>
      <AddTask day={day} />
      {overdue.length > 0 && (
        <>
          <div className="task-group-label is-overdue">Overdue</div>
          {overdue.map((t) => (
            <TaskRow key={t.id} task={t} showDate />
          ))}
          {tasks.length > 0 && <div className="task-group-label">{dayLabel(day)}</div>}
        </>
      )}
      {tasks.map((t) => (
        <TaskRow key={t.id} task={t} />
      ))}
      {!tasks.length && !overdue.length && <div className="tasks-empty">Nothing planned. Add a task above.</div>}
    </section>
  )
}

