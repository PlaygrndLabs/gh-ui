import { describe, expect, it } from 'vitest'
import { clampScale, fitScale, FIT_MAX, MAX_SCALE, MIN_SCALE, stepScale } from './diagramZoom'

describe('fitScale', () => {
  it('shrinks a diagram wider or taller than the window until all of it shows', () => {
    expect(fitScale({ width: 2000, height: 400 }, { width: 1000, height: 800 })).toBe(0.5)
    expect(fitScale({ width: 400, height: 2000 }, { width: 1000, height: 500 })).toBe(0.25)
  })

  it('enlarges a small diagram, but only so far', () => {
    expect(fitScale({ width: 500, height: 100 }, { width: 1000, height: 800 })).toBe(2)
    expect(fitScale({ width: 50, height: 20 }, { width: 1000, height: 800 })).toBe(FIT_MAX)
  })

  it('falls back to actual size when either size is unknown', () => {
    expect(fitScale({ width: 0, height: 0 }, { width: 1000, height: 800 })).toBe(1)
    expect(fitScale({ width: 500, height: 100 }, { width: 0, height: 0 })).toBe(1)
  })
})

describe('stepScale', () => {
  it('moves to the next round level from a level', () => {
    expect(stepScale(1, 1)).toBe(1.25)
    expect(stepScale(1, -1)).toBe(0.75)
  })

  it('moves to the nearest round level from in between', () => {
    expect(stepScale(0.62, 1)).toBe(0.75)
    expect(stepScale(0.62, -1)).toBe(0.5)
  })

  it('stops at the ends', () => {
    expect(stepScale(MAX_SCALE, 1)).toBe(MAX_SCALE)
    expect(stepScale(MIN_SCALE, -1)).toBe(MIN_SCALE)
  })
})

describe('clampScale', () => {
  it('keeps a scale within the ends and survives a number that is not one', () => {
    expect(clampScale(100)).toBe(MAX_SCALE)
    expect(clampScale(0)).toBe(MIN_SCALE)
    expect(clampScale(NaN)).toBe(1)
  })
})
