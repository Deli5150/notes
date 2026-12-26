import { useSyncExternalStore } from 'react'
import { dropIfBlank } from './store'
import { useUi } from './ui'

// Phones (the Android app on a phone, or any narrow window): one screen at a time, the list (the
// sidebar) and then the open note full screen (ui.phoneNote). Tablets and desktops keep both.

const query = typeof matchMedia !== 'undefined' ? matchMedia('(max-width: 700px)') : null

export const isPhone = (): boolean => Boolean(query?.matches)

export const usePhone = (): boolean =>
  useSyncExternalStore(
    (cb) => {
      query?.addEventListener('change', cb)
      return () => query?.removeEventListener('change', cb)
    },
    isPhone,
    () => false
  )

/** From the note back to the list (an empty note doesn't stay). */
export function backToList(): void {
  const { noteId } = useUi.getState()
  useUi.setState({ phoneNote: false, findOpen: false })
  dropIfBlank(noteId)
}

/** How far in from each screen edge things must stay (Android: the bars, the camera hole and the
 *  rounded corners, from --safe-area-inset-*; 0 elsewhere). For menus and dropdowns placed by
 *  script, which CSS padding doesn't reach. */
export function safeArea(): { top: number; right: number; bottom: number; left: number } {
  const css = getComputedStyle(document.documentElement)
  const px = (side: string) => parseFloat(css.getPropertyValue(`--safe-area-inset-${side}`)) || 0
  return { top: px('top'), right: px('right'), bottom: px('bottom'), left: px('left') }
}
