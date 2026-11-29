import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { Button, IconButton } from '@primer/react'
import { XIcon, ZoomInIcon, ZoomOutIcon } from '@primer/octicons-react'
import { clampScale, fitScale, stepScale } from '../lib/diagramZoom'

/** Room kept around a fitted diagram. Matches the canvas padding in markdown.css. */
const PAD = 24
/** The smallest the diagram's area gets, so the bar above it keeps its buttons. */
const MIN_STAGE = { width: 520, height: 240 }

/**
 * A diagram in a dialog over the page: it opens with all of it in view, the dialog no bigger than the
 * diagram needs, and zooms and pans from there. `svg` is markup that has already been cleaned (see safeDiagramSvg).
 */
export function DiagramViewer({ svg, onClose }: { svg: string; onClose(): void }) {
  const root = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLDivElement>(null)
  const natural = useRef({ width: 1, height: 1 })
  const scaleNow = useRef(1)
  const [scale, setScale] = useState(1)

  const zoom = useCallback((next: number, at?: { x: number; y: number }) => {
    const frame = stage.current
    const node = canvas.current?.querySelector('svg')
    if (!frame || !node) return
    const to = clampScale(next)
    // The point under the pointer, or the middle of the view, stays where it is on screen.
    const view = frame.getBoundingClientRect()
    const x = view.left + (at?.x ?? frame.clientWidth / 2)
    const y = view.top + (at?.y ?? frame.clientHeight / 2)
    const before = node.getBoundingClientRect()
    const px = (x - before.left) / scaleNow.current
    const py = (y - before.top) / scaleNow.current
    node.style.width = `${natural.current.width * to}px`
    node.style.height = `${natural.current.height * to}px`
    scaleNow.current = to
    setScale(to)
    const after = node.getBoundingClientRect()
    frame.scrollLeft += after.left + px * to - x
    frame.scrollTop += after.top + py * to - y
  }, [])

  const fit = useCallback(() => {
    const frame = stage.current
    if (frame) zoom(fitScale(natural.current, { width: frame.clientWidth - PAD * 2, height: frame.clientHeight - PAD * 2 }))
  }, [zoom])

  useLayoutEffect(() => {
    const el = canvas.current
    if (!el) return
    el.innerHTML = svg
    const node = el.querySelector('svg')
    if (!node) return
    // Mermaid sizes its output to the column it was drawn for; here the size is set outright.
    const box = node.viewBox?.baseVal
    const drawn = node.getBoundingClientRect()
    natural.current = { width: box?.width || drawn.width || 1, height: box?.height || drawn.height || 1 }
    node.removeAttribute('width')
    node.removeAttribute('height')
    node.style.maxWidth = 'none'
    node.style.display = 'block'
    scaleNow.current = 1
    // The dialog starts as big as the window allows, to learn how far the diagram can grow, then closes in around it.
    const dialog = panel.current
    const frame = stage.current
    if (dialog && frame) {
      dialog.style.width = ''
      dialog.style.height = ''
      const to = fitScale(natural.current, { width: frame.clientWidth - PAD * 2, height: frame.clientHeight - PAD * 2 })
      const chrome = { width: dialog.offsetWidth - frame.clientWidth, height: dialog.offsetHeight - frame.clientHeight }
      dialog.style.width = `${Math.max(MIN_STAGE.width, Math.ceil(natural.current.width * to) + PAD * 2) + chrome.width}px`
      dialog.style.height = `${Math.max(MIN_STAGE.height, Math.ceil(natural.current.height * to) + PAD * 2) + chrome.height}px`
    }
    fit()
  }, [svg, fit])

  // Focus comes in on open and goes back to where it was on close.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    root.current?.querySelector<HTMLElement>('[data-close]')?.focus()
    return () => before?.focus?.()
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      } else if (e.key === 'Tab') {
        // The page behind is out of reach while this is open.
        const stops = [...(root.current?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? [])]
        if (!stops.length) return
        const at = stops.indexOf(document.activeElement as HTMLElement)
        e.preventDefault()
        stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length].focus()
      } else if (e.metaKey || e.ctrlKey || e.altKey) {
        return
      } else if (e.key === '+' || e.key === '=') zoom(stepScale(scaleNow.current, 1))
      else if (e.key === '-') zoom(stepScale(scaleNow.current, -1))
      else if (e.key === '0') zoom(1)
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onClose, zoom])

  // A pinch arrives as a wheel event with Ctrl held. It has to be cancelled, which React's own listener can't do.
  useEffect(() => {
    const frame = stage.current
    if (!frame) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const view = frame.getBoundingClientRect()
      zoom(scaleNow.current * Math.exp(-e.deltaY * 0.01), { x: e.clientX - view.left, y: e.clientY - view.top })
    }
    frame.addEventListener('wheel', onWheel, { passive: false })
    return () => frame.removeEventListener('wheel', onWheel)
  }, [zoom])

  const drag = useRef<{ x: number; y: number } | null>(null)
  const startDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    drag.current = { x: e.clientX, y: e.clientY }
    e.currentTarget.setPointerCapture(e.pointerId)
    e.currentTarget.classList.add('is-dragging')
  }
  const moveDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return
    e.currentTarget.scrollLeft -= e.clientX - drag.current.x
    e.currentTarget.scrollTop -= e.clientY - drag.current.y
    drag.current = { x: e.clientX, y: e.clientY }
  }
  const endDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    drag.current = null
    e.currentTarget.classList.remove('is-dragging')
  }

  const percent = Math.round(scale * 100)
  return createPortal(
    <div className="diagram-viewer" ref={root} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="diagram-viewer-panel" role="dialog" aria-modal="true" aria-label="Diagram" ref={panel}>
        <div className="diagram-viewer-bar">
          <span className="diagram-viewer-title">Diagram</span>
          <span className="diagram-viewer-hint">Drag to move. Pinch or Ctrl-scroll to zoom.</span>
          <IconButton size="small" icon={ZoomOutIcon} aria-label="Zoom out" onClick={() => zoom(stepScale(scaleNow.current, -1))} />
          <Button size="small" className="diagram-viewer-scale" aria-label={`Zoom ${percent}%. Show at actual size`} onClick={() => zoom(1)}>
            {percent}%
          </Button>
          <IconButton size="small" icon={ZoomInIcon} aria-label="Zoom in" onClick={() => zoom(stepScale(scaleNow.current, 1))} />
          <Button size="small" onClick={fit}>
            Fit
          </Button>
          <IconButton size="small" variant="invisible" icon={XIcon} aria-label="Close" data-close onClick={onClose} />
        </div>
        <div className="diagram-viewer-stage" ref={stage} onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}>
          <div className="diagram-viewer-canvas" ref={canvas} />
        </div>
      </div>
    </div>,
    document.body,
  )
}
