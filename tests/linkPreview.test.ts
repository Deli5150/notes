import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parsePreview } from '../src/lib/linkPreview'

// Link previews under a note (issue #5): what a page's HTML gives.

test('a page’s preview comes from its Open Graph tags', () => {
  const html = `<html><head><title>Fallback</title>
    <meta property="og:title" content="Delta &amp; Notes">
    <meta name="description" content="Plain description">
    <meta property="og:description" content="A notes app &#x2014; fast">
    <meta property="og:image" content="/card.png">
    <meta property="og:site_name" content="Example"></head></html>`
  assert.deepEqual(parsePreview('https://www.example.com/a/b', html), {
    url: 'https://www.example.com/a/b',
    title: 'Delta & Notes',
    description: 'A notes app — fast',
    image: 'https://www.example.com/card.png',
    site: 'Example'
  })
})

test('without Open Graph tags, the title and the address do', () => {
  const p = parsePreview('https://www.example.com/', '<title>Just a title</title>')
  assert.equal(p?.title, 'Just a title')
  assert.equal(p?.site, 'example.com')
  assert.equal(p?.image, undefined)
})

test('a page with no title has no preview', () => {
  assert.equal(parsePreview('https://example.com/', '<p>nothing</p>'), null)
})
