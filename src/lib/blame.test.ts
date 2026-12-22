import { execFile } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ageLabel, blameLookup, blameMarks, mergeRanges, parsePorcelainBlame, UNCOMMITTED, type BlameRange } from './blame'

const exec = promisify(execFile)
const require = createRequire(import.meta.url)
const { validateGitArgs, gitCommandEnv } = require('../../electron/git-policy.cjs') as { validateGitArgs(args: string[]): void; gitCommandEnv(sub: string): Record<string, string> }

const commit = (sha: string) => ({ sha, summary: `commit ${sha}`, date: '2026-01-01T00:00:00.000Z', name: 'Ada', email: 'ada@example.com', login: null, avatarUrl: null })
const range = (start: number, end: number, sha: string): BlameRange => ({ start, end, commit: commit(sha) })

describe('mergeRanges', () => {
  it('joins neighbouring ranges of one commit and keeps the others apart', () => {
    const merged = mergeRanges([range(4, 6, 'b'), range(1, 2, 'a'), range(3, 3, 'a'), range(7, 7, 'a')])
    expect(merged.map((r) => [r.start, r.end, r.commit.sha])).toEqual([
      [1, 3, 'a'],
      [4, 6, 'b'],
      [7, 7, 'a'],
    ])
  })
})

describe('blameLookup', () => {
  const at = blameLookup([range(1, 3, 'a'), range(4, 6, 'b'), range(9, 9, 'c')])
  it.each([
    [1, 'a'],
    [3, 'a'],
    [4, 'b'],
    [9, 'c'],
  ])('line %i is from %s', (line, sha) => expect(at(line)?.commit.sha).toBe(sha))
  it.each([0, 7, 8, 10])('line %i is from nobody', (line) => expect(at(line)).toBeUndefined())
})

describe('blameMarks', () => {
  const at = blameLookup([range(1, 2, 'a'), range(3, 4, 'b')])
  it('names a commit on the first row of its run, and again after a removed line or a hunk header', () => {
    const marks = blameMarks([null, 1, 2, 3, null, 4, null, 9], at)
    expect(marks.map((m) => (m ? `${m.range.commit.sha}${m.first ? '!' : ''}` : null))).toEqual([null, 'a!', 'a', 'b!', null, 'b!', null, null])
  })
})

describe('ageLabel', () => {
  const now = Date.parse('2026-06-01T12:00:00Z')
  it.each([
    ['2026-06-01T11:59:40Z', 'now'],
    ['2026-06-01T11:55:00Z', '5m'],
    ['2026-06-01T09:00:00Z', '3h'],
    ['2026-05-30T12:00:00Z', '2d'],
    ['2026-05-11T12:00:00Z', '3w'],
    ['2026-02-01T12:00:00Z', '4mo'],
    ['2024-05-01T12:00:00Z', '2y'],
    ['2026-06-02T12:00:00Z', 'now'],
    ['not a date', ''],
  ])('%s → %s', (iso, label) => expect(ageLabel(iso, now)).toBe(label))
})

describe('parsePorcelainBlame', () => {
  let dir = ''
  const git = async (args: string[], env: Record<string, string> = {}) => (await exec('git', args, { cwd: dir, env: { ...process.env, ...env } })).stdout
  /** As the app runs it: through the allow-list, with the environment the desktop app gives the command. */
  const blame = async (args: string[]) => {
    const full = ['blame', '--porcelain', ...args]
    validateGitArgs(full)
    return parsePorcelainBlame(await git(full, gitCommandEnv('blame')))
  }
  const as = (name: string, date: string) => ({ GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: `${name.toLowerCase()}@example.com`, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: `${name.toLowerCase()}@example.com`, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date })

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'gh-ui-blame-'))
    await git(['init', '-q', '-b', 'main'])
    await writeFile(join(dir, 'a.txt'), 'one\ntwo\n\tauthor Mallory\nfour\n')
    await git(['add', 'a.txt'])
    await git(['commit', '-q', '-m', 'Add the file'], as('Ada', '2026-01-02T03:04:05Z'))
    await writeFile(join(dir, 'a.txt'), 'one\nTWO\n\tauthor Mallory\nfour\nfive\n')
    await git(['commit', '-q', '-am', 'Shout the second line\n\nAnd add a fifth.'], as('Grace', '2026-02-03T04:05:06Z'))
  })
  afterAll(() => rm(dir, { recursive: true, force: true }))

  it('names the commit and author of each run of lines', async () => {
    const ranges = await blame(['HEAD', '--', 'a.txt'])
    expect(ranges.map((r) => [r.start, r.end, r.commit.name, r.commit.email, r.commit.summary, r.commit.date])).toEqual([
      [1, 1, 'Ada', 'ada@example.com', 'Add the file', '2026-01-02T03:04:05.000Z'],
      [2, 2, 'Grace', 'grace@example.com', 'Shout the second line', '2026-02-03T04:05:06.000Z'],
      // A line of the file that looks like one of git's own headers is still just a line.
      [3, 4, 'Ada', 'ada@example.com', 'Add the file', '2026-01-02T03:04:05.000Z'],
      [5, 5, 'Grace', 'grace@example.com', 'Shout the second line', '2026-02-03T04:05:06.000Z'],
    ])
    expect(ranges[0].commit.sha).toMatch(/^[0-9a-f]{40}$/)
    expect(ranges[0].commit).toBe(ranges[2].commit)
  })

  it('reads the file as it was at an older commit', async () => {
    const ranges = await blame(['HEAD~1', '--', 'a.txt'])
    expect(ranges.map((r) => [r.start, r.end, r.commit.name])).toEqual([[1, 4, 'Ada']])
  })

  it('marks lines changed in the folder as not committed', async () => {
    await writeFile(join(dir, 'a.txt'), 'one\nTWO\n\tauthor Mallory\nfour\nfive\nsix\n')
    const ranges = await blame(['--', 'a.txt'])
    const last = ranges[ranges.length - 1]
    expect([last.start, last.end, last.commit.sha]).toEqual([6, 6, UNCOMMITTED])
    expect(last.commit).toMatchObject({ name: null, email: null, summary: 'Not committed yet', date: '' })
  })
})
