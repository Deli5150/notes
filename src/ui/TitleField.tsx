import { forwardRef, useImperativeHandle, useLayoutEffect, useRef } from 'react'

type Props = Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange' | 'rows'> & {
  value: string
  onChange: (value: string) => void
  /** Return (without ⌘/Ctrl) — a title is one line, so Return never adds a line break. */
  onEnter?: () => void
}

/** A task title that wraps and grows downwards as it's typed, so a long one stays readable
 *  (a plain <input> scrolled it sideways out of view, most of all on a phone). Still one line
 *  of text: Return runs onEnter and pasted line breaks become spaces. */
export const TitleField = forwardRef<HTMLTextAreaElement, Props>(function TitleField({ value, onChange, onEnter, onKeyDown, className, ...rest }, ref) {
  const el = useRef<HTMLTextAreaElement>(null)
  useImperativeHandle(ref, () => el.current!, [])

  const fit = () => {
    const t = el.current
    if (!t) return
    t.style.height = 'auto'
    t.style.height = `${t.scrollHeight}px`
  }
  useLayoutEffect(fit, [value])
  useLayoutEffect(() => {
    // Re-wrap when the width changes (rotating a phone, resizing the window or dialog).
    const t = el.current
    if (!t || typeof ResizeObserver === 'undefined') return
    let w = t.clientWidth
    const obs = new ResizeObserver(() => {
      if (t.clientWidth !== w) {
        w = t.clientWidth
        fit()
      }
    })
    obs.observe(t)
    return () => obs.disconnect()
  }, [])

  return (
    <textarea
      ref={el}
      rows={1}
      className={`title-field${className ? ` ${className}` : ''}`}
      value={value}
      onChange={(e) => {
        const type = (e.nativeEvent as InputEvent).inputType
        // Some Android keyboards send Return as text instead of a key press.
        if (type === 'insertLineBreak' || type === 'insertParagraph') return onEnter?.()
        onChange(e.target.value.replace(/\s*[\r\n]+\s*/g, ' '))
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
          e.preventDefault() // ⌘/Ctrl+Return is left to the form around it
          if (!e.metaKey && !e.ctrlKey) onEnter?.()
        }
        onKeyDown?.(e)
      }}
      {...rest}
    />
  )
})
