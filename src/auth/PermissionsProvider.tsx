import { useMemo, useState, type ReactNode } from 'react'
import {
  ALL_ROLES,
  PermissionsContext,
  toPermissions,
  type PermissionsContextValue,
  type Role,
} from './usePermissions'
import { readDevRoles, writeDevRoles } from './devRoles'

/**
 * Works out which roles are active. The demo has no sign-in, so the "View as" switcher
 * in the role band picks them (every role is on until you change it). The choice is
 * saved to localStorage so the demo's fake server checks the same roles the screens use.
 */
export function PermissionsProvider({ children }: { children: ReactNode }) {
  const [roles, setRoles] = useState<Role[] | null>(() => readDevRoles() as Role[] | null)

  const value = useMemo<PermissionsContextValue>(
    () => ({
      permissions: toPermissions(roles ?? [...ALL_ROLES]),
      setRoles: (next: Role[]) => {
        setRoles(next)
        writeDevRoles(next)
      },
      source: 'dev',
    }),
    [roles],
  )

  return <PermissionsContext.Provider value={value}>{children}</PermissionsContext.Provider>
}
