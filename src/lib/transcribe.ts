import { serviceFetch, ServiceError } from './services/net'
import { secrets } from './storage'

// Recordings' transcripts and summaries: Google's Gemini, with the same key as Image Wand (kept on
// this device, never synced). The recording is sent to Google once; the transcript and summary come
// back together and are kept on the recording (attachment attrs `transcript`, `summary`).
// API: the Interactions API with inline audio (https://aistudio.google.com/docs/audio).

const API = 'https://generativelanguage.googleapis.com/v1beta/interactions'
const KEY = 'gemini-key'
/** The model in Google's audio docs; the second is the alias every key can use. */
const MODELS = ['gemini-4-hydrogen', 'gemini-flash-latest']
/** Inline requests are capped at 20 MB; base64 adds a third. */
const MAX_BYTES = 14 * 1024 * 1024

export const hasTranscribeKey = async (): Promise<boolean> => Boolean(await secrets.get(KEY))

const PROMPT = `Transcribe this recording word for word, in the language that is spoken. Leave out filler sounds (um, uh) but keep every word that carries meaning. Start a new paragraph when the speaker or the topic changes; when more than one person speaks, start each of their paragraphs with "Speaker 1:", "Speaker 2:" and so on.

Then summarise it: one or two sentences on what it is about, then the key points (decisions, to-dos, names, dates, numbers) as lines starting with "- ". Write the summary in the recording's language.

If nobody speaks in the recording, give an empty transcript and the summary "No speech in this recording."`

const SCHEMA = {
  type: 'object',
  properties: { transcript: { type: 'string' }, summary: { type: 'string' } },
  required: ['transcript', 'summary']
}

const b64 = (bytes: Uint8Array) => {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

/** The answer's text, wherever the API puts it (`output_text`, or `{ type: "text", text }` items). */
export function findText(value: unknown): string {
  if (value && typeof value === 'object' && typeof (value as { output_text?: unknown }).output_text === 'string') return (value as { output_text: string }).output_text
  const parts: string[] = []
  const walk = (v: unknown) => {
    if (!v || typeof v !== 'object') return
    if (Array.isArray(v)) return v.forEach(walk)
    const o = v as Record<string, unknown>
    if (typeof o.text === 'string' && (o.type === 'text' || o.type === undefined)) parts.push(o.text)
    for (const k of Object.keys(o)) if (k !== 'text' && k !== 'input') walk(o[k])
  }
  walk((value as { outputs?: unknown } | null)?.outputs ?? value)
  return parts.join('')
}

/** `{ transcript, summary }` from the answer's text (JSON, sometimes in a ``` fence). */
export function parseResult(text: string): { transcript: string; summary: string } {
  const json = text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')
  try {
    const o = JSON.parse(json) as { transcript?: unknown; summary?: unknown }
    return { transcript: String(o.transcript ?? '').trim(), summary: String(o.summary ?? '').trim() }
  } catch {
    // Plain text: it's all transcript.
    return { transcript: text.trim(), summary: '' }
  }
}

export async function transcribe(bytes: Uint8Array, mime: string): Promise<{ transcript: string; summary: string }> {
  const key = await secrets.get(KEY)
  if (!key) throw new ServiceError('Add your Gemini API key in Settings → Text → Gemini to transcribe recordings.')
  if (bytes.length > MAX_BYTES) throw new ServiceError('This recording is too long to transcribe (about an hour is the most).')
  const type = (mime || 'audio/webm').split(';')[0].trim()
  const input = [
    { type: 'text', text: PROMPT },
    { type: 'audio', mime_type: type, data: b64(bytes) }
  ]
  let res = null as Awaited<ReturnType<typeof serviceFetch>> | null
  for (const model of MODELS) {
    res = await serviceFetch(API, {
      method: 'POST',
      headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json', 'Api-Revision': '2026-05-20' },
      body: JSON.stringify({ model, input, response_format: { type: 'text', mime_type: 'application/json', schema: SCHEMA } })
    })
    // A model this key can't use (or that's gone): try the next one.
    if (res.status !== 404) break
  }
  if (!res) throw new ServiceError('Couldn’t reach Google.')
  if (res.status === 400 && /api.?key/i.test(res.text)) throw new ServiceError('Google didn’t accept the API key. Check it in Settings → Text → Gemini.')
  if (res.status === 401 || res.status === 403) throw new ServiceError('Google didn’t accept the API key (or it can’t use this model).')
  if (res.status === 429) throw new ServiceError('Too many requests right now (or the key’s quota is used up). Try again in a moment.')
  if (!res.ok) {
    let msg = ''
    try {
      msg = (JSON.parse(res.text) as { error?: { message?: string } }).error?.message ?? ''
    } catch {}
    throw new ServiceError(`Google answered ${res.status}${msg ? `: ${msg}` : ''}`)
  }
  const out = parseResult(findText(JSON.parse(res.text)))
  if (!out.transcript && !out.summary) throw new ServiceError('Google didn’t send a transcript back. Try again.')
  return out
}
