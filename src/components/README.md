# frontend/src/components

Reusable React components, grouped by role:

| Folder | What's inside |
|---|---|
| `layout/` | The app frame — top bar, the role band (signed-in user + Sign out, or the dev "View as" switcher), the sidebar nav, page headers, and the sign-in landing page. |
| `ui/` | The design-system kit — Card, Table/DataTable, Button, Modal, Badge/Pill, Banner, TextField, QueryState, etc. Presentational and domain-agnostic. |
| `billing/` | Domain pieces specific to billing — the export modal, the References config editor, the editable glossary editor, and the period picker (with the admin lock toggle). |
| `clients/` | The shared clients manager (both sides) — the client list + `ContactsEditor` (client billing contacts, ≥1) + `PropertyBillingCard` (per-property Sage/Stripe accounting identity). |
| `consulting/` | Shared client-creation forms (New Client / Add Property) and the Reviewer's complete-property-identity row. |
| `property/` | Property-side receipt controls — the name-only create and the drag/drop PDF upload zone. |

Pages compose these; components never fetch data themselves except where noted (they
take data via props and raise events via callbacks).
