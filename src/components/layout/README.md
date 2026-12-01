# frontend/src/components/layout

The application frame that wraps every page.

| Component | Purpose |
|---|---|
| `AppShell.tsx` | The outer layout (top bar + role band + sidebar + routed content), rendered as the router's layout route. A user with no role gets the "No access yet" page instead. |
| `Sidebar.tsx` | Grouped nav (Consulting / Property). Each item declares the `roles` that may see it; the Review items show the count of lines waiting for review (`useNavCounts`). |
| `PageHeader.tsx` | Standard page title + subtitle + optional KPI tiles. |
| `RoleBand.tsx` | The **"View as"** role switcher and the **Reset demo data** button. |
| `AppBar.tsx` | Brand + the light/dark toggle. |

Nav visibility here is cosmetic; route guards (`routes.tsx`) and the demo's fake server (`api/fakeServer.ts`) enforce
real access.
