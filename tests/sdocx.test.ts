import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseNoteNote, sdocxToHtml } from '../src/import/sdocx.ts'

// Builds note.note bytes the way Samsung Notes lays them out (see src/import/sdocx.ts).

const u8 = (n: number) => [n & 255]
const u16 = (n: number) => [n & 255, (n >> 8) & 255]
const u32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255]
const i64 = (n: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigInt64(0, BigInt(n), true); return [...b] }
const utf16 = (s: string) => [...s].flatMap((c) => u16(c.charCodeAt(0)))

function frame(kind: number, fields: number[], fixed: number[], flexible: number[]): number[] {
  const head = [...u16(kind), 0, 0, 0, 0, ...u8(0), ...u8(fields.length), ...fields]
  const flexOffset = 4 + head.length + fixed.length
  const body = [...head, ...fixed, ...flexible]
  body.splice(2, 4, ...u32(flexible.length || fields.some((b) => b) ? flexOffset : 0))
  return [...u32(4 + body.length), ...body]
}

type Span = [type: number, start: number, end: number, payload: number[]]
type Para = [type: number, start: number, end: number, payload: number[]]

function textBox(text: string, spans: Span[] = [], paras: Para[] = []): number[] {
  const common = [
    ...u32(text.length), ...utf16(text),
    ...u32(spans.length), ...spans.flatMap(([t, a, b, p]) => { const r = [...u32(t), ...u32(a), ...u32(b), ...u32(0), ...p]; return [...u16(r.length), ...r] }),
    ...u32(paras.length), ...paras.flatMap(([t, a, b, p]) => { const r = [...u32(t), ...u32(a), ...u32(b), ...p]; return [...u16(r.length), ...r] }),
    ...u32(0), ...u32(0), ...u32(0), ...u32(0), ...u8(0), ...u16(0),
  ]
  return [...frame(0, [], [1, 2, 3], []), ...frame(6, [], [], []), ...frame(7, [1], [], [...u32(common.length), ...common])]
}

function noteNote(title: number[], body: number[], micros = 1764400000000000): Uint8Array {
  const fixed = [
    ...u8(1), 0, ...u8(1), 0, ...u32(3000), ...u16(4), ...utf16('abcd'), ...u32(1), ...i64(micros), ...i64(micros + 5e6),
    ...u32(1000), ...u32(2000), ...u32(10), ...u32(10), ...u32(1),
    ...u32(title.length), ...title, ...u32(body.length), ...body,
  ]
  return new Uint8Array([...u32(4 + fixed.length), ...fixed])
}

const bullet = (marker: number, checked = false) => [...u32(marker), ...u32(0), ...u32(checked ? 1 : 0), ...u32(1)]

test('Samsung checklists become Notes checklists, with no stray characters', () => {
  const lines = ['Passenger side fender', 'Paint for roof and trunk/Full repaint in championship white', 'Clutch + throughout bearing + rear main seal', 'Coilovers', 'Fitted wheels and tires (summer)']
  const note = parseNoteNote(noteNote(textBox('Car List'), textBox(lines.join('\n'), [], [[5, 0, 3, bullet(2)], [5, 3, 4, bullet(2, true)], [5, 4, 5, bullet(2)]])))
  const { title, html } = sdocxToHtml(note)
  assert.equal(title, 'Car List')
  assert.equal(html, `<ul data-type="taskList">${lines.map((l, i) => `<li data-type="taskItem" data-checked="${i === 3}"><p>${l}</p></li>`).join('')}</ul>`)
  assert.equal(new Date(note.created!).getUTCFullYear(), 2025)
})

test('lists, nesting, headings, marks and links', () => {
  const text = 'Plan\nFirst\nInner\nSecond\nSee site now\n\n'
  const html = sdocxToHtml(parseNoteNote(noteNote(textBox(''), textBox(text,
    [[5, 24, 27, [1, 0]], [9, 33, 36, [...u32(1), ...u32(0), ...u32(15), ...utf16('https://a.b/c&d')]]],
    [[10, 0, 1, [...u32(0), ...u32(3)]], [5, 1, 4, bullet(4)], [2, 2, 3, [...u32(1), ...u32(1)]], [5, 2, 3, bullet(8)]],
  )))).html
  assert.equal(html, '<h1>Plan</h1><ol><li><p>First</p><ul><li><p>Inner</p></li></ul></li><li><p>Second</p></li></ol><p><strong>See</strong> site <a href="https://a.b/c&amp;d">now</a></p>')
})

test('a broken file throws instead of giving garbage', () => {
  assert.throws(() => parseNoteNote(new Uint8Array([200, 0, 0, 0, 1, 2])))
})
