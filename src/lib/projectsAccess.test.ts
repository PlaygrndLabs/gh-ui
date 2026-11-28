import { describe, expect, it } from 'vitest'
import { projectsBlock, projectsFix } from './projectsAccess'

const cli = { method: 'gh-cli', kind: 'oauth', host: 'github.com' } as const
const device = { method: 'oauth-device', kind: 'oauth', host: 'github.com' } as const
const classic = { method: 'pat', kind: 'classic-pat', host: 'github.com' } as const
const fine = { method: 'pat', kind: 'fine-grained-pat', host: 'github.com' } as const

describe('projectsBlock', () => {
  it('reads a missing scope from GraphQL’s error type or its message', () => {
    expect(projectsBlock({ errors: [{ type: 'INSUFFICIENT_SCOPES', message: 'x' }], message: 'x' })).toBe('scope')
    expect(projectsBlock(new Error("Your token has not been granted the required scopes to execute this query. The 'number' field requires one of the following scopes: ['read:project']"))).toBe('scope')
    expect(projectsBlock(new Error('Resource not accessible by personal access token'))).toBe('scope')
  })

  it('tells an organization that limits apps from a missing scope', () => {
    const message = 'Although you appear to have the correct authorization credentials, the `acme` organization has enabled OAuth App access restrictions, meaning that data access to third-parties is limited.'
    expect(projectsBlock(new Error(message))).toBe('org-apps')
    // The request's own message names the first error only; the rest are in `errors`.
    expect(projectsBlock({ message: 'Request failed', errors: [{ message }] })).toBe('org-apps')
  })

  it('tells single sign-on from a missing scope', () => {
    expect(projectsBlock(new Error('Resource protected by organization SAML enforcement. You must grant your OAuth token access to this organization.'))).toBe('sso')
  })

  it('leaves any other failure alone', () => {
    expect(projectsBlock(new Error('Could not resolve to a ProjectV2 with the number 4.'))).toBeNull()
    expect(projectsBlock(null)).toBeNull()
  })
})

describe('projectsFix', () => {
  it('gives a GitHub CLI session the command that adds the scope, for its host', () => {
    expect(projectsFix('scope', cli)).toMatchObject({ command: 'gh auth refresh -h github.com -s project', signIn: 'Sign in again' })
    expect(projectsFix('scope', { ...cli, host: 'ghe.acme.test' }).command).toBe('gh auth refresh -h ghe.acme.test -s project')
  })

  it('sends a classic token to its settings and a device sign-in back to sign-in', () => {
    const token = projectsFix('scope', classic)
    expect(token.link?.url).toBe('https://github.com/settings/tokens')
    expect(token.signIn).toBeUndefined()
    const again = projectsFix('scope', device)
    expect(again.signIn).toBe('Sign in again')
    expect(again.command).toBeUndefined()
  })

  it('says what a fine-grained token needs for an organization', () => {
    const fix = projectsFix('scope', fine, 'acme')
    expect(fix.text).toContain('resource owner')
    expect(fix.text).toContain('acme')
    expect(fix.link?.url).toBe('https://github.com/settings/personal-access-tokens')
  })

  it('names the organization that limits apps or wants single sign-on', () => {
    expect(projectsFix('org-apps', device, 'acme')).toMatchObject({ title: 'acme limits which apps can read it', signIn: 'Add account' })
    expect(projectsFix('sso', classic, 'acme')).toMatchObject({ title: 'acme needs single sign-on', link: { url: 'https://github.com/settings/tokens' } })
    expect(projectsFix('sso', cli, 'acme').command).toBe('gh auth refresh -h github.com -s project')
    expect(projectsFix('sso', device).title).toBe('This organization needs single sign-on')
  })
})
