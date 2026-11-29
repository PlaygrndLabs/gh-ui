import { describe, expect, it } from 'vitest'
import { checkoutPlan, quickCheckout } from './checkout'
import { actionsQueue, type QueueRun } from './actionsQueue'

describe('checkoutPlan', () => {
  it('uses the branch itself for a pull request in this repository', () => {
    expect(checkoutPlan({ number: 7, headRef: 'fix/x', fromFork: false }, 'main')).toEqual({
      branch: 'fix/x',
      steps: [['fetch', 'origin', 'fix/x'], ['switch', 'fix/x'], ['pull', '--ff-only', 'origin', 'fix/x']],
    })
  })
  it('brings a fork down as pr-<number>', () => {
    expect(checkoutPlan({ number: 7, headRef: 'patch-1', fromFork: true }, 'main')).toEqual({
      branch: 'pr-7',
      steps: [['fetch', 'origin', 'pull/7/head:pr-7'], ['switch', 'pr-7']],
    })
  })
  it('only fast-forwards when that fork branch is already checked out', () => {
    expect(checkoutPlan({ number: 7, headRef: 'patch-1', fromFork: true }, 'pr-7').steps).toEqual([['pull', '--ff-only', 'origin', 'pull/7/head']])
  })
})

describe('actionsQueue', () => {
  const now = Date.parse('2026-11-03T12:00:00Z')
  const run = (id: number, status: string, conclusion: string | null, hoursAgo: number, workflow_id = 1, head_branch = 'main'): QueueRun => ({
    id, status, conclusion, workflow_id, head_branch, updated_at: new Date(now - hoursAgo * 3_600_000).toISOString(), repository: { full_name: 'a/b' },
  })
  it('shows running work first, then failures', () => {
    expect(actionsQueue([run(1, 'completed', 'failure', 1, 1), run(2, 'in_progress', null, 2, 2)], now).map((r) => r.id)).toEqual([2, 1])
  })
  it('drops a failure that a later run on that branch replaced', () => {
    expect(actionsQueue([run(1, 'completed', 'failure', 5), run(2, 'completed', 'success', 1)], now)).toEqual([])
    expect(actionsQueue([run(1, 'completed', 'failure', 5, 1, 'other'), run(2, 'completed', 'success', 1)], now).map((r) => r.id)).toEqual([1])
  })
  it('leaves out passing runs, cancelled runs and old failures', () => {
    expect(actionsQueue([run(1, 'completed', 'success', 1), run(2, 'completed', 'cancelled', 1, 2), run(3, 'completed', 'failure', 24 * 8, 3)], now)).toEqual([])
  })
})

describe('quickCheckout', () => {
  const pull = { number: 7, headRef: 'fix/x', fromFork: false }
  const branch = (name: string, over: Partial<{ location: 'both' | 'local' | 'remote'; upstream: string | null; worktree: string | null }> = {}) => ({ name, location: 'both' as const, upstream: `origin/${name}`, worktree: null, ...over })

  it('has nothing to do on the branch itself', () => {
    expect(quickCheckout(pull, 'fix/x', [branch('fix/x')])).toEqual({ kind: 'on', branch: 'fix/x' })
  })
  it('fetches a branch only the remote has', () => {
    expect(quickCheckout(pull, 'main', [branch('main')])).toEqual({ kind: 'switch', branch: 'fix/x', unfetched: true, update: false })
    expect(quickCheckout(pull, 'main', [branch('fix/x', { location: 'remote' })])).toMatchObject({ unfetched: true, update: false })
    expect(quickCheckout(pull, 'main', undefined)).toMatchObject({ kind: 'switch', unfetched: true })
  })
  it('switches to a branch that is here and brings it up to its remote', () => {
    expect(quickCheckout(pull, 'main', [branch('fix/x')])).toEqual({ kind: 'switch', branch: 'fix/x', unfetched: false, update: true })
    expect(quickCheckout(pull, 'main', [branch('fix/x', { location: 'local', upstream: null })])).toMatchObject({ unfetched: false, update: false })
  })
  it('opens the worktree that already has the branch', () => {
    expect(quickCheckout(pull, 'main', [branch('fix/x', { worktree: '/w/fix-x' })])).toEqual({ kind: 'worktree', branch: 'fix/x', path: '/w/fix-x' })
  })
  it('brings a fork down as pr-<number>', () => {
    const fork = { ...pull, fromFork: true }
    expect(quickCheckout(fork, 'main', [branch('fix/x')])).toEqual({ kind: 'fork', branch: 'pr-7' })
    expect(quickCheckout(fork, 'pr-7', [])).toEqual({ kind: 'on', branch: 'pr-7' })
  })
})
