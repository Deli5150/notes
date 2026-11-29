import { fakeService, serviceFetch } from './services/net'
import { desktop, isAndroid, type LinkPreview } from './storage'

// Link previews (the cards under a note, src/editor/LinkPreviews.tsx, and link cards put in with
// Add Link): the page's title, description and picture. The desktop's main process fetches them
// (desktop/main.cjs link-preview), Android its native HTTP. Kept on this device so a note doesn't
// fetch its links each time it's opened.

const KEY = 'notes.link-previews'
const KEEP = 300
const WEEK = 7 * 24 * 3600_000

type Kept = { p: LinkPreview | null; at: number }
let kept: Record<string, Kept> | null = null
const pending = new Map<string, Promise<LinkPreview | null>>()

function cache(): Record<string, Kept> {
  if (kept) return kept
  try {
    kept = JSON.parse(localStorage.getItem(KEY) || '{}') as Record<string, Kept>
  } catch {
    kept = {}
  }
  return kept
}

function keep(url: string, p: LinkPreview | null): void {
  const c = cache()
  c[url] = { p, at: Date.now() }
  const urls = Object.keys(c)
  if (urls.length > KEEP) for (const u of urls.sort((a, b) => c[a].at - c[b].at).slice(0, urls.length - KEEP)) delete c[u]
  try {
    localStorage.setItem(KEY, JSON.stringify(c))
  } catch {}
}

/** A preview already fetched (undefined when it hasn't been). */
export function keptPreview(url: string): LinkPreview | null | undefined {
  const k = cache()[url]
  if (!k) return undefined
  // Pages that had no preview are tried again after a while.
  if (!k.p && Date.now() - k.at > WEEK) return undefined
  return k.p
}

/** Whether this device can fetch previews (not in a plain browser: other sites' CORS rules). */
export const canPreview = (): boolean => Boolean(desktop || isAndroid || fakeService())

export function linkPreview(url: string): Promise<LinkPreview | null> {
  if (!/^https?:\/\//i.test(url)) return Promise.resolve(null)
  const k = keptPreview(url)
  if (k !== undefined) return Promise.resolve(k)
  const running = pending.get(url)
  if (running) return running
  const p = fetchPreview(url)
    .catch(() => null)
    .then((preview) => {
      pending.delete(url)
      keep(url, preview?.title ? preview : null)
      return preview?.title ? preview : null
    })
  pending.set(url, p)
  return p
}

async function fetchPreview(url: string): Promise<LinkPreview | null> {
  if (desktop && !fakeService()) return desktop.linkPreview(url)
  if (!canPreview()) return null
  const res = await serviceFetch(url, { headers: { Accept: 'text/html' } })
  if (!res.ok) return null
  return parsePreview(url, res.text)
}

const decode = (s: string): string =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_m, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)))
    .trim()

/** A page's preview from its HTML (the same tags desktop/main.cjs reads). */
export function parsePreview(url: string, page: string): LinkPreview | null {
  const html = page.slice(0, 400_000)
  const meta = (prop: string) => {
    const tag = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*>`, 'i').exec(html)?.[0]
    return tag ? decode(/content=["']([^"']*)["']/i.exec(tag)?.[1] ?? '') : ''
  }
  const title = meta('og:title') || meta('twitter:title') || decode(/<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] ?? '')
  if (!title) return null
  let image = meta('og:image') || meta('twitter:image')
  try {
    if (image) image = new URL(image, url).toString()
  } catch {
    image = ''
  }
  let site = meta('og:site_name')
  try {
    site ||= new URL(url).hostname.replace(/^www\./, '')
  } catch {}
  return { url, title, description: meta('og:description') || meta('description') || undefined, image: image || undefined, site }
}
