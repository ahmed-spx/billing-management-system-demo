# src/auth

The role → permission model. The demo has no sign-in: the **"View as"** switcher in the
role band picks the roles.

| File | Purpose |
|---|---|
| `usePermissions.ts` | The role model: `Role` union, `toPermissions()` (roles → booleans like `canPropEntry`/`canConsReview`), `ROLE_LABELS`, and the `usePermissions()` / `usePermissionsContext()` hooks. |
| `PermissionsProvider.tsx` | Holds the "View as" roles (all roles until you change them). |
| `devRoles.ts` | Saves the "View as" roles to `localStorage`, so the fake server (`api/fakeServer.ts`) checks the same roles the screens show. |
