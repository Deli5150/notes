// Samsung Notes' note.note (inside a .sdocx zip): a binary record whose title and body are rich-text
// boxes. Each box keeps its text as UTF-16 with style spans (bold, italic, links… by UTF-16 offset)
// and paragraph records (checkbox, bullet and numbered lists, indent, heading style by paragraph
// number, paragraphs being split at \n or \r). Read here into Notes HTML; the layout follows the
// open reverse-engineering of the format (github.com/twangodev/sdocx), written fresh for Notes.

export interface SdocxSpan { type: number; start: number; end: number; payload: Uint8Array }
export interface SdocxParagraph { type: number; start: number; end: number; payload: Uint8Array }
export interface SdocxText { text: string; spans: SdocxSpan[]; paragraphs: SdocxParagraph[] }
export interface SdocxNote { title: SdocxText | null; body: SdocxText | null; created?: number; modified?: number }

class Reader {
  pos: number
  private view: DataView
  constructor(private bytes: Uint8Array, start = 0, private end = bytes.length) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    this.pos = start
  }
  get remaining() { return this.end - this.pos }
  private need(n: number) {
    if (n < 0 || this.pos + n > this.end) throw new Error('sdocx: record ends early')
  }
  u8() { this.need(1); return this.bytes[this.pos++] }
  u16() { this.need(2); const v = this.view.getUint16(this.pos, true); this.pos += 2; return v }
  i16() { this.need(2); const v = this.view.getInt16(this.pos, true); this.pos += 2; return v }
  u32() { this.need(4); const v = this.view.getUint32(this.pos, true); this.pos += 4; return v }
  i64() { this.need(8); const v = Number(this.view.getBigInt64(this.pos, true)); this.pos += 8; return v }
  bytesOf(n: number) { this.need(n); const b = this.bytes.subarray(this.pos, this.pos + n); this.pos += n; return b }
  utf16(units: number) {
    const b = this.bytesOf(units * 2)
    let s = ''
    for (let i = 0; i < b.length; i += 2) s += String.fromCharCode(b[i] | (b[i + 1] << 8))
    return s
  }
  /** A sub-reader over the next `n` bytes (and skips them here). */
  sub(n: number) { this.need(n); const r = new Reader(this.bytes, this.pos, this.pos + n); this.pos += n; return r }
  /** A bit mask: a byte count, then the bytes. */
  mask() { return this.bytesOf(this.u8()) }
}

const hasBit = (mask: Uint8Array, bit: number) => ((mask[bit >> 3] ?? 0) & (1 << (bit & 7))) !== 0

/** One frame: size, kind, the offset of its flexible part, two masks, then fixed and flexible data. */
function frame(r: Reader): { kind: number; fields: Uint8Array; flexible: Reader } {
  const start = r.pos
  const size = r.u32()
  if (size < 12) throw new Error('sdocx: bad frame')
  const data = r.sub(size - 4)
  const kind = data.i16()
  const flexOffset = data.u32()
  data.mask()
  const fields = data.mask()
  const fixedEnd = flexOffset === 0 && !fields.some((b) => b) ? size : flexOffset
  if (fixedEnd < data.pos - start || fixedEnd > size) throw new Error('sdocx: bad frame offset')
  data.pos = start + fixedEnd
  return { kind, fields, flexible: data }
}

/** A rich-text box: its placement frame, a shape frame, then the shape-text frame with the text. */
function textBox(r: Reader): SdocxText | null {
  frame(r) // placement (kind 0)
  frame(r) // shape (kind 6)
  const st = frame(r)
  if (st.kind !== 7 || !hasBit(st.fields, 0)) return null
  const c = st.flexible.sub(st.flexible.u32())
  const text = c.utf16(c.u32())
  const spans: SdocxSpan[] = []
  for (let n = c.u32(); n > 0; n--) {
    const s = c.sub(c.u16())
    spans.push({ type: s.u32(), start: s.u32(), end: s.u32(), payload: (s.u32(), s.bytesOf(s.remaining)) })
  }
  const paragraphs: SdocxParagraph[] = []
  for (let n = c.u32(); n > 0; n--) {
    const p = c.sub(c.u16())
    paragraphs.push({ type: p.u32(), start: p.u32(), end: p.u32(), payload: p.bytesOf(p.remaining) })
  }
  return { text, spans, paragraphs }
}

/** Times are stored in microseconds (or milliseconds in older files); anything else is dropped. */
function time(v: number): number | undefined {
  const ms = v > 1e14 ? Math.round(v / 1000) : v
  return ms > 946684800000 && ms < 4102444800000 ? ms : undefined
}

export function parseNoteNote(bytes: Uint8Array): SdocxNote {
  const r = new Reader(bytes)
  const fixedEnd = r.u32()
  if (fixedEnd < 4 || fixedEnd > bytes.length) throw new Error('sdocx: bad header')
  const h = new Reader(bytes, 4, fixedEnd)
  h.mask()
  h.mask()
  h.u32() // format version
  h.utf16(h.u16()) // note id
  h.u32() // revision
  const created = time(h.i64())
  const modified = time(h.i64())
  for (let i = 0; i < 5; i++) h.u32() // width, height, paddings, minimum version
  let title: SdocxText | null = null
  let body: SdocxText | null = null
  try { title = textBox(h.sub(h.u32())) } catch { /* a note without a readable title */ }
  body = textBox(h.sub(h.u32()))
  return { title, body, created, modified }
}

// ── To Notes HTML ────────────────────────────────────────────────────────────────────────────

const u32At = (b: Uint8Array, o: number) => (o + 4 <= b.length ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0 : undefined)
const on = (s: SdocxSpan) => s.payload.length < 2 || (s.payload[0] | (s.payload[1] << 8)) === 1

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// Span kinds → the marks Notes has.
const MARKS: Record<number, [string, string]> = {
  5: ['<strong>', '</strong>'],
  6: ['<em>', '</em>'],
  7: ['<u>', '</u>'],
  20: ['<s>', '</s>'],
}

function linkOf(s: SdocxSpan, text: string): string | null {
  const len = u32At(s.payload, 8) ?? 0
  let url = ''
  for (let i = 0; i < len && 12 + i * 2 + 1 < s.payload.length; i++) url += String.fromCharCode(s.payload[12 + i * 2] | (s.payload[13 + i * 2] << 8))
  url = (url || text.slice(s.start, s.end)).trim()
  if (/^www\./i.test(url)) url = `https://${url}`
  return /^(https?:|mailto:|tel:)/i.test(url) ? url : null
}

/** One paragraph's text (UTF-16 range from..to of the whole text) with its marks, as inline HTML. */
function inline(t: SdocxText, from: number, to: number): string {
  type Edge = { at: number; open: string; close: string; start: number }
  const marks: Edge[] = []
  for (const s of t.spans) {
    const a = Math.max(s.start, from)
    const b = Math.min(s.end, to)
    if (a >= b) continue
    if (MARKS[s.type] && on(s)) marks.push({ at: a, start: b, open: MARKS[s.type][0], close: MARKS[s.type][1] })
    else if (s.type === 17) {
      const argb = u32At(s.payload, 0)
      if (argb && argb >>> 24) marks.push({ at: a, start: b, open: '<mark>', close: '</mark>' })
    } else if (s.type === 9) {
      const url = linkOf(s, t.text)
      if (url) marks.push({ at: a, start: b, open: `<a href="${escape(url)}">`, close: '</a>' })
    }
  }
  // Cut the text at every mark boundary; each piece wraps itself in the marks that cover it.
  const cuts = [...new Set([from, to, ...marks.flatMap((m) => [m.at, m.start])])].sort((x, y) => x - y)
  let html = ''
  for (let i = 0; i + 1 < cuts.length; i++) {
    const [a, b] = [cuts[i], cuts[i + 1]]
    // Object placeholders (pictures, tables… placed in the text) aren't text.
    const piece = t.text.slice(a, b).replace(/[￼\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    if (!piece) continue
    const cover = marks.filter((m) => m.at <= a && m.start >= b)
    html += cover.map((m) => m.open).join('') + escape(piece) + cover.map((m) => m.close).reverse().join('')
  }
  return html
}

type ListKind = 'task' | 'ol' | 'ul'
interface Para { html: string; list?: ListKind; checked?: boolean; level: number; heading?: number }

// Samsung's list markers: 2 checkbox; 4–7 and 10 numbered (digits, circled, letters, roman); the rest bullets.
const listKind = (marker: number): ListKind | undefined => (marker === 0 ? undefined : marker === 2 ? 'task' : [4, 5, 6, 7, 10].includes(marker) ? 'ol' : 'ul')

function paragraphs(t: SdocxText): Para[] {
  const out: Para[] = []
  let start = 0
  for (let i = 0; i <= t.text.length; i++) {
    if (i < t.text.length && t.text[i] !== '\n' && t.text[i] !== '\r') continue
    const n = out.length
    const rec = (type: number) => t.paragraphs.filter((p) => p.type === type && p.start <= n && p.end > n).pop()
    const bullet = rec(5)
    const indent = rec(2)
    const style = rec(10)
    const kind = bullet ? listKind(u32At(bullet.payload, 0) ?? 0) : undefined
    const s = style ? u32At(style.payload, 0) : undefined
    out.push({
      html: inline(t, start, i),
      list: kind,
      checked: kind === 'task' ? (u32At(bullet!.payload, 8) ?? 0) !== 0 : undefined,
      level: Math.min(8, indent ? (u32At(indent.payload, 0) ?? 0) : 0),
      heading: s != null && s <= 2 ? s + 1 : undefined,
    })
    start = i + 1
  }
  return out
}

/** Paragraphs → HTML, with list runs grouped (and nested by indent level). */
function blocks(paras: Para[]): string {
  let html = ''
  let i = 0
  while (i < paras.length) {
    const p = paras[i]
    if (!p.list) {
      const tag = p.heading ? `h${p.heading}` : 'p'
      html += `<${tag}>${p.html}</${tag}>`
      i++
      continue
    }
    const run: Para[] = []
    while (i < paras.length && paras[i].list) run.push({ ...paras[i++] })
    // Levels from the first item's, each at most one deeper than the item before it.
    const base = run[0].level
    run.forEach((q, k) => { q.level = k ? Math.min(Math.max(0, q.level - base), run[k - 1].level + 1) : 0 })
    html += list(run, 0, 0).html
  }
  return html
}

function open(kind: ListKind) { return kind === 'task' ? '<ul data-type="taskList">' : `<${kind}>` }
function close(kind: ListKind) { return kind === 'task' ? '</ul>' : `</${kind}>` }
function item(p: Para, inner: string) {
  const body = `<p>${p.html}</p>${inner}`
  return p.list === 'task' ? `<li data-type="taskItem" data-checked="${p.checked ? 'true' : 'false'}">${body}</li>` : `<li>${body}</li>`
}

/** Lists from run[i…] at `level`: items deeper than it nest inside the item before them. */
function list(run: Para[], i: number, level: number): { html: string; next: number } {
  let html = ''
  let kind: ListKind | undefined
  while (i < run.length && run[i].level >= level) {
    const p = run[i]
    if (kind !== p.list) {
      if (kind) html += close(kind)
      kind = p.list!
      html += open(kind)
    }
    i++
    let inner = ''
    if (i < run.length && run[i].level > level) {
      const r = list(run, i, level + 1)
      inner = r.html
      i = r.next
    }
    html += item(p, inner)
  }
  if (kind) html += close(kind)
  return { html, next: i }
}

/** The note's body as Notes HTML (title separately, plain text). */
export function sdocxToHtml(note: SdocxNote): { title: string; html: string } {
  const title = (note.title?.text ?? '').replace(/[￼\r\n]+/g, ' ').trim()
  const paras = note.body ? paragraphs(note.body) : []
  // Drop trailing empty paragraphs.
  while (paras.length && !paras[paras.length - 1].html && !paras[paras.length - 1].list) paras.pop()
  return { title, html: blocks(paras) }
}
