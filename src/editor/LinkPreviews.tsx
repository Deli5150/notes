import type { Editor } from '@tiptap/core'
import type { Node as PMNode } from '@tiptap/pm/model'
import { Globe, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { keptPreview, linkPreview } from '../lib/linkPreview'
import { openExternal, type LinkPreview } from '../lib/storage'
import { useStore } from '../lib/store'
import type { Note } from '../lib/types'

// Under a note: a card for each web link in it (issue #5), so you can see where a link goes before
// opening it. Links that already have a card in the note (Add Link's) are left out. Hidden per
// note with the × or the ••• menu's Link Previews (`note.linkPreviews` false).

const MOST = 8

/** The note's web links, in order, each once. */
export function webLinks(doc: PMNode): string[] {
  const cards = new Set<string>()
  const links: string[] = []
  doc.descendants((node) => {
    if (node.type.name === 'attachment' && node.attrs.kind === 'link' && node.attrs.src) cards.add(String(node.attrs.src))
    if (node.isText) {
      for (const m of node.marks) {
        const href = m.type.name === 'link' ? String(m.attrs.href ?? '') : ''
        if (/^https?:\/\/[^/\s]+\.[^/\s]/i.test(href) && !links.includes(href)) links.push(href)
      }
    }
  })
  return links.filter((l) => !cards.has(l)).slice(0, MOST)
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i])

export function LinkPreviews({ editor, note }: { editor: Editor; note: Note }) {
  const [links, setLinks] = useState(() => webLinks(editor.state.doc))

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    const update = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => !editor.isDestroyed && setLinks((old) => (same(old, webLinks(editor.state.doc)) ? old : webLinks(editor.state.doc))), 500)
    }
    update()
    editor.on('update', update)
    return () => {
      if (timer) clearTimeout(timer)
      editor.off('update', update)
    }
  }, [editor])

  if (!links.length) return null
  return (
    <div className="link-previews" contentEditable={false} onMouseDown={(e) => e.stopPropagation()}>
      <div className="link-previews-head">
        <span>Links</span>
        <button className="link-previews-hide" title="Hide link previews in this note (••• → Link Previews shows them again)" onClick={() => useStore.getState().updateNote(note.id, { linkPreviews: false })}>
          <X size={13} />
        </button>
      </div>
      <div className="link-previews-list">
        {links.map((url) => (
          <LinkCard key={url} url={url} />
        ))}
      </div>
    </div>
  )
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return url
  }
}

function LinkCard({ url }: { url: string }) {
  const [preview, setPreview] = useState<LinkPreview | null | undefined>(() => keptPreview(url))
  const [badImage, setBadImage] = useState(false)

  useEffect(() => {
    if (preview !== undefined) return
    let live = true
    void linkPreview(url).then((p) => live && setPreview(p))
    return () => {
      live = false
    }
  }, [url, preview])

  const host = hostOf(url)
  const image = preview?.image && !badImage ? preview.image : null
  return (
    <a
      className={`link-card${preview === undefined ? ' is-loading' : ''}`}
      href={url}
      title={url}
      onClick={(e) => {
        e.preventDefault()
        openExternal(url)
      }}
    >
      {image ? (
        <img src={image} alt="" draggable={false} referrerPolicy="no-referrer" onError={() => setBadImage(true)} />
      ) : (
        <span className="link-card-icon">
          <Globe size={18} />
        </span>
      )}
      <span className="link-card-text">
        <span className="link-card-title">{preview?.title || (preview === undefined ? host : url.replace(/^https?:\/\/(www\.)?/i, ''))}</span>
        {preview?.description && <span className="link-card-desc">{preview.description}</span>}
        <span className="link-card-site">{preview?.site && preview.site !== host ? `${preview.site} · ${host}` : host}</span>
      </span>
    </a>
  )
}
