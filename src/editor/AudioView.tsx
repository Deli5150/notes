import { NodeViewWrapper } from '@tiptap/react'
import { Check, Copy, Download, Pause, Play, RotateCcw, Sparkles, Square, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { attachmentBytes } from '../lib/attachments'
import { useUi } from '../lib/ui'
import { hasTranscribeKey } from '../lib/transcribe'
import { toast } from '../ui/overlays'
import { saveAttachment, type AttachmentAttrs } from './attachment'
import { BARS, cancelRecording, stopRecording, togglePause, transcribeRecording, useRecording } from './recording'

// A recording in a note: live while it records (waves, time, pause / stop), then a player with the
// recording's waveform, and under it the transcript or the summary (a toggle between the two).

const clock = (s: number) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00')

const PEAKS = 72
const peaksCache = new Map<string, { peaks: number[]; duration: number }>()

/** The recording's loudness in PEAKS bars (0–1), and how long it is. */
async function peaksOf(att: string): Promise<{ peaks: number[]; duration: number } | null> {
  const kept = peaksCache.get(att)
  if (kept) return kept
  const bytes = await attachmentBytes(att)
  if (!bytes) return null
  const ctx = new AudioContext()
  try {
    const buf = await ctx.decodeAudioData(bytes.slice().buffer)
    const data = buf.getChannelData(0)
    const step = Math.max(1, Math.floor(data.length / PEAKS))
    const raw: number[] = []
    for (let i = 0; i < PEAKS; i++) {
      let sum = 0
      for (let j = i * step; j < Math.min(data.length, (i + 1) * step); j++) sum += data[j] * data[j]
      raw.push(Math.sqrt(sum / step))
    }
    const max = Math.max(...raw, 0.0001)
    const out = { peaks: raw.map((v) => v / max), duration: buf.duration }
    peaksCache.set(att, out)
    return out
  } catch {
    return null
  } finally {
    void ctx.close().catch(() => {})
  }
}

interface Props {
  a: AttachmentAttrs
  url: string
  selected: boolean
  editable: boolean
  update: (attrs: Partial<AttachmentAttrs>) => void
  onDelete?: () => void
}

export function AudioView(props: Props) {
  const { a, selected } = props
  return (
    <NodeViewWrapper className={`att att-audio${selected ? ' is-selected' : ''}`}>
      <div contentEditable={false} className="rec-wrap">
        {a.rec ? <LiveBox {...props} /> : <Player {...props} />}
        {!a.rec && a.att && <Words {...props} />}
      </div>
    </NodeViewWrapper>
  )
}

function LiveBox({ a, onDelete }: Props) {
  const session = useRecording((s) => (s.session?.id === a.rec ? s.session : null))
  if (!session) {
    return (
      <div className="rec-box is-ended">
        <div className="rec-head">
          <span className="rec-label">This recording didn’t finish.</span>
          {onDelete && (
            <button className="rec-icon" title="Delete" onClick={onDelete}>
              <Trash2 size={15} />
            </button>
          )}
        </div>
      </div>
    )
  }
  const { state, levels, elapsed, error } = session
  if (state === 'error') {
    return (
      <div className="rec-box is-error">
        <div className="rec-message">{error}</div>
        <div className="rec-actions">
          <button className="btn" onClick={cancelRecording}>
            Remove
          </button>
        </div>
      </div>
    )
  }
  const paused = state === 'paused'
  return (
    <div className={`rec-box is-live${paused ? ' is-paused' : ''}`}>
      <div className="rec-head">
        <span className="rec-label">
          <span className="rec-dot" />
          {state === 'starting' ? 'Starting…' : state === 'saving' ? 'Saving…' : paused ? 'Paused' : 'Recording'}
        </span>
        <span className="rec-clock">{clock(elapsed / 1000)}</span>
      </div>
      <div className="rec-wave is-live" aria-hidden>
        {levels.slice(-BARS).map((l, i) => (
          <span key={i} style={{ transform: `scaleY(${0.06 + l * 0.94})` }} />
        ))}
      </div>
      <div className="rec-actions">
        <button className="rec-text-btn" disabled={state === 'saving'} onClick={cancelRecording}>
          Discard
        </button>
        <div className="rec-controls">
          <button className="rec-round" title={paused ? 'Resume' : 'Pause'} disabled={state !== 'recording' && !paused} onClick={togglePause}>
            {paused ? <span className="rec-resume" /> : <Pause size={18} fill="currentColor" />}
          </button>
          <button className="rec-round is-stop" title="Stop" disabled={state === 'starting' || state === 'saving'} onClick={stopRecording}>
            <Square size={16} fill="currentColor" />
          </button>
        </div>
        <span className="rec-text-btn is-spacer" />
      </div>
    </div>
  )
}

function Player({ a, url, onDelete }: Props) {
  const ref = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [peaks, setPeaks] = useState<number[] | null>(null)
  useEffect(() => {
    let live = true
    if (a.att)
      void peaksOf(a.att).then((p) => {
        if (!live || !p) return
        setPeaks(p.peaks)
        if (Number.isFinite(p.duration)) setDuration(p.duration)
      })
    return () => {
      live = false
    }
  }, [a.att])
  const seek = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = ref.current
    if (!el || !duration) return
    const r = e.currentTarget.getBoundingClientRect()
    el.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * duration
    setTime(el.currentTime)
  }
  const done = duration ? time / duration : 0
  return (
    <div className="rec-box">
      <div className="rec-player">
        <button className="rec-play" disabled={!url} onClick={() => (playing ? ref.current?.pause() : void ref.current?.play())} title={playing ? 'Pause' : 'Play'}>
          {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
        </button>
        <div className="rec-body">
          <div className="rec-head">
            <span className="rec-title">{a.name || 'Recording'}</span>
            <span className="rec-icons">
              <button className="rec-icon" title="Save as…" onClick={() => void saveAttachment(a)}>
                <Download size={15} />
              </button>
              {onDelete && (
                <button className="rec-icon" title="Delete" onClick={onDelete}>
                  <Trash2 size={15} />
                </button>
              )}
            </span>
          </div>
          <div
            className="rec-wave is-seek"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              seek(e)
            }}
            onPointerMove={(e) => e.buttons && seek(e)}
          >
            {(peaks ?? Array<number>(PEAKS).fill(0.15)).map((p, i) => (
              <span key={i} className={(i + 0.5) / PEAKS <= done ? 'is-played' : ''} style={{ transform: `scaleY(${0.08 + p * 0.92})` }} />
            ))}
          </div>
          <div className="rec-times">
            <span>{clock(time)}</span>
            <span>{clock(duration)}</span>
          </div>
        </div>
      </div>
      <audio
        ref={ref}
        src={url || undefined}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration
          if (Number.isFinite(d)) setDuration(d)
        }}
      />
    </div>
  )
}

const BULLET = /^\s*[-•*]\s+/

/** Paragraphs, with runs of "- " lines as a list. */
function blocks(text: string): React.ReactNode[] {
  const out: React.ReactNode[] = []
  let list: string[] = []
  const flush = () => {
    if (list.length) out.push(<ul key={out.length}>{list.map((l, i) => <li key={i}>{l}</li>)}</ul>)
    list = []
  }
  for (const line of text.split(/\n+/)) {
    if (!line.trim()) continue
    if (BULLET.test(line)) list.push(line.replace(BULLET, ''))
    else {
      flush()
      out.push(<p key={out.length}>{line}</p>)
    }
  }
  flush()
  return out
}

function Words({ a, editable, update }: Props) {
  const status = useRecording((s) => (a.att ? s.transcribing[a.att] : undefined))
  const [copied, setCopied] = useState(false)
  const has = Boolean(a.transcript || a.summary)
  const show = a.show === 'summary' ? 'summary' : 'transcript'
  const text = show === 'summary' ? a.summary : a.transcript

  const start = async () => {
    if (!a.att) return
    if (!(await hasTranscribeKey())) {
      toast('Add a Gemini API key to transcribe recordings', { label: 'Settings', run: () => useUi.setState({ settings: 'editor' }) })
      return
    }
    void transcribeRecording(a.att, a.mime)
  }

  if (status === '') {
    return (
      <div className="rec-words is-working">
        <span className="rec-dots">
          <i />
          <i />
          <i />
        </span>
        Transcribing…
      </div>
    )
  }
  if (status) {
    return (
      <div className="rec-words is-error">
        <span>{status}</span>
        {editable && (
          <button className="rec-text-btn" onClick={() => void start()}>
            <RotateCcw size={13} /> Try Again
          </button>
        )}
      </div>
    )
  }
  if (!has) {
    return editable ? (
      <div className="rec-words is-empty">
        <button className="rec-text-btn" onClick={() => void start()}>
          <Sparkles size={13} /> Transcribe
        </button>
      </div>
    ) : null
  }
  return (
    <div className="rec-words">
      <div className="rec-bar">
        <div className="rec-seg" role="tablist">
          {(['transcript', 'summary'] as const).map((k) => (
            <button key={k} role="tab" aria-selected={show === k} className={show === k ? 'is-on' : ''} onClick={() => show !== k && update({ show: k })}>
              {k === 'transcript' ? 'Transcript' : 'Summary'}
            </button>
          ))}
        </div>
        <button
          className="rec-icon"
          title="Copy"
          disabled={!text}
          onClick={() => {
            void navigator.clipboard.writeText(text ?? '')
            setCopied(true)
            setTimeout(() => setCopied(false), 1400)
          }}
        >
          {copied ? <Check size={14} /> : <Copy size={14} />}
        </button>
      </div>
      <div className="rec-text" key={show}>
        {text ? blocks(text) : <p className="rec-none">{show === 'summary' ? 'No summary.' : 'No speech in this recording.'}</p>}
      </div>
    </div>
  )
}
