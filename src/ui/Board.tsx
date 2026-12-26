import { AlarmClock, Archive, ArchiveRestore, Bell, CalendarDays, Check, ChevronRight, Copy, ExternalLink, FileText, Filter, Flag, ImagePlus, ImageUp, ListChecks, MoreHorizontal, Pencil, Plus, Repeat, Search, Tag, Trash2, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { attachmentSrcSync, attachmentUrl, putBlob } from '../lib/attachments'
import { isPhone } from '../lib/phone'
import { allowReminders } from '../lib/reminders'
import { openExternal } from '../lib/storage'
import { useStore } from '../lib/store'
import { boardColumns, cleanLink, colorHex, columnOf, dayLabel, linkName, moveTo, PRIORITIES, progress, sortedOrders, TASK_COLORS, timeLabel, today, type BoardSort } from '../lib/tasks'
import { uid } from '../lib/defaults'
import type { Task, TaskColumn, TaskPriority } from '../lib/types'
import { confirm, menuUnder, openDialog, prompt, showMenu, toast, type MenuItem } from './overlays'
import { TaskBadges } from './TaskParts'
import { CardAttachedNotes } from './TaskNotes'
import { DateField, RepeatField, SelectField, Tally, TimeField } from './Pickers'
import { TitleField } from './TitleField'

// The Board: tasks as cards in columns (kanban). Columns (settings.taskColumns, synced) can be
// added, renamed, coloured, given a work-in-progress limit, made the Done column, sorted,
// collapsed, reordered by dragging and deleted. Cards are dragged between and within columns
// (mouse, or press and hold on a touch screen), opened for every detail (openCard), filtered by
// text, label and priority, and archived. A card in the Done column is a done task, and ticking a
// task off anywhere puts it there.

const columnsNow = () => useStore.getState().settings.taskColumns
const setColumns = (taskColumns: TaskColumn[]) => useStore.getState().setSettings({ taskColumns })
const updateColumn = (id: string, patch: Partial<TaskColumn>) => setColumns(columnsNow().map((c) => (c.id === id ? { ...c, ...patch } : c)))
/** Set for a moment after a drag ends, so letting go isn't also a click that opens the card. */
let justDragged = false

const cssColor = (name?: string) => ({ '--c': colorHex(name) }) as React.CSSProperties

type Drag =
  | { kind: 'card'; id: string; x: number; y: number; dx: number; dy: number; w: number; h: number; col: string; index: number }
  | { kind: 'column'; id: string; x: number; y: number; dx: number; dy: number; w: number; h: number; index: number }

interface Filters {
  text: string
  labels: string[]
  priorities: TaskPriority[]
}

export function Board() {
  const tasks = useStore((s) => s.tasks)
  const columns = useStore((s) => s.settings.taskColumns)
  const labels = useStore((s) => s.settings.taskLabels)
  const [filters, setFilters] = useState<Filters>({ text: '', labels: [], priorities: [] })
  const [drag, setDrag] = useState<Drag | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const board = useMemo(() => boardColumns(tasks, columns), [tasks, columns])
  const archived = tasks.filter((t) => t.archived).length

  const filtering = Boolean(filters.text.trim() || filters.labels.length || filters.priorities.length)
  const shows = (t: Task) => {
    const q = filters.text.trim().toLowerCase()
    if (q && !`${t.title}\n${t.notes ?? ''}`.toLowerCase().includes(q)) return false
    if (filters.labels.length && !filters.labels.some((l) => t.labels?.includes(l))) return false
    if (filters.priorities.length && !(t.priority && filters.priorities.includes(t.priority))) return false
    return true
  }

  // The scroll wheel anywhere but over a column (which scrolls its cards) moves along the columns.
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = root.current
    if (!el) return
    const wheel = (e: WheelEvent) => {
      const cols = scroller.current
      if (!cols || e.ctrlKey || (e.target as HTMLElement).closest('.board-col, .drop, input, textarea, select')) return
      // Sideways already (trackpads, shift-scroll): the browser does that itself.
      if (Math.abs(e.deltaX) >= Math.abs(e.deltaY) || cols.scrollWidth <= cols.clientWidth) return
      e.preventDefault()
      const by = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * cols.clientWidth : e.deltaY
      cols.scrollLeft += by
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])

  // ── Dragging (pointer events, so it works with touch too) ─────────────────────────────────
  const start = useRef<{ x: number; y: number; timer: ReturnType<typeof setTimeout> | null; begin: (x: number, y: number) => void; touch: boolean } | null>(null)
  const dragRef = useRef<Drag | null>(null)
  dragRef.current = drag

  useEffect(() => {
    // While dragging on a touch screen, the page mustn't scroll instead.
    const block = (e: TouchEvent) => dragRef.current && e.preventDefault()
    document.addEventListener('touchmove', block, { passive: false })
    return () => document.removeEventListener('touchmove', block)
  }, [])

  const target = (d: Drag, x: number, y: number): Partial<Drag> => {
    if (d.kind === 'column') {
      const heads = [...(scroller.current?.querySelectorAll<HTMLElement>('[data-colid]') ?? [])].filter((el) => el.dataset.colid !== d.id)
      let index = heads.length
      for (const [i, el] of heads.entries()) {
        const r = el.getBoundingClientRect()
        if (x < r.left + r.width / 2) {
          index = i
          break
        }
      }
      return { index }
    }
    const el = document.elementsFromPoint(x, y).find((e) => (e as HTMLElement).dataset?.colid) as HTMLElement | undefined
    if (!el) return {}
    const col = el.dataset.colid!
    const cards = [...el.querySelectorAll<HTMLElement>('[data-card]')].filter((c) => c.dataset.card !== d.id)
    let index = cards.length
    for (const [i, c] of cards.entries()) {
      const r = c.getBoundingClientRect()
      if (y < r.top + r.height / 2) {
        index = i
        break
      }
    }
    // Indexes are in the column's unfiltered list.
    const all = (board.get(col) ?? []).filter((t) => t.id !== d.id)
    const shown = all.filter(shows)
    const realIndex = index >= shown.length ? all.length : all.indexOf(shown[index])
    return { col, index: realIndex }
  }

  const onMove = (e: PointerEvent) => {
    const s = start.current
    if (!s) return
    const d = dragRef.current
    if (!d) {
      const far = Math.hypot(e.clientX - s.x, e.clientY - s.y) > 6
      if (s.touch) {
        // Touch: moving before the hold is a scroll.
        if (far && s.timer) {
          clearTimeout(s.timer)
          end()
        }
        return
      }
      if (far) s.begin(e.clientX, e.clientY)
      return
    }
    const next = { ...d, x: e.clientX, y: e.clientY, ...target(d, e.clientX, e.clientY) } as Drag
    setDrag(next)
    // Near the edges: scroll the board along.
    const r = scroller.current?.getBoundingClientRect()
    if (r && scroller.current) {
      if (e.clientX < r.left + 40) scroller.current.scrollLeft -= 14
      else if (e.clientX > r.right - 40) scroller.current.scrollLeft += 14
    }
  }

  const end = () => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onUp)
    window.removeEventListener('pointercancel', end)
    if (start.current?.timer) clearTimeout(start.current.timer)
    start.current = null
    setDrag(null)
  }

  const onUp = () => {
    const d = dragRef.current
    if (d) {
      justDragged = true
      setTimeout(() => (justDragged = false), 50)
    }
    if (d?.kind === 'card') {
      const task = useStore.getState().tasks.find((t) => t.id === d.id)
      if (task) {
        const before = columnOf(task, columns)
        const patch = moveTo(task, d.col, d.index, board, columns)
        useStore.getState().updateTask(task.id, patch)
        if (before !== d.col && patch.done === true && task.repeat) toast('Repeating task moved to Done: it won’t come back on its next day')
      }
    } else if (d?.kind === 'column') {
      const rest = columns.filter((c) => c.id !== d.id)
      rest.splice(d.index, 0, columns.find((c) => c.id === d.id)!)
      setColumns(rest)
    }
    end()
  }

  const press = (e: React.PointerEvent, kind: Drag['kind'], id: string, el: HTMLElement, col = '') => {
    if (e.button !== 0) return
    const r = el.getBoundingClientRect()
    const touch = e.pointerType === 'touch'
    const begin = (x: number, y: number) => {
      if (start.current?.timer) start.current.timer = null
      const index = kind === 'column' ? columns.findIndex((c) => c.id === id) : (board.get(col) ?? []).findIndex((t) => t.id === id)
      const d = { kind, id, x, y, dx: start.current!.x - r.left, dy: start.current!.y - r.top, w: r.width, h: r.height, col, index } as Drag
      setDrag({ ...d, ...target(d, x, y) } as Drag)
      if (touch) navigator.vibrate?.(15)
    }
    start.current = { x: e.clientX, y: e.clientY, timer: touch ? setTimeout(() => begin(start.current!.x, start.current!.y), 320) : null, begin, touch }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', end)
  }

  const addColumn = async () => {
    const name = await prompt({ title: 'New Column', placeholder: 'Name', ok: 'Add' })
    if (!name?.trim()) return
    const cols = columnsNow()
    const doneAt = cols.findIndex((c) => c.done)
    const col: TaskColumn = { id: uid(), name: name.trim(), color: TASK_COLORS[(cols.length * 3) % TASK_COLORS.length][0] }
    // New columns go before Done.
    setColumns(doneAt >= 0 ? [...cols.slice(0, doneAt), col, ...cols.slice(doneAt)] : [...cols, col])
    requestAnimationFrame(() => scroller.current?.querySelector(`[data-colid="${col.id}"]`)?.scrollIntoView({ behavior: 'smooth', inline: 'nearest' }))
  }

  const dragged = drag ? tasks.find((t) => t.id === drag.id) : null
  const shownColumns = drag?.kind === 'column' ? (() => {
    const rest = columns.filter((c) => c.id !== drag.id)
    rest.splice(drag.index, 0, columns.find((c) => c.id === drag.id)!)
    return rest
  })() : columns

  return (
    <div className={`board${drag ? ' is-dragging' : ''}`} ref={root}>
      <div className="board-bar">
        <label className="board-search">
          <Search size={13} />
          <input placeholder="Filter cards" value={filters.text} onChange={(e) => setFilters({ ...filters, text: e.target.value })} />
          {filters.text && (
            <button onClick={() => setFilters({ ...filters, text: '' })} title="Clear">
              <X size={11} />
            </button>
          )}
        </label>
        <button
          className={`btn btn-small board-filter${filters.labels.length || filters.priorities.length ? ' is-on' : ''}`}
          onClick={(e) =>
            menuUnder(e.currentTarget, [
              { header: true, label: 'Labels' },
              ...labels.map((l) => ({
                label: l.name,
                icon: <span className="menu-dot" style={{ background: colorHex(l.color) }} />,
                checked: filters.labels.includes(l.id),
                onClick: () => setFilters({ ...filters, labels: filters.labels.includes(l.id) ? filters.labels.filter((x) => x !== l.id) : [...filters.labels, l.id] })
              })),
              { separator: true },
              { header: true, label: 'Priority' },
              ...PRIORITIES.map(([p, name, color]) => ({
                label: name,
                icon: <Tally priority={p} color={colorHex(color)} />,
                checked: filters.priorities.includes(p),
                onClick: () => setFilters({ ...filters, priorities: filters.priorities.includes(p) ? filters.priorities.filter((x) => x !== p) : [...filters.priorities, p] })
              })),
              ...(filtering ? [{ separator: true }, { label: 'Clear Filters', onClick: () => setFilters({ text: '', labels: [], priorities: [] }) }] : [])
            ])
          }
        >
          <Filter size={13} /> Filter{filters.labels.length + filters.priorities.length ? ` (${filters.labels.length + filters.priorities.length})` : ''}
        </button>
        <span className="tb-flex" />
        <button className="btn btn-small" onClick={openLabels}>
          <Tag size={13} /> Labels
        </button>
        <button className="btn btn-small" onClick={openArchive} disabled={!archived}>
          <Archive size={13} /> Archived{archived ? ` (${archived})` : ''}
        </button>
      </div>
      <div className="board-cols" ref={scroller}>
        {shownColumns.map((col) => {
          const list = board.get(col.id) ?? []
          const visible = list.filter(shows)
          const isDragCol = drag?.kind === 'column' && drag.id === col.id
          if (col.collapsed)
            return (
              <div key={col.id} className={`board-col is-collapsed${isDragCol ? ' is-ghost' : ''}`} data-colid={col.id} style={cssColor(col.color)}>
                <button className="board-col-expand" onClick={() => updateColumn(col.id, { collapsed: false })} title={`Show ${col.name}`}>
                  <span className="board-col-dot" />
                  <span className="board-col-vname">{col.name}</span>
                  <span className="board-count">{list.length}</span>
                </button>
              </div>
            )
          const over = col.limit && list.length > col.limit
          return (
            <div key={col.id} className={`board-col${isDragCol ? ' is-ghost' : ''}${drag?.kind === 'card' && drag.col === col.id ? ' is-target' : ''}`} data-colid={col.id} style={cssColor(col.color)}>
              <div className="board-col-head" onPointerDown={(e) => !(e.target as HTMLElement).closest('button') && press(e, 'column', col.id, e.currentTarget.parentElement!)} onDoubleClick={() => void renameColumn(col)}>
                <span className="board-col-dot" />
                <span className="board-col-name">{col.name}</span>
                {col.done && <Check size={13} className="board-col-done" />}
                <span className={`board-count${over ? ' is-over' : ''}`} title={col.limit ? `Limit: ${col.limit}` : undefined}>
                  {filtering && visible.length !== list.length ? `${visible.length} of ` : ''}
                  {list.length}
                  {col.limit ? `/${col.limit}` : ''}
                </span>
                <span className="tb-flex" />
                <button className="tb-btn is-small" title="Add a card" onClick={(e) => (e.currentTarget.closest('.board-col')?.querySelector('.board-add-open') as HTMLElement | null)?.click()}>
                  <Plus size={14} />
                </button>
                <button className="tb-btn is-small" title="Column options" onClick={(e) => menuUnder(e.currentTarget, columnMenu(col, list), 'right')}>
                  <MoreHorizontal size={14} />
                </button>
              </div>
              <div className="board-cards">
                {visible.map((t) => {
                  const placeholderHere = drag?.kind === 'card' && drag.col === col.id && list.filter((x) => x.id !== drag.id).indexOf(t) === drag.index
                  return (
                    <div key={t.id} className="board-slot">
                      {placeholderHere && <div className="board-placeholder" style={{ height: drag.h }} />}
                      <Card task={t} dragging={drag?.kind === 'card' && drag.id === t.id} onPress={(e, el) => press(e, 'card', t.id, el, col.id)} />
                    </div>
                  )
                })}
                {drag?.kind === 'card' && drag.col === col.id && drag.index >= list.filter((x) => x.id !== drag.id).length && <div className="board-placeholder" style={{ height: drag.h }} />}
                {!visible.length && !(drag?.kind === 'card' && drag.col === col.id) && <div className="board-empty">{filtering && list.length ? 'No cards match' : 'No cards'}</div>}
              </div>
              <AddCard col={col} list={list} />
            </div>
          )
        })}
        <button className="board-add-col" onClick={() => void addColumn()}>
          <Plus size={15} /> Add Column
        </button>
      </div>
      {drag?.kind === 'card' && dragged && (
        <div className="board-drag" style={{ left: drag.x - drag.dx, top: drag.y - drag.dy, width: drag.w }}>
          <Card task={dragged} />
        </div>
      )}
      {drag?.kind === 'column' && (
        <div className="board-drag is-col" style={{ left: drag.x - drag.dx, top: drag.y - drag.dy, width: drag.w, height: Math.min(drag.h, 240) }}>
          <div className="board-col-head">
            <span className="board-col-dot" style={{ background: colorHex(columns.find((c) => c.id === drag.id)?.color) }} />
            <span className="board-col-name">{columns.find((c) => c.id === drag.id)?.name}</span>
          </div>
        </div>
      )}
    </div>
  )
}

function Card({ task, dragging, onPress }: { task: Task; dragging?: boolean; onPress?: (e: React.PointerEvent, el: HTMLElement) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const overdue = !task.done && task.date && task.date < today()
  const [done, total] = progress(task)
  return (
    <div
      ref={ref}
      className={`card-task${task.done ? ' is-done' : ''}${dragging ? ' is-dragging' : ''}${task.images?.length ? ' has-pic' : ''}`}
      data-card={task.id}
      role="button"
      tabIndex={0}
      onPointerDown={(e) => {
        if (onPress && !(e.target as HTMLElement).closest('button')) onPress(e, ref.current!)
      }}
      onClick={(e) => !justDragged && !(e.target as HTMLElement).closest('button') && openCard(task.id)}
      onKeyDown={(e) => e.key === 'Enter' && openCard(task.id)}
      onContextMenu={(e) => {
        e.preventDefault()
        showMenu(e.clientX, e.clientY, cardMenu(task))
      }}
    >
      {task.images?.[0] && <TaskPicture id={task.images[0]} className="card-thumb" />}
      <div className="card-task-body">
        <div className="card-task-top">
          <button
            className={`task-check is-small${task.done ? ' is-on' : ''}`}
            title={task.done ? 'Mark as not done' : 'Mark as done'}
            onClick={() => useStore.getState().toggleTask(task.id)}
          >
            {task.done && <Check size={10} strokeWidth={3} />}
          </button>
          <span className="card-task-title">{task.title || 'Untitled'}</span>
          {task.flagged && <Flag size={12} className="card-task-flag" fill="currentColor" />}
        </div>
        <TaskBadges task={task} />
        {(task.date || task.notes) && (
          <div className="card-task-meta">
            {task.date && (
              <span className={`card-due${overdue ? ' is-overdue' : task.date === today() ? ' is-today' : ''}`}>
                {task.time ? task.alarm ? <AlarmClock size={11} /> : <Bell size={11} /> : <CalendarDays size={11} />}
                {dayLabel(task.date)}
                {task.time ? `, ${timeLabel(task.time)}` : ''}
              </span>
            )}
            {task.repeat && <Repeat size={11} />}
            {task.notes && <span className="card-has-notes" title="Has a description">≡</span>}
          </div>
        )}
        {total > 0 && (
          <div className="card-progress">
            <span style={{ width: `${(done / total) * 100}%` }} />
          </div>
        )}
      </div>
    </div>
  )
}

function AddCard({ col, list }: { col: TaskColumn; list: Task[] }) {
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const add = () => {
    if (!title.trim()) return
    const last = list[list.length - 1]
    useStore.getState().addTask({ title, ...(col.done ? { done: true, doneAt: Date.now() } : { column: col.id }), order: (last ? (last.order ?? last.createdAt) : Date.now()) + 1024 })
    setTitle('')
  }
  if (!open)
    return (
      <button className="board-add-open" onClick={() => setOpen(true)}>
        <Plus size={14} /> Add a card
      </button>
    )
  return (
    <div className="board-add">
      <textarea
        autoFocus
        rows={2}
        className="field"
        placeholder="Card title"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            add()
          }
          if (e.key === 'Escape') setOpen(false)
        }}
        onBlur={() => !title.trim() && setOpen(false)}
      />
      <div className="board-add-buttons">
        <button className="btn btn-primary btn-small" disabled={!title.trim()} onMouseDown={(e) => e.preventDefault()} onClick={add}>
          Add Card
        </button>
        <button className="tb-btn is-small" title="Cancel" onClick={() => setOpen(false)}>
          <X size={14} />
        </button>
      </div>
    </div>
  )
}

async function renameColumn(col: TaskColumn) {
  const name = await prompt({ title: 'Rename Column', value: col.name, ok: 'Rename' })
  if (name?.trim()) updateColumn(col.id, { name: name.trim() })
}

function columnMenu(col: TaskColumn, list: Task[]): MenuItem[] {
  const cols = columnsNow()
  const i = cols.findIndex((c) => c.id === col.id)
  const move = (by: number) => {
    const next = [...cols]
    next.splice(i, 1)
    next.splice(i + by, 0, col)
    setColumns(next)
  }
  const sort = (by: BoardSort) => useStore.getState().patchTasks(sortedOrders(list, by).map(([id, order]) => [id, { order }]))
  return [
    { label: 'Rename…', onClick: () => void renameColumn(col) },
    { label: 'Colour', submenu: TASK_COLORS.map(([name, hex]) => ({ label: name[0].toUpperCase() + name.slice(1), icon: <span className="menu-dot" style={{ background: hex }} />, checked: col.color === name, onClick: () => updateColumn(col.id, { color: name }) })) },
    {
      label: col.limit ? `Card Limit (${col.limit})…` : 'Set Card Limit…',
      onClick: async () => {
        const v = await prompt({ title: 'Card Limit', message: 'The most cards this column should hold (work in progress). Its count turns red past it. Leave empty for no limit.', value: col.limit ? String(col.limit) : '', ok: 'Set', allowEmpty: true })
        if (v === null) return
        const n = Number.parseInt(v, 10)
        updateColumn(col.id, { limit: n > 0 ? n : undefined })
      }
    },
    {
      label: 'Done Column',
      checked: Boolean(col.done),
      onClick: () => setColumns(cols.map((c) => ({ ...c, done: c.id === col.id ? !col.done : false })))
    },
    { separator: true },
    { label: 'Sort Cards By', disabled: list.length < 2, submenu: [{ label: 'Due Date', onClick: () => sort('due') }, { label: 'Priority', onClick: () => sort('priority') }, { label: 'Title', onClick: () => sort('title') }, { label: 'Date Created', onClick: () => sort('created') }] },
    { label: 'Collapse', onClick: () => updateColumn(col.id, { collapsed: true }) },
    { label: 'Move Left', disabled: i === 0, onClick: () => move(-1) },
    { label: 'Move Right', disabled: i === cols.length - 1, onClick: () => move(1) },
    { separator: true },
    {
      label: 'Archive All Cards',
      disabled: !list.length,
      onClick: () => {
        useStore.getState().patchTasks(list.map((t) => [t.id, { archived: true }]))
        toast(`Archived ${list.length} card${list.length === 1 ? '' : 's'}`, { label: 'Undo', run: () => useStore.getState().patchTasks(list.map((t) => [t.id, { archived: false }])) })
      }
    },
    {
      label: 'Delete Column…',
      danger: true,
      disabled: cols.length <= 1,
      onClick: async () => {
        const ok = await confirm({ title: `Delete “${col.name}”?`, message: list.length ? `Its ${list.length} card${list.length === 1 ? '' : 's'} move to the first column.` : undefined, ok: 'Delete', danger: true })
        if (!ok) return
        setColumns(cols.filter((c) => c.id !== col.id))
        const first = cols.find((c) => c.id !== col.id && !c.done)
        useStore.getState().patchTasks(list.map((t) => [t.id, { column: first?.id ?? null, ...(col.done ? { done: false, doneAt: undefined } : {}) }]))
      }
    }
  ]
}

function duplicate(task: Task) {
  const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = task
  const copy = useStore.getState().addTask({ ...rest, title: `${task.title} (copy)`, checklist: task.checklist?.map((c) => ({ ...c, id: uid() })), order: (task.order ?? task.createdAt) + 1 })
  return copy
}

function archive(task: Task) {
  useStore.getState().updateTask(task.id, { archived: true })
  toast('Card archived', { label: 'Undo', run: () => useStore.getState().updateTask(task.id, { archived: false }) })
}

function removeTask(task: Task) {
  useStore.getState().deleteTasks([task.id])
  toast('Card deleted', { label: 'Undo', run: () => useStore.getState().restoreTasks([task]) })
}

function cardMenu(task: Task): MenuItem[] {
  const s = useStore.getState()
  const cols = s.settings.taskColumns
  const board = boardColumns(s.tasks, cols)
  return [
    { label: 'Open', onClick: () => openCard(task.id) },
    { label: task.done ? 'Mark as Not Done' : 'Mark as Done', onClick: () => s.toggleTask(task.id) },
    { label: task.flagged ? 'Unflag' : 'Flag', onClick: () => s.updateTask(task.id, { flagged: !task.flagged }) },
    { separator: true },
    { label: 'Move To', submenu: cols.map((c) => ({ label: c.name, checked: columnOf(task, cols) === c.id, onClick: () => s.updateTask(task.id, moveTo(task, c.id, board.get(c.id)?.length ?? 0, board, cols)) })) },
    { label: 'Priority', submenu: [...PRIORITIES.map(([p, name, color]) => ({ label: name, icon: <Tally priority={p} color={colorHex(color)} />, checked: task.priority === p, onClick: () => s.updateTask(task.id, { priority: p }) })), { separator: true }, { label: 'None', checked: !task.priority, onClick: () => s.updateTask(task.id, { priority: null }) }] },
    {
      label: 'Labels',
      submenu: s.settings.taskLabels.map((l) => ({
        label: l.name,
        icon: <span className="menu-dot" style={{ background: colorHex(l.color) }} />,
        checked: Boolean(task.labels?.includes(l.id)),
        onClick: () => s.updateTask(task.id, { labels: task.labels?.includes(l.id) ? task.labels.filter((x) => x !== l.id) : [...(task.labels ?? []), l.id] })
      }))
    },
    { separator: true },
    { label: 'Duplicate', onClick: () => void duplicate(task) },
    { label: 'Archive', onClick: () => archive(task) },
    { label: 'Delete', danger: true, onClick: () => removeTask(task) }
  ]
}

// ── A card's details ──────────────────────────────────────────────────────────────────────

/** Every detail of a task: status (column), description, dates, priority, labels, checklist. */
/** A task's details: a dialog, or the whole screen on a phone. */
export function openCard(id: string): void {
  openDialog((close) => <CardDetails id={id} close={close} />, { full: isPhone() })
}

/** One of a task's pictures (an attachment). */
function TaskPicture({ id, className, onClick }: { id: string; className?: string; onClick?: () => void }) {
  const [src, setSrc] = useState(() => attachmentSrcSync(id))
  useEffect(() => {
    let live = true
    if (!attachmentSrcSync(id)) void attachmentUrl(id).then((u) => live && setSrc(u))
    else setSrc(attachmentSrcSync(id))
    // Downloaded by Sync later: try again.
    const again = () => void attachmentUrl(id).then((u) => live && u && setSrc(u))
    addEventListener('notes:attachments', again)
    return () => {
      live = false
      removeEventListener('notes:attachments', again)
    }
  }, [id])
  if (!src) return <div className={`${className ?? ''} is-missing`} />
  return <img className={className} src={src} alt="" draggable={false} onClick={onClick} />
}

/** Adds pictures to a task (from files, or dropped ones). */
async function addPictures(taskId: string, files: File[]): Promise<void> {
  const images = files.filter((f) => f.type.startsWith('image/'))
  if (!images.length) return
  const ids: string[] = []
  for (const f of images) ids.push(await putBlob(f))
  const task = useStore.getState().tasks.find((t) => t.id === taskId)
  if (!task) return
  useStore.getState().updateTask(taskId, { images: [...new Set([...(task.images ?? []), ...ids])] })
}

function pickPictures(taskId: string): void {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = 'image/*'
  input.multiple = true
  input.onchange = () => input.files && void addPictures(taskId, [...input.files])
  input.click()
}

function viewPicture(id: string): void {
  openDialog((close) => (
    <div className="pic-view" onClick={close}>
      <TaskPicture id={id} />
    </div>
  ))
}

/** The card's pictures: the first is its cover on the Board; others can be made the cover. */
function CardImages({ task }: { task: Task }) {
  const [over, setOver] = useState(false)
  const images = task.images ?? []
  const set = (next: string[]) => useStore.getState().updateTask(task.id, { images: next.length ? next : undefined })
  return (
    <div
      className={`cd-pics${over ? ' is-over' : ''}`}
      onDragOver={(e) => {
        if (![...e.dataTransfer.types].includes('Files')) return
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        void addPictures(task.id, [...e.dataTransfer.files])
      }}
    >
      {images.map((id, i) => (
        <div key={id} className="cd-pic">
          <TaskPicture id={id} onClick={() => viewPicture(id)} />
          {i === 0 && images.length > 1 && <span className="cd-pic-cover">Cover</span>}
          <div className="cd-pic-tools">
            {i > 0 && (
              <button title="Make it the cover" onClick={() => set([id, ...images.filter((x) => x !== id)])}>
                <ImageUp size={13} />
              </button>
            )}
            <button title="Remove" onClick={() => set(images.filter((x) => x !== id))}>
              <X size={13} />
            </button>
          </div>
        </div>
      ))}
      <button className="cd-pic-add" onClick={() => pickPictures(task.id)}>
        <ImagePlus size={18} />
        <span>{images.length ? 'Add' : 'Add a picture'}</span>
      </button>
    </div>
  )
}

/** The card's link: a field (kept when you leave it, https:// added) and a button that opens it. */
function CardLink({ value, onChange }: { value: string | null; onChange: (link: string | null) => void }) {
  const [text, setText] = useState(value ?? '')
  const [bad, setBad] = useState(false)
  useEffect(() => setText(value ?? ''), [value])
  const keep = () => {
    const link = cleanLink(text)
    if (text.trim() && !link) return setBad(true)
    setBad(false)
    if (link !== value) onChange(link)
    setText(link ?? '')
  }
  return (
    <div className="cd-link">
      <input
        className={`field${bad ? ' is-bad' : ''}`}
        type="url"
        inputMode="url"
        placeholder="Paste a link"
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setBad(false)
        }}
        onBlur={keep}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
      {value && (
        <button className="tb-btn" title={`Open ${linkName(value)}`} onClick={() => openExternal(value)}>
          <ExternalLink size={15} />
        </button>
      )}
    </div>
  )
}

/** One line of text that wraps onto more lines when it's long (a checklist item). Enter doesn't
 *  add a line: it runs onEnter, or just leaves the field. */
function WrapInput({ value, onChange, onEnter, placeholder }: { value: string; onChange: (v: string) => void; onEnter?: () => void; placeholder?: string }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const fit = () => {
      const el = ref.current
      if (!el) return
      el.style.height = ''
      el.style.height = `${el.scrollHeight}px`
    }
    fit()
    addEventListener('resize', fit)
    return () => removeEventListener('resize', fit)
  }, [value])
  return (
    <textarea
      ref={ref}
      rows={1}
      className="wrap-input"
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\n/g, ' '))}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
        e.preventDefault()
        if (onEnter) onEnter()
        else e.currentTarget.blur()
      }}
    />
  )
}

/** The card's description: grows with what's in it until the checklist under it reaches the bottom
 *  of the dialog (which is as tall as the window allows), then scrolls inside. */
function CardNotes({ value, onChange, items }: { value: string; onChange: (v: string) => void; items: string }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    const fit = () => {
      const el = ref.current
      const main = el?.closest('.cd-main')
      const body = el?.closest('.cd-body') as HTMLElement | null
      if (!el || !main || !body) return
      el.style.height = ''
      const min = el.offsetHeight // rows={5}
      el.style.height = `${Math.max(min, el.scrollHeight + el.offsetHeight - el.clientHeight)}px`
      // Past the visible part of the dialog? Give back the overflow (never below five rows).
      const top = body.getBoundingClientRect().top - body.scrollTop
      const end = main.getBoundingClientRect().bottom - top
      const visible = body.clientHeight - parseFloat(getComputedStyle(body).paddingBottom)
      if (end > visible) el.style.height = `${Math.max(min, el.offsetHeight - (end - visible))}px`
    }
    fit()
    addEventListener('resize', fit)
    return () => removeEventListener('resize', fit)
  }, [value, items])
  return <textarea ref={ref} className="field cd-notes" rows={5} placeholder="Add more detail…" value={value} onChange={(e) => onChange(e.target.value)} />
}

function CardDetails({ id, close }: { id: string; close: () => void }) {
  const task = useStore((s) => s.tasks.find((t) => t.id === id))
  const columns = useStore((s) => s.settings.taskColumns)
  const labels = useStore((s) => s.settings.taskLabels)
  const [item, setItem] = useState('')
  useEffect(() => {
    if (!task) close()
  }, [task, close])
  if (!task) return null
  const set = (patch: Partial<Task>) => useStore.getState().updateTask(id, patch)
  const col = columnOf(task, columns)
  const [done, total] = progress(task)
  const checklist = task.checklist ?? []
  const addItem = () => {
    if (!item.trim()) return
    set({ checklist: [...checklist, { id: uid(), text: item.trim(), done: false }] })
    setItem('')
  }

  return (
    <div className="card-details">
      <div className="cd-head">
        <button className={`task-check${task.done ? ' is-on' : ''}`} onClick={() => useStore.getState().toggleTask(id)} title={task.done ? 'Mark as not done' : 'Mark as done'}>
          {task.done && <Check size={12} strokeWidth={3} />}
        </button>
        <TitleField className="cd-title" value={task.title} placeholder="Card title" enterKeyHint="done" onChange={(title) => set({ title })} onEnter={() => (document.activeElement as HTMLElement | null)?.blur()} />
        <button className="tb-btn" title="Close" onClick={close}>
          <X size={16} />
        </button>
      </div>
      {task.archived && (
        <div className="cd-archived">
          <Archive size={14} /> This card is archived.
          <button className="link-btn" onClick={() => set({ archived: false })}>
            Restore it
          </button>
        </div>
      )}
      <div className="cd-body">
        <div className="cd-main">
          <div className="cd-label">Pictures</div>
          <CardImages task={task} />

          <div className="cd-label">Description</div>
          <CardNotes value={task.notes ?? ''} onChange={(v) => set({ notes: v || undefined })} items={checklist.map((c) => c.text).join('\n') + item} />

          <div className="cd-label">
            <FileText size={14} /> Notes
          </div>
          <CardAttachedNotes task={task} close={close} />

          <div className="cd-label">
            <ListChecks size={14} /> Checklist
            {total > 0 && (
              <span className="cd-progress-text">
                {done}/{total}
              </span>
            )}
          </div>
          {total > 0 && (
            <div className="card-progress is-big">
              <span style={{ width: `${(done / total) * 100}%` }} />
            </div>
          )}
          <div className="cd-checklist">
            {checklist.map((c) => (
              <div key={c.id} className={`cd-item${c.done ? ' is-done' : ''}`}>
                <button className={`task-check is-small${c.done ? ' is-on' : ''}`} onClick={() => set({ checklist: checklist.map((x) => (x.id === c.id ? { ...x, done: !x.done } : x)) })}>
                  {c.done && <Check size={10} strokeWidth={3} />}
                </button>
                <WrapInput value={c.text} onChange={(text) => set({ checklist: checklist.map((x) => (x.id === c.id ? { ...x, text } : x)) })} />
                <button className="tb-btn is-small" title="Remove" onClick={() => set({ checklist: checklist.filter((x) => x.id !== c.id) })}>
                  <X size={12} />
                </button>
              </div>
            ))}
            <div className="cd-item is-new">
              <Plus size={14} />
              <WrapInput placeholder="Add an item" value={item} onChange={setItem} onEnter={addItem} />
            </div>
          </div>
        </div>

        <div className="cd-side">
          <div className="cd-label">Status</div>
          <SelectField
            value={col}
            options={columns.map((c) => ({ value: c.id, label: c.name, color: colorHex(c.color) }))}
            onChange={(id) => {
              const s = useStore.getState()
              const board = boardColumns(s.tasks, columns)
              set(moveTo(task, id, board.get(id)?.length ?? 0, board, columns))
            }}
          />

          <div className="cd-label">Priority</div>
          <div className="cd-chips">
            {PRIORITIES.map(([p, name, color]) => (
              <button key={p} className={`cd-chip${task.priority === p ? ' is-on' : ''}`} style={cssColor(color)} title={name} onClick={() => set({ priority: task.priority === p ? null : p })}>
                <Tally priority={p} />
              </button>
            ))}
          </div>

          <div className="cd-label">
            Labels
            <button className="cd-label-edit" title="Rename, recolour, remove or add labels" onClick={openLabels}>
              <Pencil size={12} /> Edit
            </button>
          </div>
          <div className="cd-chips">
            {labels.map((l) => {
              const on = Boolean(task.labels?.includes(l.id))
              return (
                <button key={l.id} className={`cd-chip${on ? ' is-on' : ''}`} style={cssColor(l.color)} onClick={() => set({ labels: on ? task.labels!.filter((x) => x !== l.id) : [...(task.labels ?? []), l.id] })}>
                  {l.name}
                </button>
              )
            })}
            <button className="cd-chip is-add" onClick={() => void newLabel().then((l) => l && set({ labels: [...(task.labels ?? []), l] }))}>
              <Plus size={12} /> New
            </button>
          </div>

          <div className="cd-label">Due</div>
          <div className="cd-due">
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
            <RepeatField value={task.repeat ?? null} disabled={!task.date} onChange={(r) => set({ repeat: r })} />
          </div>

          <div className="cd-label">Link</div>
          <CardLink value={task.link ?? null} onChange={(link) => set({ link })} />

          <button className={`btn btn-small cd-flag${task.flagged ? ' is-on' : ''}`} onClick={() => set({ flagged: !task.flagged })}>
            <Flag size={13} fill={task.flagged ? 'currentColor' : 'none'} /> {task.flagged ? 'Flagged' : 'Flag'}
          </button>

          <div className="cd-actions">
            <button
              className="btn btn-small"
              onClick={() => {
                const copy = duplicate(task)
                close()
                openCard(copy.id)
              }}
            >
              <Copy size={13} /> Duplicate
            </button>
            {task.archived ? (
              <button className="btn btn-small" onClick={() => set({ archived: false })}>
                <ArchiveRestore size={13} /> Restore
              </button>
            ) : (
              <button
                className="btn btn-small"
                onClick={() => {
                  close()
                  archive(task)
                }}
              >
                <Archive size={13} /> Archive
              </button>
            )}
            <button
              className="btn btn-small btn-danger-text"
              onClick={() => {
                close()
                removeTask(task)
              }}
            >
              <Trash2 size={13} /> Delete
            </button>
          </div>
          <div className="cd-dates">
            Created {new Date(task.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
            {task.done && task.doneAt ? ` · Done ${new Date(task.doneAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : ''}
          </div>
        </div>
      </div>
    </div>
  )
}

// ── Labels and the archive ────────────────────────────────────────────────────────────────

async function newLabel(): Promise<string | null> {
  const name = await prompt({ title: 'New Label', placeholder: 'Name', ok: 'Add' })
  if (!name?.trim()) return null
  const labels = useStore.getState().settings.taskLabels
  const label = { id: uid(), name: name.trim(), color: TASK_COLORS[(labels.length * 2 + 1) % TASK_COLORS.length][0] }
  useStore.getState().setSettings({ taskLabels: [...labels, label] })
  return label.id
}

function openLabels() {
  openDialog((close) => <LabelsDialog close={close} />)
}

function LabelsDialog({ close }: { close: () => void }) {
  const labels = useStore((s) => s.settings.taskLabels)
  const save = (taskLabels: typeof labels) => useStore.getState().setSettings({ taskLabels })
  return (
    <div className="alert board-dialog">
      <div className="alert-title">Labels</div>
      <div className="board-dialog-list">
        {!labels.length && <div className="board-dialog-empty">No labels yet.</div>}
        {labels.map((l) => (
          <div key={l.id} className="label-row">
            <button className="label-swatch" style={{ background: colorHex(l.color) }} title="Colour" onClick={(e) => menuUnder(e.currentTarget, TASK_COLORS.map(([name, hex]) => ({ label: name[0].toUpperCase() + name.slice(1), icon: <span className="menu-dot" style={{ background: hex }} />, checked: l.color === name, onClick: () => save(labels.map((x) => (x.id === l.id ? { ...x, color: name } : x))) })))} />
            <input className="field" value={l.name} onChange={(e) => save(labels.map((x) => (x.id === l.id ? { ...x, name: e.target.value } : x)))} />
            <button
              className="tb-btn is-small"
              title="Delete label"
              onClick={async () => {
                // It comes off every task that has it: ask first when some do.
                const used = useStore.getState().tasks.filter((t) => t.labels?.includes(l.id)).length
                if (used && !(await confirm({ title: `Remove “${l.name}”?`, message: `It comes off the ${used === 1 ? 'task' : `${used} tasks`} that ${used === 1 ? 'has' : 'have'} it.`, ok: 'Remove', danger: true }))) return
                save(useStore.getState().settings.taskLabels.filter((x) => x.id !== l.id))
                const s = useStore.getState()
                s.patchTasks(s.tasks.filter((t) => t.labels?.includes(l.id)).map((t) => [t.id, { labels: t.labels!.filter((x) => x !== l.id) }]))
              }}
            >
              <Trash2 size={13} />
            </button>
          </div>
        ))}
      </div>
      <div className="alert-buttons">
        <button className="btn" onClick={() => void newLabel()}>
          <Plus size={13} /> New Label
        </button>
        <button className="btn btn-primary" onClick={close}>
          Done
        </button>
      </div>
    </div>
  )
}

function openArchive() {
  openDialog((close) => <ArchiveDialog close={close} />)
}

function ArchiveDialog({ close }: { close: () => void }) {
  const all = useStore((s) => s.tasks)
  const tasks = all.filter((t) => t.archived)
  return (
    <div className="alert board-dialog">
      <div className="alert-title">Archived Cards</div>
      <div className="board-dialog-list">
        {tasks.map((t) => (
          <div key={t.id} className="archive-row">
            <button className="archive-title" onClick={() => openCard(t.id)}>
              {t.title || 'Untitled'}
              <ChevronRight size={12} />
            </button>
            <button className="btn btn-small" onClick={() => useStore.getState().updateTask(t.id, { archived: false })}>
              Restore
            </button>
            <button className="tb-btn is-small" title="Delete for good" onClick={() => useStore.getState().deleteTasks([t.id])}>
              <Trash2 size={13} />
            </button>
          </div>
        ))}
        {!tasks.length && <div className="tasks-empty">Nothing archived.</div>}
      </div>
      <div className="alert-buttons">
        {tasks.length > 0 && (
          <button
            className="btn btn-danger-text"
            onClick={async () => {
              if (await confirm({ title: `Delete ${tasks.length} archived card${tasks.length === 1 ? '' : 's'}?`, message: 'They can’t be brought back.', ok: 'Delete', danger: true })) useStore.getState().deleteTasks(tasks.map((t) => t.id))
            }}
          >
            Delete All
          </button>
        )}
        <button className="btn btn-primary" onClick={close}>
          Done
        </button>
      </div>
    </div>
  )
}

