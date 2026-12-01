import { Outlet } from 'react-router-dom'
import { AppBar } from './AppBar'
import { RoleBand } from './RoleBand'
import { Sidebar } from './Sidebar'
import { usePermissions } from '../../auth/usePermissions'
import { NoAccess } from '../../pages/NoAccess'

/**
 * Three stacked regions above the content: AppBar, RoleBand, then the
 * Sidebar + scrolling Content column (spec §5). Pages render into <Outlet />.
 * A signed-in user with no role sees the "No access yet" page instead.
 */
export function AppShell() {
  const perms = usePermissions()

  if (perms.roles.length === 0) {
    return (
      <div className="flex min-h-screen flex-col bg-bg">
        <AppBar />
        <RoleBand />
        <main className="flex-1 overflow-y-auto px-6 py-6">
          <NoAccess />
        </main>
      </div>
    )
  }

  return (
    <div className="flex min-h-screen flex-col bg-bg">
      <AppBar />
      <RoleBand />
      <div className="flex flex-1 overflow-hidden">
        <Sidebar />
        <main className="flex-1 overflow-y-auto px-6 py-6">
          <div className="mx-auto max-w-6xl space-y-5">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}
