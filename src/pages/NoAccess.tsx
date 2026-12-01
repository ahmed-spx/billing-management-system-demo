import { Card, CardBody } from '../components/ui'

/**
 * Shown when every role is switched off. In the real app this is what a signed-in user
 * with no assigned role sees; an administrator gives them roles in the Azure portal.
 * In the demo you just turn roles back on with "View as".
 */
export function NoAccess() {
  return (
    <div className="mx-auto max-w-lg py-10">
      <Card>
        <CardBody className="space-y-4 p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-locked-soft text-2xl text-locked">
            🔒
          </div>
          <h1 className="font-display text-xl font-semibold text-text">No access yet</h1>
          <p className="text-sm text-muted">
            You're signed in, but no role has been assigned to your account. Ask an
            administrator to give you access.
          </p>
          <div className="rounded-lg border border-border bg-surface-2 p-3 text-left text-xs text-muted">
            <p className="font-semibold text-text">For administrators</p>
            <p className="mt-1">
              In the Azure portal open <span className="font-medium">Microsoft Entra ID → Enterprise
              applications → NHC Billing → Users and groups</span>, then assign this user one or more
              roles (Consulting · Data Entry, Consulting · Review, Property · Entry, Property · Review,
              Administrator). They'll see the app after signing in again.
            </p>
          </div>
          <p className="text-xs text-muted">Demo: switch roles back on with "View as" above.</p>
        </CardBody>
      </Card>
    </div>
  )
}
