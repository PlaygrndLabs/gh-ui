// Checking out a pull request in a local clone, as allow-listed git commands (electron/git-policy.cjs).

export interface CheckoutTarget {
  number: number
  /** The head branch, in the pull request's own repository. */
  headRef: string
  fromFork: boolean
}

/**
 * The branch to end up on, and the git commands to get there. A branch in this repository is used as is, tracking the
 * remote; a fork's has no remote here, so it comes down as pr-<number> from the ref GitHub keeps for every pull request.
 * Nothing here can overwrite work: updates only fast-forward, and git refuses a switch that would lose changes.
 */
export function checkoutPlan({ number, headRef, fromFork }: CheckoutTarget, currentBranch: string | null) {
  if (fromFork) {
    const branch = `pr-${number}`
    const ref = `pull/${number}/head`
    // git won't fetch into the branch that's checked out.
    if (currentBranch === branch) return { branch, steps: [['pull', '--ff-only', 'origin', ref]] }
    return { branch, steps: [['fetch', 'origin', `${ref}:${branch}`], ['switch', branch]] }
  }
  return { branch: headRef, steps: [['fetch', 'origin', headRef], ['switch', headRef], ['pull', '--ff-only', 'origin', headRef]] }
}

/** What one click on Check out does in the folder the tab is on. */
export type QuickCheckout =
  | { kind: 'on'; branch: string }
  /** Checked out in another worktree, which stops it being checked out here: that worktree is opened instead. */
  | { kind: 'worktree'; branch: string; path: string }
  /** `unfetched`: only the remote has it so far. `update`: it's here already, so it's brought up to its remote after the switch. */
  | { kind: 'switch'; branch: string; unfetched: boolean; update: boolean }
  /** A fork's branch has no remote here; it comes down by the steps of checkoutPlan. */
  | { kind: 'fork'; branch: string }

export function quickCheckout(
  { number, headRef, fromFork }: CheckoutTarget,
  currentBranch: string | null | undefined,
  branches: Array<{ name: string; location: 'both' | 'local' | 'remote'; upstream: string | null; worktree: string | null }> | undefined,
): QuickCheckout {
  const branch = fromFork ? `pr-${number}` : headRef
  if (currentBranch === branch) return { kind: 'on', branch }
  const known = branches?.find((b) => b.name === branch)
  if (known?.worktree) return { kind: 'worktree', branch, path: known.worktree }
  if (fromFork) return { kind: 'fork', branch }
  const unfetched = !known || known.location === 'remote'
  return { kind: 'switch', branch, unfetched, update: !unfetched && !!known.upstream }
}
