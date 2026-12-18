import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fromGoogle, planTasks, toGoogle, type GTask } from '../src/lib/gsyncPlan.ts'
import type { Task } from '../src/lib/types.ts'

const T0 = Date.parse('2026-12-18T12:00:00Z')
const task = (p: Partial<Task>): Task => ({ id: 'a', title: 'Buy milk', done: false, createdAt: T0, updatedAt: T0, ...p })
const g = (p: Partial<GTask>): GTask => ({ id: 'g1', title: 'Buy milk', status: 'needsAction', updated: new Date(T0).toISOString(), ...p })
const kinds = (ops: Array<{ kind: string }>) => ops.map((o) => o.kind)

test('new tasks get a twin in Google; matched ones are left alone', () => {
  assert.deepEqual(kinds(planTasks([task({})], [], [])), ['create'])
  assert.deepEqual(planTasks([task({ google: { id: 'g1', at: T0 } })], [g({})], []), [])
})

test('the side that changed since they matched wins', () => {
  const linked = task({ google: { id: 'g1', at: T0 } })
  // Edited here.
  assert.deepEqual(kinds(planTasks([{ ...linked, title: 'Buy oat milk', updatedAt: T0 + 60_000 }], [g({})], [])), ['update'])
  // Edited in Google.
  assert.deepEqual(kinds(planTasks([linked], [g({ title: 'Buy oat milk', updated: new Date(T0 + 60_000).toISOString() })], [])), ['apply'])
  // Both: the newer one.
  const both = planTasks([{ ...linked, title: 'Mine', updatedAt: T0 + 120_000 }], [g({ title: 'Theirs', updated: new Date(T0 + 60_000).toISOString() })], [])
  assert.deepEqual(kinds(both), ['update'])
})

test('deletes go both ways', () => {
  const linked = task({ google: { id: 'g1', at: T0 } })
  assert.deepEqual(kinds(planTasks([linked], [g({ deleted: true })], [])), ['drop'])
  // Deleted here (its id is in googleGone): deleted in Google, not imported back.
  assert.deepEqual(planTasks([], [g({})], ['g1']), [{ kind: 'delete', gid: 'g1' }])
  // Archived: the twin goes and the link with it.
  assert.deepEqual(kinds(planTasks([{ ...linked, archived: true }], [g({})], [])), ['delete', 'unlink'])
})

test('tasks made in Google come in; a twin two devices made at once is deleted', () => {
  assert.deepEqual(kinds(planTasks([], [g({ id: 'g2', title: 'Call mum' })], [])), ['import'])
  const linked = task({ google: { id: 'g1', at: T0 } })
  assert.deepEqual(planTasks([linked], [g({}), g({ id: 'g2' })], []), [{ kind: 'delete', gid: 'g2' }])
})

test('Google keeps the day only; the time stays in Notes', () => {
  assert.deepEqual(toGoogle(task({ date: '2026-12-24', time: '09:30', notes: 'two' })), { title: 'Buy milk', notes: 'two', due: '2026-12-24T00:00:00.000Z', status: 'needsAction', completed: null })
  const back = fromGoogle(g({ due: '2026-12-25T00:00:00.000Z' }), task({ date: '2026-12-24', time: '09:30' }))
  assert.equal(back.date, '2026-12-25')
  assert.equal(back.time, '09:30')
  assert.equal(fromGoogle(g({}), task({ date: '2026-12-24', time: '09:30' })).time, null)
})
