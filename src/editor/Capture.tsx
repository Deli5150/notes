import { Camera, RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { putBlob } from '../lib/attachments'
import { openDialog } from '../ui/overlays'
import type { AttachmentAttrs } from './attachment'

// Scanning documents (or taking a photo) with the camera. (Recordings: recording.ts.)

/** Makes a photo of a page look scanned: grey, brighter paper, darker ink. */
function enhance(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d')!
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
  const d = img.data
  for (let i = 0; i < d.length; i += 4) {
    const g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
    const v = Math.max(0, Math.min(255, (g - 90) * 1.9 + 90))
    d[i] = d[i + 1] = d[i + 2] = v
  }
  ctx.putImageData(img, 0, 0)
}

function Scanner({ mode, onDone, onCancel }: { mode: 'scan' | 'photo'; onDone: (shots: Blob[]) => void; onCancel: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState('')
  const [shots, setShots] = useState<Array<{ blob: Blob; url: string }>>([])
  const [filter, setFilter] = useState(mode === 'scan')
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [device, setDevice] = useState<string>('')

  useEffect(() => {
    let stream: MediaStream | null = null
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 }, ...(device ? { deviceId: { exact: device } } : {}) } })
        if (video.current) video.current.srcObject = stream
        const all = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput')
        setDevices(all)
      } catch (e) {
        setError((e as Error).name === 'NotAllowedError' ? 'Notes isn’t allowed to use the camera. Allow it in your system’s privacy settings, then try again.' : `Couldn’t open the camera: ${(e as Error).message}`)
      }
    })()
    return () => stream?.getTracks().forEach((t) => t.stop())
  }, [device])

  const capture = async () => {
    const v = video.current
    if (!v?.videoWidth) return
    const c = document.createElement('canvas')
    c.width = v.videoWidth
    c.height = v.videoHeight
    c.getContext('2d')!.drawImage(v, 0, 0)
    if (filter) enhance(c)
    const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.9))
    setShots((s) => [...s, { blob, url: URL.createObjectURL(blob) }])
  }

  return (
    <div className="capture is-camera">
      <div className="capture-title">{mode === 'scan' ? 'Scan Documents' : 'Take Photo'}</div>
      {error ? (
        <div className="alert-message">{error}</div>
      ) : (
        <div className={`camera${filter ? ' is-scan' : ''}`}>
          <video ref={video} autoPlay playsInline muted />
        </div>
      )}
      {!!shots.length && (
        <div className="camera-shots">
          {shots.map((s, i) => (
            <img key={i} src={s.url} alt={`Page ${i + 1}`} onClick={() => setShots(shots.filter((_, j) => j !== i))} title="Remove" />
          ))}
        </div>
      )}
      <div className="camera-bar">
        <label className="check">
          <input type="checkbox" checked={filter} onChange={(e) => setFilter(e.target.checked)} /> Document filter
        </label>
        {devices.length > 1 && (
          <button className="icon-btn" title="Switch camera" onClick={() => setDevice(devices[(devices.findIndex((d) => d.deviceId === device) + 1) % devices.length].deviceId)}>
            <RotateCcw size={16} />
          </button>
        )}
        <button className="shutter" title="Capture" disabled={Boolean(error)} onClick={() => void capture()}>
          <Camera size={20} />
        </button>
      </div>
      <div className="alert-buttons">
        <button className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn btn-primary" disabled={!shots.length} onClick={() => onDone(shots.map((s) => s.blob))}>
          {mode === 'scan' ? `Save${shots.length > 1 ? ` (${shots.length})` : ''}` : 'Use Photo'}
        </button>
      </div>
    </div>
  )
}

export function captureCamera(mode: 'scan' | 'photo'): Promise<Array<Partial<AttachmentAttrs>> | null> {
  return new Promise((resolve) => {
    openDialog(
      (close) => (
        <Scanner
          mode={mode}
          onCancel={() => (close(), resolve(null))}
          onDone={async (blobs) => {
            close()
            const out: Array<Partial<AttachmentAttrs>> = []
            for (const [i, blob] of blobs.entries()) out.push({ att: await putBlob(blob), kind: mode === 'scan' ? 'scan' : 'image', mime: 'image/jpeg', size: blob.size, name: mode === 'scan' ? `Scanned page ${i + 1}` : 'Photo' })
            resolve(out)
          }}
        />
      ),
      { dismissable: false, wide: true }
    )
  })
}
