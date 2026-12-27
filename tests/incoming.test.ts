import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sharedHtml, summaryHtml } from '../src/lib/incoming.ts'

const day = new Date(2026, 11, 27)
const page = { page: true, title: 'Cat', url: 'https://www.example.org/wiki/Cat?a=1&b=2', text: '' }
const date = day.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
const top = `<p><a href="https://www.example.org/wiki/Cat?a=1&amp;b=2">example.org</a> · ${date}</p>`

test('a summary: the site and the day, the opening, headings', () => {
  assert.equal(summaryHtml({ ...page, text: 'What it is.\n\n## Food\n\nThey eat.' }, day), `${top}<p></p><p>What it is.</p><p></p><h2>Food</h2><p>They eat.</p>`)
})

test('loose sentences are one list', () => {
  assert.equal(summaryHtml({ ...page, text: 'One.\n\n- Two.\n\n- Three.' }, day), `${top}<p></p><p>One.</p><p></p><ul><li><p>Two.</p></li><li><p>Three.</p></li></ul>`)
})

test('nothing from outside is taken as HTML, and only web addresses are links', () => {
  const html = summaryHtml({ ...page, url: 'javascript:alert(1)', text: '<img src=x onerror=alert(1)>\n\n## <b>x' }, day)
  assert.equal(html, `<p>${date}</p><p></p><p>&lt;img src=x onerror=alert(1)&gt;</p><p></p><h2>&lt;b&gt;x</h2>`)
  assert.equal(sharedHtml('a <i>\nsee https://example.org/?a=1&b=2 now'), '<p>a &lt;i&gt;</p><p>see <a href="https://example.org/?a=1&amp;b=2">https://example.org/?a=1&amp;b=2</a> now</p>')
})
