import { Navigate } from 'react-router-dom'
import { usePermissions } from '../auth/usePermissions'

/**
 * Landing route — redirects to the first screen the user's permissions allow (spec §7).
 * A user with no role never gets here: AppShell shows the "No access yet" page instead.
 */
export function Home() {
  const perms = usePermissions()

  const target = perms.canConsEntry
    ? '/consulting'
    : perms.canConsReview
      ? '/consulting/review'
      : perms.canPropEntry
        ? '/property/receipts'
        : perms.canPropReview
          ? '/property/review'
          : '/no-access'

  return <Navigate to={target} replace />
}
