// One repository, wherever it lives: a folder on this computer, a repository on GitHub, or both, linked by the folder's
// origin remote. The workspace's tabs and repository list work from these and don't care which kind they have.

import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useGitHub } from './github'
import { isGitHubRemote, parseRemote, remoteProvider } from './links'
import { dateTime, localGit, primaryRemote, type BranchState } from './git'
import { native, type LocalRepo } from './platform'
import { useSharedPref } from './storage'

export interface GitHubRepoRef {
  host: string
  owner: string
  repo: string
}

export type RepoLocation = 'both' | 'local' | 'github'

/** The remote a folder syncs with, and what to call the place it lives. */
export interface RepoRemote {
  name: string
  url: string
  provider: string
}

export interface WorkspaceRepo {
  /** Stable across restarts, for tabs and preferences. */
  key: string
  name: string
  location: RepoLocation
  local: LocalRepo | null
  /** Only for a repository that is on GitHub; a folder cloned from GitLab or anywhere else has none. */
  github: GitHubRepoRef | null
  /** A folder's remote. Any remote at all means the folder already has a home, so it's never offered Publish. */
  remote: RepoRemote | null
  /** The list of folders hasn't loaded, so this may turn out to have one. */
  pending?: boolean
}

/** GitHub ignores case in names, so two spellings of one repository share a key. */
export const githubKey = (ref: GitHubRepoRef) => `${ref.host}/${ref.owner}/${ref.repo}`.toLowerCase()

const sameHost = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/**
 * Folders first, oldest first, then the GitHub repositories without a folder here. A second clone of one repository is
 * its own entry, since it has its own branch and changes; the first clone is the one the GitHub repository links to.
 */
export function buildWorkspaceRepos(folders: Array<{ repo: LocalRepo; remoteUrl: string; remoteName?: string }>, githubOnly: GitHubRepoRef[], accountHost = 'github.com'): WorkspaceRepo[] {
  const taken = new Set<string>()
  const result: WorkspaceRepo[] = []
  for (const { repo, remoteUrl, remoteName = 'origin' } of [...folders].sort((a, b) => a.repo.addedAt - b.repo.addedAt)) {
    const github = remoteUrl && isGitHubRemote(remoteUrl, accountHost) ? parseRemote(remoteUrl) : null
    const remote = remoteUrl ? { name: remoteName, url: remoteUrl, provider: remoteProvider(remoteUrl, accountHost) } : null
    const key = github ? githubKey(github) : null
    if (key && !taken.has(key)) {
      taken.add(key)
      result.push({ key, name: github!.repo, location: 'both', local: repo, github, remote })
    } else {
      result.push({ key: `local/${repo.id}`, name: repo.name, location: remote ? 'both' : 'local', local: repo, github, remote })
    }
  }
  for (const github of githubOnly) {
    const key = githubKey(github)
    if (taken.has(key)) continue
    taken.add(key)
    result.push({ key, name: github.repo, location: 'github', local: null, github, remote: null })
  }
  return result
}

/**
 * The repository's in-app path. Pages under /:owner/:repo always read the signed-in account's host, so a repository on
 * another host can only open as its folder; null means this account can't open it at all.
 */
export function workspacePath(repo: WorkspaceRepo, accountHost: string): string | null {
  const isExtraClone = repo.key.startsWith('local/')
  if (repo.github && sameHost(repo.github.host, accountHost) && !isExtraClone) return `/${repo.github.owner}/${repo.github.repo}`
  return repo.local ? `/local/${repo.local.id}` : null
}

/** Where a repository's other copy lives, for labels. */
export const hostName = (repo: WorkspaceRepo) => repo.remote?.provider ?? 'GitHub'

/** Where a repository lives, in words. */
export function repoWhere(repo: WorkspaceRepo): string {
  if (repo.location === 'github') return 'On GitHub'
  return repo.remote ? `On this Mac and ${repo.remote.provider}` : 'Only on this Mac'
}

export type SyncKind = 'clone' | 'publish-repo' | 'publish-branch' | 'pull' | 'push' | 'fetch'

/** The one network action the toolbar offers, the way GitHub Desktop picks it. */
export function syncAction(location: RepoLocation, status: { branch?: string | null; upstream: string | null; ahead: number; behind: number } | undefined): { kind: SyncKind; count: number } | null {
  if (location === 'github') return { kind: 'clone', count: 0 }
  if (location === 'local') return { kind: 'publish-repo', count: 0 }
  if (!status) return null
  // A checked-out commit isn't a branch, so there's nothing to publish.
  if (status.branch === 'HEAD') return { kind: 'fetch', count: 0 }
  if (!status.upstream) return { kind: 'publish-branch', count: 0 }
  if (status.behind > 0) return { kind: 'pull', count: status.behind }
  if (status.ahead > 0) return { kind: 'push', count: status.ahead }
  return { kind: 'fetch', count: 0 }
}

/** Which way the sync button's arrows point: up to push, down to pull, both when there's something to push and to pull. */
export function syncDirection(kind: SyncKind, status: { ahead: number; behind: number } | undefined): 'up' | 'down' | 'both' | null {
  if (kind === 'push') return 'up'
  if (kind === 'pull') return status?.ahead ? 'both' : 'down'
  return null
}

export function addGitHubRepo(list: GitHubRepoRef[], ref: GitHubRepoRef): GitHubRepoRef[] {
  return list.some((r) => githubKey(r) === githubKey(ref)) ? list : [...list, ref]
}

export function removeGitHubRepo(list: GitHubRepoRef[], key: string): GitHubRepoRef[] {
  return list.filter((r) => githubKey(r) !== key)
}

/** Every repository the workspace knows about, plus the GitHub-only list to change. */
export function useWorkspaceRepos() {
  const [githubOnly, setGitHubOnly] = useSharedPref<GitHubRepoRef[]>('workspaceGitHubRepos', [])
  const { account } = useGitHub()
  const folders = useQuery({
    queryKey: ['workspace-folders'],
    enabled: !!native,
    queryFn: async () => {
      const repos = await native!.repos.list()
      return Promise.all(
        repos.map(async (repo) => {
          const remote = primaryRemote(await localGit(repo.id).remotes().catch(() => []))
          return { repo, remoteUrl: remote?.url ?? '', remoteName: remote?.name }
        }),
      )
    },
  })
  const repos = useMemo(() => buildWorkspaceRepos(folders.data ?? [], githubOnly, account.host), [folders.data, githubOnly, account.host])
  return {
    repos,
    isLoading: folders.isLoading,
    addGitHubRepo: (ref: GitHubRepoRef) => setGitHubOnly((list) => addGitHubRepo(list, ref)),
    removeGitHubRepo: (key: string) => setGitHubOnly((list) => removeGitHubRepo(list, key)),
  }
}

/** The default branch, then the rest by their latest commit, newest first. A branch with no date known goes last. */
export function byNewestAfterDefault<T extends { name: string; date: string }>(branches: T[], defaultBranch: string): T[] {
  return [...branches].sort((a, b) => Number(b.name === defaultBranch) - Number(a.name === defaultBranch) || dateTime(b.date) - dateTime(a.date) || a.name.localeCompare(b.name))
}

/** The most branches the menu asks GitHub for. */
const MAX_REMOTE_BRANCHES = 5000

/** Branches of a repository that has no folder here: the default branch, then the most recently committed to. */
export function useRemoteBranches(repo: WorkspaceRepo) {
  const { octokit, key, account } = useGitHub()
  const github = repo.github && repo.github.host.toLowerCase() === account.host.toLowerCase() ? repo.github : null
  return useQuery({
    queryKey: [key, 'workspace-branches', github?.owner, github?.repo],
    enabled: !repo.local && !repo.pending && !!github,
    queryFn: async () => {
      const remote = (name: string, sha: string, date: string): BranchState => ({ name, current: false, location: 'remote', upstream: null, ahead: 0, behind: 0, gone: false, sha, date, worktree: null })
      // Every page, not just the first 100: a repository with many branches would otherwise hide most of them from the menu's filter.
      // GitHub lists branches by name whatever order it's asked for, and only this query says when each was last committed to.
      const listDated = async () => {
        const out: BranchState[] = []
        let after: string | null = null
        do {
          const res: { repository: { refs: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: Array<{ name: string; target: { oid: string; committedDate?: string } | null }> } } } = await octokit.graphql(
            `query($owner:String!,$repo:String!,$after:String){ repository(owner:$owner,name:$repo){ refs(refPrefix:"refs/heads/", first:100, after:$after){ pageInfo{ hasNextPage endCursor } nodes{ name target{ oid ... on Commit { committedDate } } } } } }`,
            { owner: github!.owner, repo: github!.repo, after },
          )
          const refs = res.repository.refs
          for (const b of refs.nodes) out.push(remote(b.name, b.target?.oid ?? '', b.target?.committedDate ?? ''))
          after = refs.pageInfo.hasNextPage ? refs.pageInfo.endCursor : null
        } while (after && out.length < MAX_REMOTE_BRANCHES)
        return out
      }
      // The plain list has no dates, so its branches stay in GitHub's order, by name. It's what a sign-in that can't use that query gets.
      const listAll = async () => {
        const out: BranchState[] = []
        for await (const page of octokit.paginate.iterator(octokit.rest.repos.listBranches, { owner: github!.owner, repo: github!.repo, per_page: 100 })) {
          for (const b of page.data) out.push(remote(b.name, b.commit.sha, ''))
          if (out.length >= MAX_REMOTE_BRANCHES) break
        }
        return out
      }
      const [info, list] = await Promise.all([octokit.rest.repos.get({ owner: github!.owner, repo: github!.repo }), listDated().catch(listAll)])
      return byNewestAfterDefault(list, info.data.default_branch)
    },
  })
}
