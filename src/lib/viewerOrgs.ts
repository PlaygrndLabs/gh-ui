import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useGitHub } from './github'
import { useWorkspaceRepos, type GitHubRepoRef } from './workspace'

export interface ViewerOrg {
  login: string
  avatarUrl: string
}

/** One list from several, first mention first. GitHub ignores case in names. */
export function mergeOrgs(...lists: ViewerOrg[][]): ViewerOrg[] {
  const seen = new Set<string>()
  return lists.flat().filter((o) => {
    const k = o.login.toLowerCase()
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

/** The organizations that own any of these repositories. */
export function orgOwners(repos: Array<{ owner: { login: string; avatar_url: string; type?: string } }>): ViewerOrg[] {
  return mergeOrgs(repos.filter((r) => r.owner.type === 'Organization').map((r) => ({ login: r.owner.login, avatarUrl: r.owner.avatar_url })))
}

/** Who owns the repositories open in the app on this account's host, other than the account itself. Whether each is an organization isn't known yet. */
export function openedOwners(repos: Array<{ github: GitHubRepoRef | null }>, account: { host: string; login: string }): string[] {
  const seen = new Set([account.login.toLowerCase()])
  const out: string[] = []
  for (const { github } of repos) {
    if (!github || github.host.toLowerCase() !== account.host.toLowerCase()) continue
    const k = github.owner.toLowerCase()
    if (seen.has(k)) continue
    seen.add(k)
    out.push(github.owner)
  }
  return out
}

/** Owners looked up one by one, so only the first few. */
const OPENED_LIMIT = 10

/**
 * The account's organizations. GitHub's own list leaves out any it may not tell this sign-in about
 * (no read:org scope, an organization that hasn't approved the app, an outside collaborator), so the
 * organizations that own a repository the account can reach, or one open in the app, are added to it.
 */
export function useViewerOrgs() {
  const { octokit, key, account } = useGitHub()
  const { repos } = useWorkspaceRepos()
  const opened = useMemo(() => openedOwners(repos, account), [repos, account])
  return useQuery({
    queryKey: [key, 'viewer-orgs', opened.join(',').toLowerCase()],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      // Each source may be refused on its own; whatever answers is listed.
      const [memberships, owners] = await Promise.all([
        octokit.rest.orgs
          .listForAuthenticatedUser({ per_page: 100 })
          .then((r) => r.data.map((o): ViewerOrg => ({ login: o.login, avatarUrl: o.avatar_url })))
          .catch(() => []),
        octokit.rest.repos
          .listForAuthenticatedUser({ per_page: 100, sort: 'pushed', affiliation: 'organization_member,collaborator' })
          .then((r) => orgOwners(r.data))
          .catch(() => []),
      ])
      const known = new Set(mergeOrgs(memberships, owners).map((o) => o.login.toLowerCase()))
      const unknown = opened.filter((o) => !known.has(o.toLowerCase())).slice(0, OPENED_LIMIT)
      const looked = await Promise.all(
        unknown.map((username) =>
          octokit.rest.users
            .getByUsername({ username })
            .then((r): ViewerOrg | null => (r.data.type === 'Organization' ? { login: r.data.login, avatarUrl: r.data.avatar_url } : null))
            .catch(() => null),
        ),
      )
      return mergeOrgs(
        memberships,
        owners,
        looked.filter((o): o is ViewerOrg => !!o),
      )
    },
  })
}
