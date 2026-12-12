import type { Editor as TEditor } from '@tiptap/core'
import { create } from 'zustand'
import { attachmentBytes, putBlob } from '../lib/attachments'
import { useStore } from '../lib/store'
import { hasTranscribeKey, transcribe } from '../lib/transcribe'
import { toast } from '../ui/overlays'
import { useEditorRef } from './Editor'
import type { AttachmentAttrs } from './attachment'

// A recording session: Record Audio puts a recording straight into the note, where it shows live
// (waves, time, pause / stop) until it's done. The microphone is kept here, not in the note's view,
// so the recording carries on if you open another note. When it stops, the audio is saved as an
// attachment and (with a Gemini key) transcribed and summarised under it.
//
// While recording, the attachment has `rec` (the session's id) and no file yet; it's matched by
// that, then by its file (`att`) for the transcript, in the open note or, if another note is open,
// in the note's saved HTML.

export const BARS = 56

export interface Session {
  id: string
  noteId: string | null
  state: 'starting' | 'recording' | 'paused' | 'saving' | 'error'
  error: string
  elapsed: number
  levels: number[]
}

export const useRecording = create<{ session: Session | null; transcribing: Record<string, string> }>(() => ({ session: null, transcribing: {} }))

/** Transcribing: '' while working, else the error. Keyed by the recording's file. */
const setTranscribing = (att: string, v: string | null) =>
  useRecording.setState((s) => {
    const t = { ...s.transcribing }
    if (v === null) delete t[att]
    else t[att] = v
    return { transcribing: t }
  })

const patchSession = (p: Partial<Session>) => useRecording.setState((s) => (s.session ? { session: { ...s.session, ...p } } : s))

interface Live {
  stream: MediaStream | null
  rec: MediaRecorder | null
  ctx: AudioContext | null
  raf: number
  chunks: Blob[]
  started: number
  total: number
  cancelled: boolean
}
let live: Live | null = null

const micError = (e: unknown) =>
  (e as Error).name === 'NotAllowedError' ? 'Notes isn’t allowed to use the microphone. Allow it in your system’s privacy settings, then try again.' : (e as Error).name === 'NotFoundError' ? 'No microphone found.' : `Couldn’t start recording: ${(e as Error).message}`

function release() {
  if (!live) return
  cancelAnimationFrame(live.raf)
  live.stream?.getTracks().forEach((t) => t.stop())
  void live.ctx?.close().catch(() => {})
  live.stream = null
}

const recordingName = () => `Recording ${new Date().toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`

/** Starts recording into the note open in `editor`, where the cursor is. */
export function startRecording(editor: TEditor): void {
  if (useRecording.getState().session) {
    toast('Already recording')
    return
  }
  const id = `rec-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
  editor
    .chain()
    .focus()
    .insertContent([
      { type: 'attachment', attrs: { kind: 'audio', rec: id, name: recordingName(), createdAt: Date.now() } },
      { type: 'paragraph' }
    ])
    .run()
  useRecording.setState({ session: { id, noteId: useEditorRef.getState().noteId, state: 'starting', error: '', elapsed: 0, levels: Array(BARS).fill(0) } })
  const l: Live = { stream: null, rec: null, ctx: null, raf: 0, chunks: [], started: 0, total: 0, cancelled: false }
  live = l
  void (async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
      if (l.cancelled) return stream.getTracks().forEach((t) => t.stop())
      l.stream = stream
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported(m)) ?? ''
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
      rec.ondataavailable = (e) => e.data.size && l.chunks.push(e.data)
      rec.start(250)
      l.rec = rec
      l.started = Date.now()
      patchSession({ state: 'recording' })
      const ctx = new AudioContext()
      l.ctx = ctx
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 1024
      ctx.createMediaStreamSource(stream).connect(analyser)
      const buf = new Uint8Array(analyser.fftSize)
      let last = 0
      const tick = (t: number) => {
        l.raf = requestAnimationFrame(tick)
        if (t - last < 55) return
        last = t
        if (rec.state !== 'recording') return
        analyser.getByteTimeDomainData(buf)
        let sum = 0
        for (const v of buf) sum += ((v - 128) / 128) ** 2
        const level = Math.min(1, Math.sqrt(sum / buf.length) * 5)
        useRecording.setState((s) => (s.session ? { session: { ...s.session, levels: [...s.session.levels.slice(1), level], elapsed: l.total + Date.now() - l.started } } : s))
      }
      l.raf = requestAnimationFrame(tick)
    } catch (e) {
      release()
      patchSession({ state: 'error', error: micError(e) })
    }
  })()
}

export function togglePause(): void {
  const rec = live?.rec
  if (!live || !rec) return
  if (rec.state === 'recording') {
    rec.pause()
    live.total += Date.now() - live.started
    patchSession({ state: 'paused' })
  } else if (rec.state === 'paused') {
    rec.resume()
    live.started = Date.now()
    patchSession({ state: 'recording' })
  }
}

/** Throws the recording away (and its place in the note). */
export function cancelRecording(): void {
  const s = useRecording.getState().session
  if (!s) return
  if (live) {
    live.cancelled = true
    if (live.rec && live.rec.state !== 'inactive') {
      live.rec.onstop = null
      live.rec.stop()
    }
    release()
    live = null
  }
  useRecording.setState({ session: null })
  removeAudio(s.id)
}

/** Stops, saves the audio into the note, then transcribes it. */
export function stopRecording(): void {
  const s = useRecording.getState().session
  const l = live
  if (!s || !l) return
  const rec = l.rec
  if (!rec || rec.state === 'inactive') return cancelRecording()
  patchSession({ state: 'saving' })
  rec.onstop = async () => {
    release()
    live = null
    const blob = new Blob(l.chunks, { type: rec.mimeType || 'audio/webm' })
    try {
      const att = await putBlob(blob)
      const attrs = { att, mime: blob.type, size: blob.size, rec: null }
      if (!patchAudio({ rec: s.id }, attrs)) addAudioTo(s.noteId, { ...attrs, kind: 'audio', name: recordingName(), createdAt: Date.now() })
      useRecording.setState({ session: null })
      if (await hasTranscribeKey()) void transcribeRecording(att, blob.type)
    } catch (e) {
      patchSession({ state: 'error', error: `Couldn’t save the recording: ${(e as Error).message}` })
    }
  }
  rec.stop()
}

/** Transcribes (and summarises) a saved recording, keeping both on it. */
export async function transcribeRecording(att: string, mime: string): Promise<void> {
  if (useRecording.getState().transcribing[att] === '') return
  setTranscribing(att, '')
  try {
    const bytes = await attachmentBytes(att)
    if (!bytes) throw new Error('The recording isn’t on this device yet.')
    const { transcript, summary } = await transcribe(bytes, mime)
    patchAudio({ att }, { transcript, summary })
    setTranscribing(att, null)
  } catch (e) {
    setTranscribing(att, (e as Error).message)
  }
}

type Match = { rec: string } | { att: string }
const matches = (a: Partial<AttachmentAttrs> & { rec?: string | null }, m: Match) => a.kind === 'audio' && ('rec' in m ? a.rec === m.rec : a.att === m.att)
const dataName = (k: string) => (k === 'createdAt' ? 'data-created' : `data-${k}`)

/** Changes the matching recording: in the open note, else in whichever note's HTML has it. */
export function patchAudio(m: Match, attrs: Record<string, unknown>): boolean {
  const editor = useEditorRef.getState().editor
  if (editor && !editor.isDestroyed) {
    let found = false
    const tr = editor.state.tr
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'attachment' && matches(node.attrs, m)) {
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs })
        found = true
      }
    })
    if (found) {
      editor.view.dispatch(tr)
      return true
    }
  }
  const sel = 'rec' in m ? `figure[data-kind="audio"][data-rec="${m.rec}"]` : `figure[data-kind="audio"][data-att="${m.att}"]`
  let found = false
  for (const n of useStore.getState().notes) {
    if (n.locked || !n.html.includes('rec' in m ? m.rec : m.att)) continue
    const doc = new DOMParser().parseFromString(n.html, 'text/html')
    const els = doc.body.querySelectorAll(sel)
    if (!els.length) continue
    els.forEach((el) => {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === '' || v === undefined) el.removeAttribute(dataName(k))
        else el.setAttribute(dataName(k), String(v))
      }
    })
    useStore.getState().setContent(n.id, doc.body.innerHTML)
    found = true
  }
  return found
}

function removeAudio(rec: string) {
  const editor = useEditorRef.getState().editor
  if (editor && !editor.isDestroyed) {
    let at = -1
    let size = 0
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'attachment' && matches(node.attrs, { rec })) {
        at = pos
        size = node.nodeSize
      }
    })
    if (at >= 0) return void editor.view.dispatch(editor.state.tr.delete(at, at + size))
  }
  for (const n of useStore.getState().notes) {
    if (!n.html.includes(rec)) continue
    const doc = new DOMParser().parseFromString(n.html, 'text/html')
    doc.body.querySelectorAll(`figure[data-rec="${rec}"]`).forEach((el) => el.remove())
    useStore.getState().setContent(n.id, doc.body.innerHTML)
  }
}

/** The recording's place was removed (undone) while it recorded: it goes at the end of its note. */
function addAudioTo(noteId: string | null, attrs: Partial<AttachmentAttrs>) {
  const { editor, noteId: open } = useEditorRef.getState()
  if (editor && !editor.isDestroyed && (open === noteId || !noteId)) {
    editor.chain().insertContentAt(editor.state.doc.content.size, { type: 'attachment', attrs }).run()
    return
  }
  const note = noteId ? useStore.getState().notes.find((n) => n.id === noteId) : null
  if (!note || note.locked) return
  const fig = document.createElement('figure')
  fig.setAttribute('data-attachment', '')
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined && v !== '') fig.setAttribute(dataName(k), String(v))
  fig.textContent = attrs.name ?? ''
  useStore.getState().setContent(note.id, note.html + fig.outerHTML)
}

/** Waits for the editor to show `noteId` (a note just made). */
export function editorFor(noteId: string, ms = 4000): Promise<TEditor | null> {
  const now = useEditorRef.getState()
  if (now.noteId === noteId && now.editor) return Promise.resolve(now.editor)
  return new Promise((resolve) => {
    const timer = setTimeout(() => (stop(), resolve(null)), ms)
    const stop = useEditorRef.subscribe((s) => {
      if (s.noteId === noteId && s.editor) {
        clearTimeout(timer)
        stop()
        resolve(s.editor)
      }
    })
  })
}
