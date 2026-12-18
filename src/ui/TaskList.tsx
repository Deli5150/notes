import { CalendarDays, KanbanSquare, Search, X } from 'lucide-react'
import { useState } from 'react'
import { usePhone } from '../lib/phone'
import { useStore } from '../lib/store'
import { useUi } from '../lib/ui'
import { AllTasks } from './TaskParts'

// The sidebar in Tasks mode: every task, by when it's due (Overdue, Today, Tomorrow, Next 7 Days,
// Later, No Date, Completed), with a box to add one and a filter. On a phone, Calendar and Board
// open the card.

export function TaskList() {
  const phone = usePhone()
  const tasks = useStore((s) => s.tasks)
  const [q, setQ] = useState('')
  const query = q.trim().toLowerCase()
  const shown = query ? tasks.filter((t) => `${t.title}\n${t.notes ?? ''}`.toLowerCase().includes(query)) : tasks
  const open = (taskMode: 'calendar' | 'board') => useUi.setState({ taskMode, phoneNote: true })
  return (
    <div className="task-sidebar">
      <div className="search-field">
        <Search size={14} />
        <input placeholder="Search tasks" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setQ('')} />
        {q && (
          <button onClick={() => setQ('')} title="Clear">
            <X size={11} />
          </button>
        )}
      </div>
      {phone && (
        <div className="task-views">
          <button onClick={() => open('calendar')}>
            <CalendarDays size={18} /> Calendar
          </button>
          <button onClick={() => open('board')}>
            <KanbanSquare size={18} /> Board
          </button>
        </div>
      )}
      <div className="task-sidebar-list">
        <AllTasks tasks={shown} searching={Boolean(query)} />
      </div>
    </div>
  )
}
