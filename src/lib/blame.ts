// Who last changed each line of a file: GitHub's blame for a repository on GitHub, `git blame` for a local folder.
// The Blame view of a file reads it, and so does the authors column of a diff.

import type { Octokit } from '@octokit/rest'

export interface BlameCommit {
  sha: string
  /** The first line of the commit's message. */
  summary: string
  /** When it was committed (ISO), or '' when git didn't say. */
  date: string
  name: string | null
  email: string | null
  /** The author's GitHub login, when GitHub knows whose commit it is. */
  login: string | null
  avatarUrl: string | null
}

/** Lines start..end (1-based, inclusive) of a file, all last changed by one commit. */
export interface BlameRange {
  start: number
  end: number
  commit: BlameCommit
}

/** The commit `git blame` names for lines that are changed in the folder and not committed yet. */
export const UNCOMMITTED = '0'.repeat(40)

/** Joins ranges that follow one another and come from the same commit, so each run of lines is named once. */
export function mergeRanges(ranges: BlameRange[]): BlameRange[] {
  const out: BlameRange[] = []
  for (const r of [...ranges].sort((a, b) => a.start - b.start)) {
    const last = out[out.length - 1]
    if (last && last.commit.sha === r.commit.sha && r.start <= last.end + 1) last.end = Math.max(last.end, r.end)
    else out.push({ ...r })
  }
  return out
}

/** The range each line belongs to. Ranges must not overlap; `mergeRanges` and both readers below give them sorted. */
export function blameLookup(ranges: BlameRange[]): (line: number) => BlameRange | undefined {
  return (line) => {
    let lo = 0
    let hi = ranges.length - 1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      const r = ranges[mid]
      if (line < r.start) hi = mid - 1
      else if (line > r.end) lo = mid + 1
      else return r
    }
    return undefined
  }
}

export interface BlameMark {
  range: BlameRange
  /** The commit differs from the row above: its author is named here. */
  first: boolean
}

/**
 * For each row of a diff, given the line of the new file it shows (null for a removed line or a hunk header), the
 * range to name beside it. `first` marks the rows where the commit differs from the row above: the name is drawn there.
 */
export function blameMarks(rowLines: (number | null)[], at: (line: number) => BlameRange | undefined): (BlameMark | null)[] {
  let above: string | null = null
  return rowLines.map((n) => {
    const range = n === null ? undefined : at(n)
    if (!range) {
      above = null
      return null
    }
    const first = range.commit.sha !== above
    above = range.commit.sha
    return { range, first }
  })
}

const AGES: [number, string][] = [
  [365 * 86400, 'y'],
  [30 * 86400, 'mo'],
  [7 * 86400, 'w'],
  [86400, 'd'],
  [3600, 'h'],
  [60, 'm'],
]

/** How long ago, short enough for a narrow column: 5m, 3h, 2d, 6w, 4mo, 2y. */
export function ageLabel(iso: string, now = Date.now()): string {
  const seconds = (now - Date.parse(iso)) / 1000
  if (!(seconds >= 60)) return Number.isNaN(seconds) ? '' : 'now'
  for (const [size, unit] of AGES) if (seconds >= size) return `${Math.floor(seconds / size)}${unit}`
  return 'now'
}

interface GraphBlameRange {
  startingLine: number
  endingLine: number
  commit: { oid: string; messageHeadline: string; committedDate: string; author: { name: string | null; email: string | null; avatarUrl: string | null; user: { login: string } | null } | null }
}

/** A file's blame at a branch, tag or commit, from GitHub's GraphQL `blame` field. Empty when the file isn't there. */
export async function githubBlame(octokit: Octokit, owner: string, repo: string, ref: string, path: string): Promise<BlameRange[]> {
  const fields = `blame(path:$path){ ranges{ startingLine endingLine commit{ oid messageHeadline committedDate author{ name email avatarUrl user{ login } } } } }`
  const res: { repository: { object: { blame?: { ranges: GraphBlameRange[] }; target?: { blame?: { ranges: GraphBlameRange[] } } } | null } } = await octokit.graphql(
    `query($owner:String!,$repo:String!,$expr:String!,$path:String!){ repository(owner:$owner,name:$repo){ object(expression:$expr){ ... on Commit { ${fields} } ... on Tag { target { ... on Commit { ${fields} } } } } } }`,
    { owner, repo, expr: ref, path },
  )
  const obj = res.repository.object
  const ranges = obj?.blame?.ranges ?? obj?.target?.blame?.ranges ?? []
  return mergeRanges(
    ranges.map((r) => ({
      start: r.startingLine,
      end: r.endingLine,
      commit: {
        sha: r.commit.oid,
        summary: r.commit.messageHeadline,
        date: r.commit.committedDate,
        name: r.commit.author?.name ?? null,
        email: r.commit.author?.email ?? null,
        login: r.commit.author?.user?.login ?? null,
        avatarUrl: r.commit.author?.avatarUrl ?? null,
      },
    })),
  )
}

const PORCELAIN_LINE = /^([0-9a-f]{40}) \d+ (\d+)(?: \d+)?$/

/** Reads `git blame --porcelain`: a header per line of the file, with the commit's details the first time it's named. */
export function parsePorcelainBlame(out: string): BlameRange[] {
  const commits = new Map<string, BlameCommit>()
  const ranges: BlameRange[] = []
  let current: BlameCommit | null = null
  for (const line of out.split('\n')) {
    // The line of the file itself, which can look like anything.
    if (line.startsWith('\t')) continue
    const head = PORCELAIN_LINE.exec(line)
    if (head) {
      const sha = head[1]
      const n = Number(head[2])
      current = commits.get(sha) ?? { sha, summary: '', date: '', name: null, email: null, login: null, avatarUrl: null }
      commits.set(sha, current)
      const last = ranges[ranges.length - 1]
      if (last && last.commit === current && last.end === n - 1) last.end = n
      else ranges.push({ start: n, end: n, commit: current })
      continue
    }
    if (!current) continue
    const space = line.indexOf(' ')
    const key = space === -1 ? line : line.slice(0, space)
    const value = space === -1 ? '' : line.slice(space + 1)
    if (key === 'author') current.name = value || null
    else if (key === 'author-mail') current.email = value.replace(/^<|>$/g, '') || null
    else if (key === 'committer-time' && Number(value)) current.date = new Date(Number(value) * 1000).toISOString()
    else if (key === 'summary') current.summary = value
  }
  for (const c of commits.values()) {
    if (c.sha !== UNCOMMITTED) continue
    // git calls these "Not Committed Yet" by "not.committed.yet": say it the app's way, and don't look up a picture for it.
    c.name = null
    c.email = null
    c.summary = 'Not committed yet'
    c.date = ''
  }
  return mergeRanges(ranges)
}
