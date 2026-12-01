/**
 * Dev-only bridge for the "View as" role switcher.
 *
 * The RoleBand's override lives in React state, but `apiFetch` (a plain function,
 * not a hook) needs the active roles to send as the `X-Dev-Roles` header so the
 * backend's dev auth matches what the UI is previewing. We mirror the override to
 * localStorage; `PermissionsProvider` writes it, `apiFetch` reads it. No effect in
 * production — real builds use the Entra bearer token instead.
 */
const KEY = 'nhc.devRoles'

export function readDevRoles(): string[] | null {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as string[]) : null
  } catch {
    return null
  }
}

export function writeDevRoles(roles: string[] | null): void {
  try {
    if (roles === null) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, JSON.stringify(roles))
  } catch {
    /* localStorage unavailable (private mode, blocked) — ignore. */
  }
}
