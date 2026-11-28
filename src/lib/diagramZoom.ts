/** How far a diagram's full-size view zooms out and in, and the most a small diagram is blown up to fill the window. */
export const MIN_SCALE = 0.1
export const MAX_SCALE = 8
export const FIT_MAX = 3

const STOPS = [0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8]

export interface Size {
  width: number
  height: number
}

export const clampScale = (scale: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, Number.isFinite(scale) ? scale : 1))

/** The scale at which the whole diagram shows in the space there is. */
export function fitScale(natural: Size, viewport: Size) {
  if (!(natural.width > 0 && natural.height > 0 && viewport.width > 0 && viewport.height > 0)) return 1
  return Math.min(FIT_MAX, clampScale(Math.min(viewport.width / natural.width, viewport.height / natural.height)))
}

/** The next round zoom level up or down from wherever the scale is, which after a fit or a pinch is anywhere. */
export function stepScale(scale: number, direction: 1 | -1) {
  const near = 0.001
  if (direction > 0) return STOPS.find((s) => s > scale + near) ?? MAX_SCALE
  return [...STOPS].reverse().find((s) => s < scale - near) ?? MIN_SCALE
}
