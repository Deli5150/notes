import type { exportToBlob as ExportToBlob } from '@excalidraw/excalidraw'
import { useStore } from '../lib/store'
import type { CanvasBackground } from '../lib/types'

// The picture of a canvas that the note shows (issue #6). A canvas left on its plain white
// background is saved see-through, so only the drawing shows on the note; by default with a white
// outline around what's drawn, so a black drawing still reads on a dark theme. Settings → Canvas
// background can keep the white background instead. A background colour chosen in the canvas is
// always kept.

type Export = typeof ExportToBlob
type Args = Parameters<Export>[0]

/** Outline width in the picture's pixels (it's exported at 2×, so 2.5 points on screen). */
const OUTLINE = 5

const PLAIN = new Set(['#ffffff', '#fff', 'white', 'transparent', '#ffffff00'])

/** Whether a canvas with this background colour is saved see-through under `mode`. */
export const seeThrough = (mode: CanvasBackground, viewBackgroundColor: unknown): boolean =>
  mode !== 'white' && PLAIN.has(String(viewBackgroundColor ?? '#ffffff').trim().toLowerCase())

export async function canvasPicture(exportToBlob: Export, elements: Args['elements'], appState: Args['appState'], files: Args['files']): Promise<Uint8Array> {
  const mode = useStore.getState().settings.canvasBackground ?? 'outline'
  const clear = seeThrough(mode, appState?.viewBackgroundColor)
  const blob = await exportToBlob({ elements, appState: { ...appState, exportBackground: !clear, exportWithDarkMode: false, exportScale: 2 }, files, mimeType: 'image/png', exportPadding: 24 })
  const out = clear && mode === 'outline' ? await outlined(blob).catch(() => blob) : blob
  return new Uint8Array(await out.arrayBuffer())
}

/** The picture with a white outline around everything that isn't see-through. */
async function outlined(blob: Blob): Promise<Blob> {
  const img = await createImageBitmap(blob)
  const { width, height } = img
  // What's drawn, in white.
  const shape = document.createElement('canvas')
  shape.width = width
  shape.height = height
  const s = shape.getContext('2d')!
  s.drawImage(img, 0, 0)
  s.globalCompositeOperation = 'source-in'
  s.fillStyle = '#ffffff'
  s.fillRect(0, 0, width, height)
  // That shape spread out by OUTLINE in every direction, with the drawing on top.
  const out = document.createElement('canvas')
  out.width = width
  out.height = height
  const o = out.getContext('2d')!
  for (const r of [OUTLINE / 2, OUTLINE]) {
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2
      o.drawImage(shape, Math.cos(a) * r, Math.sin(a) * r)
    }
  }
  o.drawImage(img, 0, 0)
  img.close()
  return new Promise((resolve, reject) => out.toBlob((b) => (b ? resolve(b) : reject(new Error('no picture'))), 'image/png'))
}
