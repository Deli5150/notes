import assert from 'node:assert/strict'
import { test } from 'node:test'
import { calendarEvents, EVENT_MINUTES } from '../src/lib/calendarEvents.ts'
import type { Task } from '../src/lib/types.ts'

const task = (p: Partial<Task>): Task => ({ id: Math.random().toString(36), title: 't', done: false, createdAt: 1, updatedAt: 1, ...p })

test('only open tasks with a day go in the calendar', () => {
  const ev = calendarEvents([task({ id: 'a', date: '2026-12-30' }), task({ date: '2026-12-30', done: true }), task({ date: '2026-12-30', archived: true }), task({}), task({ date: 'soon' })], 'UTC')
  assert.deepEqual(ev.map((e) => e.key), ['a'])
})

test('a task without a time is all day, as UTC midnights', () => {
  const [e] = calendarEvents([task({ date: '2026-12-31', title: '  New Year  ' })], 'Europe/Paris')
  assert.equal(e.allDay, true)
  assert.equal(e.start, Date.UTC(2026, 11, 31))
  assert.equal(e.end, Date.UTC(2027, 0, 1))
  assert.equal(e.title, 'New Year')
})

test('a task with a time is a half-hour event then, in local time', () => {
  const [e] = calendarEvents([task({ date: '2026-12-30', time: '09:15' })], 'America/New_York')
  assert.equal(e.allDay, false)
  assert.equal(e.start, new Date(2026, 11, 30, 9, 15).getTime())
  assert.equal(e.end - e.start, EVENT_MINUTES * 60_000)
  assert.equal(e.timeZone, 'America/New_York')
})

test('the description has the notes, checklist and link', () => {
  const [e] = calendarEvents([task({ date: '2026-12-30', title: '', notes: 'Bring the slides', checklist: [{ id: '1', text: 'Print', done: true }, { id: '2', text: 'Book room', done: false }], link: 'https://example.com' })], 'UTC')
  assert.equal(e.title, 'Untitled task')
  assert.equal(e.description, 'Bring the slides\n\n☑ Print\n☐ Book room\n\nhttps://example.com\n\nFrom Delta Notes')
})
