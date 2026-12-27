import { escapeHtml } from './content'

// What other Android apps hand to Notes (NotesNativePlugin.java, "incoming"): SearchUP's summary of a
// web page, and text shared with Android's share menu. All of it is someone else's text, so nothing in
// it is taken as HTML.

export interface Incoming {
  /** A summary to keep in Web Summaries, not something shared. */
  page: boolean
  title: string
  url: string
  text: string
}

/** Web Summaries has the same id on every device, so that Sync sees one folder. */
export const WEB_SUMMARIES = 'web-summaries'

const webAddress = (s: string): URL | null => {
  try {
    const u = new URL(s)
    return u.protocol === 'https:' || u.protocol === 'http:' ? u : null
  } catch {
    return null
  }
}

const link = (u: URL, label: string) => `<a href="${escapeHtml(u.href)}">${escapeHtml(label)}</a>`

/** Escaped text with its web addresses as links. */
const withLinks = (s: string): string =>
  s
    .split(/(https?:\/\/[^\s<>"]+)/g)
    .map((part, i) => {
      const u = i % 2 ? webAddress(part) : null
      return u ? link(u, part) : escapeHtml(part)
    })
    .join('')

/** The site and the day, then the summary: "## " starts a heading, "- " an item of a list. Paragraphs have no space of their own, so an empty line goes between the parts. */
export function summaryHtml(p: Incoming, day = new Date()): string {
  const u = webAddress(p.url)
  const date = escapeHtml(day.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }))
  let html = `<p>${u ? `${link(u, u.hostname.replace(/^www\./, ''))} · ` : ''}${date}</p>`
  let list: string[] = []
  const endList = () => {
    if (list.length) html += `<p></p><ul>${list.map((l) => `<li><p>${l}</p></li>`).join('')}</ul>`
    list = []
  }
  for (const block of p.text.replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
    const t = block.trim()
    if (!t) continue
    if (t.startsWith('- ')) {
      list.push(escapeHtml(t.slice(2)))
      continue
    }
    endList()
    html += t.startsWith('## ') ? `<p></p><h2>${escapeHtml(t.slice(3))}</h2>` : `${html.endsWith('</h2>') ? '' : '<p></p>'}<p>${escapeHtml(t)}</p>`
  }
  endList()
  return html
}

export const sharedHtml = (text: string): string =>
  text
    .trim()
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => `<p>${withLinks(l)}</p>`)
    .join('')
