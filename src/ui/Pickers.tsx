import { Bell, CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight, Repeat } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { addDays, cleanLink, TALLY, dayLabel, monthGrid, parseDay, REPEATS, timeLabel, today, WEEK_START } from '../lib/tasks'
import { usePhone } from '../lib/phone'
import type { TaskPriority, TaskRepeat } from '../lib/types'

// Notes' own day and time pickers, used everywhere instead of the system's (square, and they
// can't be styled): a dropdown (Drop) with the usual days and a round mini calendar (DateMenu), or
// the usual times and a custom one (TimeMenu). DateField / TimeField are the buttons that open them;
// SelectField (and RepeatField) stands in for a system <select>.

/** A dropdown under its button, above everything (a portal, so dialogs don't clip it). On a phone
 *  it's a card in the middle of what's visible instead, over a dimmed screen: the keyboard is put
 *  away when it opens, and it stays centred if the keyboard comes back (a custom time). */
export function Drop({ anchor, onClose, grow, children }: { anchor: HTMLElement; onClose: () => void; grow?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const phone = usePhone()
  const [pos, setPos] = useState<{ left: number; top: number; maxHeight?: number } | null>(null)
  useLayoutEffect(() => {
    if (phone) {
      // Put the keyboard away (it was up for the task's title).
      const active = document.activeElement as HTMLElement | null
      if (active && !ref.current?.contains(active) && (active.isContentEditable || active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) active.blur()
    }
  }, [phone])
  useLayoutEffect(() => {
    const place = () => {
      const el = ref.current
      if (!el) return
      const w = el.offsetWidth
      if (phone) {
        const vv = window.visualViewport
        const vTop = vv?.offsetTop ?? 0
        const vH = vv?.height ?? innerHeight
        const safe = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-area-inset-top')) || 0
        const minTop = Math.max(vTop, safe) + 12
        const room = vTop + vH - 12 - minTop
        const h = Math.min(el.scrollHeight, room)
        setPos({ left: Math.max(8, (innerWidth - w) / 2), top: Math.max(minTop, vTop + (vH - h) / 2), maxHeight: room })
        return
      }
      const r = anchor.getBoundingClientRect()
      const h = el.offsetHeight
      let top = r.bottom + 6
      // In the Quick Task window the window grows instead.
      if (!grow && top + h > innerHeight - 8) top = Math.max(8, r.top - h - 6)
      setPos({ left: Math.max(8, Math.min(r.left, innerWidth - w - 8)), top })
    }
    place()
    if (!phone) return
    const vv = window.visualViewport
    vv?.addEventListener('resize', place)
    vv?.addEventListener('scroll', place)
    addEventListener('resize', place)
    return () => {
      vv?.removeEventListener('resize', place)
      vv?.removeEventListener('scroll', place)
      removeEventListener('resize', place)
    }
  }, [anchor, grow, children, phone])
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Node
      if (!ref.current?.contains(t) && !anchor.contains(t)) onClose()
    }
    // Esc closes the dropdown, not the dialog it's in.
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
    addEventListener('pointerdown', down, true)
    addEventListener('keydown', key, true)
    return () => {
      removeEventListener('pointerdown', down, true)
      removeEventListener('keydown', key, true)
    }
  }, [anchor, onClose])
  return createPortal(
    <>
      {phone && <div className="drop-scrim" />}
      <div ref={ref} className={`drop${phone ? ' is-phone' : ''}`} style={pos ?? { visibility: 'hidden', left: 0, top: 0 }}>
        {children}
      </div>
    </>,
    document.body
  )
}

/** A priority as tally marks in its colour (or the current colour): low |, medium ||, high |||, urgent ||||. */
export function Tally({ priority, color, size = 12 }: { priority: TaskPriority; color?: string; size?: number }) {
  const n = TALLY[priority]
  const gap = size * 0.3
  const w = (n - 1) * gap + 2
  return (
    <svg className="tally" width={w} height={size} viewBox={`0 0 ${w} ${size}`} style={color ? { color } : undefined} role="img" aria-label={priority}>
      {Array.from({ length: n }, (_, i) => (
        <line key={i} x1={1 + i * gap} x2={1 + i * gap} y1={1} y2={size - 1} stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" />
      ))}
    </svg>
  )
}

/** A link field for a dropdown: type or paste, Enter (or Add) keeps it. */
export function LinkMenu({ value, onPick }: { value: string | null; onPick: (link: string | null) => void }) {
  const [text, setText] = useState(value ?? '')
  const [bad, setBad] = useState(false)
  const keep = () => {
    const link = cleanLink(text)
    if (text.trim() && !link) return setBad(true)
    onPick(link)
  }
  return (
    <div className="link-menu">
      <input
        className={`field${bad ? ' is-bad' : ''}`}
        autoFocus
        type="url"
        inputMode="url"
        placeholder="Paste a link"
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          setBad(false)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            keep()
          }
        }}
      />
      {bad && <div className="link-menu-bad">That doesn’t look like a web address.</div>}
      <div className="link-menu-foot">
        {value && (
          <button className="btn" onClick={() => onPick(null)}>
            Remove
          </button>
        )}
        <button className="btn btn-primary" onClick={keep}>
          {value ? 'Save' : 'Add'}
        </button>
      </div>
    </div>
  )
}

export function DropItem({ on, icon, label, hint, onClick }: { on?: boolean; icon?: ReactNode; label: string; hint?: string; onClick: () => void }) {
  return (
    <button className={`drop-item${on ? ' is-on' : ''}`} onClick={onClick}>
      <span className="drop-icon">{icon}</span>
      <span className="drop-label">{label}</span>
      {hint && <span className="drop-hint">{hint}</span>}
      <span className="drop-check">{on && <Check size={14} />}</span>
    </button>
  )
}

/** A month of round days; today ringed, the picked day filled. */
export function MiniCalendar({ value, onPick }: { value: string | null; onPick: (day: string) => void }) {
  const now = today()
  const start = parseDay(value ?? now)
  const [month, setMonth] = useState({ y: start.getFullYear(), m: start.getMonth() })
  const days = monthGrid(month.y, month.m, WEEK_START)
  const step = (n: number) => setMonth(({ y, m }) => ({ y: y + Math.floor((m + n) / 12), m: (((m + n) % 12) + 12) % 12 }))
  const names = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 7 + i + WEEK_START).toLocaleDateString(undefined, { weekday: 'narrow' }))
  return (
    <div className="mini-cal">
      <div className="mini-cal-head">
        <span>{new Date(month.y, month.m, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</span>
        <button title="Previous month" onClick={() => step(-1)}>
          <ChevronLeft size={15} />
        </button>
        <button title="Next month" onClick={() => step(1)}>
          <ChevronRight size={15} />
        </button>
      </div>
      <div className="mini-cal-grid">
        {names.map((n, i) => (
          <span key={i} className="mini-cal-dow">
            {n}
          </span>
        ))}
        {days.map((d) => {
          const out = parseDay(d).getMonth() !== month.m
          return (
            <button key={d} className={`mini-cal-day${out ? ' is-out' : ''}${d === now ? ' is-today' : ''}${d === value ? ' is-on' : ''}${d < now ? ' is-past' : ''}`} onClick={() => onPick(d)}>
              {parseDay(d).getDate()}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** Today / Tomorrow / Next Week / No Date, then the mini calendar. */
export function DateMenu({ value, onPick }: { value: string | null; onPick: (day: string | null) => void }) {
  const now = today()
  const weekday = (d: string) => parseDay(d).toLocaleDateString(undefined, { weekday: 'short' })
  return (
    <>
      <DropItem label="Today" hint={weekday(now)} on={value === now} onClick={() => onPick(now)} />
      <DropItem label="Tomorrow" hint={weekday(addDays(now, 1))} on={value === addDays(now, 1)} onClick={() => onPick(addDays(now, 1))} />
      <DropItem label="Next Week" hint={dayLabel(addDays(now, 7))} on={value === addDays(now, 7)} onClick={() => onPick(addDays(now, 7))} />
      {value && <DropItem label="No Date" onClick={() => onPick(null)} />}
      <div className="drop-sep" />
      <MiniCalendar value={value} onPick={onPick} />
    </>
  )
}

const TIMES: Array<[string, string]> = [
  ['09:00', 'Morning'],
  ['12:00', 'Noon'],
  ['15:00', 'Afternoon'],
  ['18:00', 'Evening'],
  ['20:00', 'Tonight']
]

/** The usual times, a custom one, and No Reminder. `done` false: still typing the custom time. */
export function TimeMenu({ value, onPick }: { value: string | null; onPick: (time: string | null, done?: boolean) => void }) {
  return (
    <>
      {TIMES.map(([t, name]) => (
        <DropItem key={t} label={name} hint={timeLabel(t)} on={value === t} onClick={() => onPick(t)} />
      ))}
      <div className="drop-sep" />
      <label className="drop-time">
        <span>Custom</span>
        <input type="time" value={value ?? ''} onChange={(e) => onPick(e.target.value || null, false)} onKeyDown={(e) => e.key === 'Enter' && onPick(value)} />
      </label>
      {value && <DropItem label="No Reminder" onClick={() => onPick(null)} />}
    </>
  )
}

/** A day field: the day (or "No date"), opening DateMenu. */
export function DateField({ value, onChange, className = '' }: { value: string | null; onChange: (day: string | null) => void; className?: string }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  return (
    <>
      <button type="button" className={`pick-field${value ? ' is-set' : ''}${anchor ? ' is-open' : ''} ${className}`} onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}>
        <CalendarDays size={14} />
        <span>{value ? dayLabel(value) : 'No date'}</span>
        <ChevronDown size={12} className="pick-caret" />
      </button>
      {anchor && (
        <Drop anchor={anchor} onClose={() => setAnchor(null)}>
          <DateMenu
            value={value}
            onPick={(d) => {
              onChange(d)
              setAnchor(null)
            }}
          />
        </Drop>
      )}
    </>
  )
}

/** A reminder time field: the time (or "Remind me"), opening TimeMenu. */
export function TimeField({ value, onChange, disabled, className = '', title }: { value: string | null; onChange: (time: string | null) => void; disabled?: boolean; className?: string; title?: string }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  return (
    <>
      <button type="button" className={`pick-field${value ? ' is-set' : ''}${anchor ? ' is-open' : ''} ${className}`} disabled={disabled} title={title} onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}>
        <Bell size={14} />
        <span>{value ? timeLabel(value) : 'Remind me'}</span>
        <ChevronDown size={12} className="pick-caret" />
      </button>
      {anchor && !disabled && (
        <Drop anchor={anchor} onClose={() => setAnchor(null)}>
          <TimeMenu
            value={value}
            onPick={(t, done = true) => {
              onChange(t)
              if (done) setAnchor(null)
            }}
          />
        </Drop>
      )}
    </>
  )
}

export interface SelectOption<T extends string> {
  value: T
  label: string
  /** A colour dot before it (a Board column's colour). */
  color?: string
}

/** A rounded dropdown in place of a system <select>: the picked option, opening the list. */
export function SelectField<T extends string>({ value, options, onChange, icon, disabled, className = '', title }: { value: T; options: Array<SelectOption<T>>; onChange: (value: T) => void; icon?: ReactNode; disabled?: boolean; className?: string; title?: string }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const picked = options.find((o) => o.value === value)
  const dot = (color?: string) => (color ? <span className="drop-dot" style={{ background: color }} /> : undefined)
  return (
    <>
      <button type="button" className={`pick-field is-set${anchor ? ' is-open' : ''} ${className}`} disabled={disabled} title={title} onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}>
        {dot(picked?.color) ?? icon}
        <span>{picked?.label ?? ''}</span>
        <ChevronDown size={12} className="pick-caret" />
      </button>
      {anchor && !disabled && (
        <Drop anchor={anchor} onClose={() => setAnchor(null)}>
          {options.map((o) => (
            <DropItem
              key={o.value}
              label={o.label}
              icon={dot(o.color)}
              on={o.value === value}
              onClick={() => {
                onChange(o.value)
                setAnchor(null)
              }}
            />
          ))}
        </Drop>
      )}
    </>
  )
}

/** How a task repeats ("" = it doesn't), as a SelectField. */
export function RepeatField({ value, onChange, disabled, none = 'Doesn’t repeat' }: { value: TaskRepeat | null; onChange: (repeat: TaskRepeat | null) => void; disabled?: boolean; none?: string }) {
  return (
    <SelectField<TaskRepeat | ''>
      value={value ?? ''}
      options={[{ value: '', label: none }, ...REPEATS.map(([r, label]) => ({ value: r, label }))]}
      onChange={(v) => onChange(v || null)}
      icon={<Repeat size={14} />}
      disabled={disabled}
      title={disabled ? 'Pick a day first' : 'Repeat'}
    />
  )
}
