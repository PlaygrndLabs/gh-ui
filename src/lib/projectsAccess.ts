import type { AuthMethod } from './auth'
import { webBaseFor, type TokenKind } from './hosts'
import { isScopeError } from './projects'

/** Why GitHub refused to show projects, when it is something you can put right yourself. */
export type ProjectsBlock = 'scope' | 'org-apps' | 'sso'

export function projectsBlock(err: unknown): ProjectsBlock | null {
  const e = err as { errors?: Array<{ message?: string }>; message?: string } | null
  const text = [String(e?.message ?? ''), ...(e?.errors ?? []).map((x) => String(x?.message ?? ''))].join('\n')
  // Checked first: these two also talk about tokens and access, which the scope test would take for a missing scope.
  if (/OAuth App access restrictions/i.test(text)) return 'org-apps'
  if (/SAML/i.test(text)) return 'sso'
  if (isScopeError(err) || /\bscopes?\b/i.test(text)) return 'scope'
  return null
}

export interface ProjectsFix {
  title: string
  text: string
  /** A terminal command that does it. */
  command?: string
  /** The page on GitHub where it is done. */
  link?: { label: string; url: string }
  /** Label of the button that opens sign-in, when signing in again is part of it. */
  signIn?: string
}

/** What to do about it, for the way this account signed in. `owner` is whose projects were asked for. */
export function projectsFix(block: ProjectsBlock, account: { method: AuthMethod; kind: TokenKind; host: string }, owner?: string): ProjectsFix {
  const web = webBaseFor(account.host)
  const org = owner ?? 'This organization'
  const cli = account.method === 'gh-cli'
  const pat = account.method === 'pat'
  const tokens = { label: 'Open token settings', url: `${web}/settings/tokens` }

  if (block === 'org-apps')
    return {
      title: `${org} limits which apps can read it`,
      text: `It has not approved the app this sign-in went through, so its projects and private repositories are hidden from it. Ask one of its owners to approve the app, or add an account that signs in with a personal access token or the GitHub CLI session.`,
      link: { label: 'Request approval on GitHub', url: `${web}/settings/applications` },
      signIn: 'Add account',
    }

  if (block === 'sso')
    return pat
      ? {
          title: `${org} needs single sign-on`,
          text: `Authorize your token for it: in GitHub’s token settings, choose Configure SSO beside the token, then Authorize beside ${org}.`,
          link: tokens,
        }
      : {
          title: `${org} needs single sign-on`,
          text: cli ? `Run this in a terminal and authorize ${org} when the browser asks, then sign in here again with the GitHub CLI session.` : `Sign in again and authorize ${org} when GitHub asks.`,
          command: cli ? `gh auth refresh -h ${account.host} -s project` : undefined,
          signIn: 'Sign in again',
        }

  if (cli)
    return {
      title: 'Your GitHub CLI session can’t read projects',
      text: 'The GitHub CLI signs in without the project scope. Run this in a terminal and approve it in the browser, then sign in here again with the GitHub CLI session.',
      command: `gh auth refresh -h ${account.host} -s project`,
      signIn: 'Sign in again',
    }
  if (account.kind === 'fine-grained-pat')
    return {
      title: 'Your token can’t read projects',
      text: `A fine-grained token reads an organization’s projects only when that organization is the token’s resource owner and it has Projects read access under Organization permissions.${owner ? ` Make one for ${owner}, or use a classic token with the project scope.` : ''}`,
      link: { label: 'Open token settings', url: `${web}/settings/personal-access-tokens` },
      signIn: 'Add account',
    }
  if (pat)
    return {
      title: 'Your token can’t read projects',
      text: 'Add the project scope to it (read:project is enough to look, not to edit), then reload.',
      link: tokens,
    }
  if (account.kind === 'app-user')
    return {
      title: 'This sign-in can’t read projects',
      text: 'The GitHub App it went through has no Projects permission. Add an account that signs in with a personal access token with the project scope, or with the GitHub CLI session.',
      signIn: 'Add account',
    }
  return {
    title: 'This sign-in can’t read projects',
    text: 'It was made without the project scope. Sign in again and GitHub will ask for it.',
    signIn: 'Sign in again',
  }
}
