import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addDays, attachedNotes, cleanLink, dueCount, groupTasks, linkName, monthGrid, nextDate, openTasks, reminderAt, toggleNotes } from '../src/lib/tasks.ts'
import type { Note, Task } from '../src/lib/types.ts'

const task = (p: Partial<Task>): Task => ({ id: Math.random().toString(36), title: 't', done: false, createdAt: 1, updatedAt: 1, ...p })

test('a month is 6 weeks from its first week', () => {
  const g = monthGrid(2026, 11) // December 2026 starts on a Tuesday
  assert.equal(g.length, 42)
  assert.equal(g[0], '2026-11-29')
  assert.equal(g[2], '2026-12-01')
  assert.equal(monthGrid(2026, 11, 1)[0], '2026-11-30')
})

test('repeating tasks move to their next day', () => {
  assert.equal(nextDate('2026-12-18', 'daily'), '2026-12-19')
  assert.equal(nextDate('2026-12-18', 'weekdays'), '2026-12-21') // Friday → Monday
  assert.equal(nextDate('2026-12-18', 'weekly'), '2026-12-25')
  assert.equal(nextDate('2027-01-31', 'monthly'), '2027-02-28')
  assert.equal(nextDate('2028-02-29', 'yearly'), '2029-02-28')
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
})

test('All Tasks groups by when they’re due', () => {
  const now = new Date(2026, 11, 18, 9)
  const groups = groupTasks(
    [
      task({ title: 'late', date: '2026-12-10' }),
      task({ title: 'today b', date: '2026-12-18', time: '15:00' }),
      task({ title: 'today a', date: '2026-12-18' }),
      task({ title: 'later', date: '2027-02-01' }),
      task({ title: 'someday' }),
      task({ title: 'done', date: '2026-12-18', done: true, doneAt: 5 })
    ],
    now
  )
  assert.deepEqual(
    groups.map((g) => [g.id, g.tasks.map((t) => t.title)]),
    [
      ['overdue', ['late']],
      ['today', ['today a', 'today b']],
      ['later', ['later']],
      ['someday', ['someday']],
      ['done', ['done']]
    ]
  )
  assert.equal(dueCount(groups.flatMap((g) => g.tasks), now), 3)
  assert.equal(new Date(reminderAt({ date: '2026-12-18', time: '15:30' })!).getHours(), 15)
})

test('a reminder goes off once, on time, and not hours late', async () => {
  const { dueReminders } = await import('../src/lib/reminders.ts')
  const at = new Date(2026, 11, 18, 15, 30).getTime()
  const t = task({ id: 'r', date: '2026-12-18', time: '15:30' })
  assert.deepEqual(dueReminders([t], at - 60_000, {}), [])
  assert.deepEqual(dueReminders([t], at + 1000, {}).map((x) => x.id), ['r'])
  assert.deepEqual(dueReminders([t], at + 1000, { r: at }), [])
  assert.deepEqual(dueReminders([t], at + 7 * 3600_000, {}), [])
  assert.deepEqual(dueReminders([{ ...t, done: true }], at + 1000, {}), [])
})

test('the desktop gets the coming reminders, keyed by task and time', async () => {
  const { upcomingReminders } = await import('../src/lib/reminders.ts')
  const day = '2026-12-24'
  const t = task({ id: 'r', title: 'Call', date: day, time: '09:30' })
  const at = reminderAt(t)!
  assert.deepEqual(upcomingReminders([t], at - 60_000, {}), [{ key: `r@${at}`, at, title: 'Call', body: '9:30 AM', day, alarm: false }])
  // Alarm on rings (desktop/main.cjs plays the sound).
  assert.equal(upcomingReminders([{ ...t, alarm: true }], at - 60_000, {})[0].alarm, true)
  // Done, archived, no time, or already sent: none.
  assert.equal(upcomingReminders([{ ...t, done: true }, { ...t, id: 'a', archived: true }, { ...t, id: 'n', time: null }], at - 60_000, {}).length, 0)
  assert.equal(upcomingReminders([t], at - 60_000, { r: at }).length, 0)
})

test('a typed link becomes a full address, or nothing', () => {
  assert.equal(cleanLink('example.com/a?b=1'), 'https://example.com/a?b=1')
  assert.equal(cleanLink('  http://site.org  '), 'http://site.org/')
  assert.equal(cleanLink(''), null)
  assert.equal(cleanLink('buy milk'), null)
  assert.equal(cleanLink('notes'), null)
  assert.equal(linkName('https://www.github.com/x'), 'github.com')
})

const note = (id: string, extra: Partial<Note> = {}): Note => ({ id, folderId: 'notes', html: '', text: '', title: id, createdAt: 0, updatedAt: 0, pinned: false, tags: [], attachments: [], hasChecklist: false, ...extra })

test('a task shows the notes attached to it that are still there, in order', () => {
  const notes = [note('a'), note('b'), note('gone', { deletedAt: 5 })]
  assert.deepEqual(attachedNotes(task({ noteIds: ['b', 'gone', 'missing', 'a'] }), notes).map((n) => n.id), ['b', 'a'])
  assert.deepEqual(attachedNotes(task({}), notes), [])
})

test('attaching a note twice takes it off again; the last one off leaves no list', () => {
  assert.deepEqual(toggleNotes(task({}), ['a']), ['a'])
  assert.deepEqual(toggleNotes(task({ noteIds: ['a'] }), ['b', 'a']), ['a', 'b'])
  assert.deepEqual(toggleNotes(task({ noteIds: ['a', 'b'] }), ['a']), ['b'])
  assert.equal(toggleNotes(task({ noteIds: ['a'] }), ['a']), undefined)
})

test('Attach to Task offers the tasks still to do, soonest first', () => {
  const list = [task({ id: 'later', date: '2026-12-30' }), task({ id: 'old', createdAt: 1 }), task({ id: 'done', done: true }), task({ id: 'soon', date: '2026-12-27' }), task({ id: 'new', createdAt: 9 }), task({ id: 'arch', archived: true })]
  assert.deepEqual(openTasks(list).map((t) => t.id), ['soon', 'later', 'new', 'old'])
})
