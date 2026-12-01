import { useQueryClient } from '@tanstack/react-query'
import { ALL_ROLES, ROLE_LABELS, usePermissionsContext, type Role } from '../../auth/usePermissions'
import { resetDb } from '../../api/storage'
import { Button, Pill } from '../ui'
import { cn } from '../ui/cn'

/**
 * Below the AppBar. In the real app this shows the signed-in Microsoft account. The demo
 * has no sign-in, so it shows a "View as" switcher instead: click a role to turn it on
 * or off and the whole app (and the demo's fake server) follows. There's also a button
 * to throw away your changes and go back to the starting demo data.
 */
export function RoleBand() {
  const { permissions, setRoles } = usePermissionsContext()
  const queryClient = useQueryClient()

  function toggleRole(role: Role) {
    if (!setRoles) return
    const next = permissions.roles.includes(role)
      ? permissions.roles.filter((r) => r !== role)
      : [...permissions.roles, role]
    setRoles(next)
    queryClient.invalidateQueries() // re-check everything with the new roles
  }

  function resetDemo() {
    if (!window.confirm('Reset the demo? This removes every change you made and restores the starting data.')) return
    resetDb()
    queryClient.invalidateQueries()
  }

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-surface-2 px-4 py-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[0.65rem] font-semibold uppercase tracking-wide text-muted">View as</span>
        {ALL_ROLES.map((role) => {
          const on = permissions.roles.includes(role)
          return (
            <button
              key={role}
              type="button"
              onClick={() => toggleRole(role)}
              className={cn(
                'rounded-full border px-2 py-0.5 text-xs font-medium transition',
                on
                  ? 'border-primary bg-primary-soft text-primary'
                  : 'border-border bg-surface text-muted hover:text-text',
              )}
              title={ROLE_LABELS[role]}
            >
              {role}
            </button>
          )
        })}
      </div>

      <div className="ml-auto flex items-center gap-2 text-muted">
        <span className="text-xs">Signed in:</span>
        <span className="text-sm font-medium text-text">Demo User</span>
        <Pill tone="locked" className="ml-1">
          demo · saved in this browser
        </Pill>
        <Button sm variant="default" onClick={resetDemo} title="Go back to the starting demo data">
          Reset demo data
        </Button>
      </div>
    </div>
  )
}
