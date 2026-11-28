import { useNavigate } from 'react-router-dom'
import { Button } from '@primer/react'
import { LinkExternalIcon, ProjectIcon } from '@primer/octicons-react'
import { useGitHub } from '../lib/github'
import { openExternal } from '../lib/platform'
import { projectsBlock, projectsFix } from '../lib/projectsAccess'
import { Blankslate, CopyButton, ErrorBox } from './Bits'

/**
 * A failure to list or open projects. When it is one you can put right (a missing scope, an organization
 * that limits apps or wants single sign-on) it says how, for the way this account signed in; otherwise the error itself.
 */
export function ProjectsError({ error, owner, title }: { error: unknown; owner?: string; title?: string }) {
  const { account } = useGitHub()
  const navigate = useNavigate()
  const block = projectsBlock(error)
  if (!block) return <ErrorBox error={error} title={title} />
  const fix = projectsFix(block, account, owner)
  return (
    <Blankslate
      icon={<ProjectIcon size={32} />}
      title={fix.title}
      action={
        <div className="access-fix">
          {fix.command && (
            <div className="access-command">
              <code>{fix.command}</code>
              <CopyButton text={fix.command} label="Copy command" />
            </div>
          )}
          {(fix.signIn || fix.link) && (
            <div className="flex-center gap-2" style={{ justifyContent: 'center' }}>
              {fix.signIn && (
                <Button variant="primary" onClick={() => navigate('/login?add=1')}>
                  {fix.signIn}
                </Button>
              )}
              {fix.link && (
                <Button leadingVisual={LinkExternalIcon} onClick={() => openExternal(fix.link!.url)}>
                  {fix.link.label}
                </Button>
              )}
            </div>
          )}
        </div>
      }
    >
      {fix.text}
    </Blankslate>
  )
}
