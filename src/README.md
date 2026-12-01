# src

The React single-page app — the same screens as the real NHC Billing app, but the
"server" is a set of functions in `api/` that keep their data in the browser.

| Path / file | Purpose |
|---|---|
| `App.tsx` | Wires the permissions provider, TanStack Query, and the router together. |
| `routes.tsx` | URL → screen map, with a per-route `Guard` (role-based redirect). |
| `theme.css` | Tailwind v4 config + NHC design tokens (colors, fonts, light/dark). |
| `api/` | The demo's fake backend (`fakeServer.ts`), its storage (`storage.ts` + `seed-data.json`), CSV/PDF builders, and the hooks the screens use. |
| `auth/` | The role model and the "View as" switcher state. |
| `components/` | `layout/` (app frame), `ui/` (reusable kit), `billing/`, `clients/`, `consulting/`, `property/`. |
| `pages/` | One file per screen. |
| `lib/` | Small helpers (formatting, ISO date math, receipt file checks). |
