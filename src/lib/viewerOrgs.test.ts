import { describe, expect, it } from 'vitest'
import { mergeOrgs, openedOwners, orgOwners } from './viewerOrgs'

const org = (login: string) => ({ login, avatarUrl: `https://avatars.test/${login}` })
const ref = (owner: string, host = 'github.com') => ({ github: { host, owner, repo: 'r' } })

describe('mergeOrgs', () => {
  it('keeps the first mention of each organization, whatever its case', () => {
    expect(mergeOrgs([org('Acme'), org('beta')], [org('acme'), org('Gamma')]).map((o) => o.login)).toEqual(['Acme', 'beta', 'Gamma'])
  })

  it('is empty when nothing answered', () => {
    expect(mergeOrgs([], [])).toEqual([])
  })
})

describe('orgOwners', () => {
  it('lists each organization once and leaves people out', () => {
    const repos = [
      { owner: { login: 'acme', avatar_url: 'a', type: 'Organization' } },
      { owner: { login: 'octocat', avatar_url: 'b', type: 'User' } },
      { owner: { login: 'acme', avatar_url: 'a', type: 'Organization' } },
    ]
    expect(orgOwners(repos)).toEqual([{ login: 'acme', avatarUrl: 'a' }])
  })
})

describe('openedOwners', () => {
  const account = { host: 'github.com', login: 'Octocat' }

  it('names the owners of the repositories open in the app, once each', () => {
    expect(openedOwners([ref('acme'), ref('Acme'), ref('beta')], account)).toEqual(['acme', 'beta'])
  })

  it('leaves out the account itself, other hosts and folders that are not on GitHub', () => {
    expect(openedOwners([ref('octocat'), ref('acme', 'ghe.acme.test'), { github: null }], account)).toEqual([])
  })
})
