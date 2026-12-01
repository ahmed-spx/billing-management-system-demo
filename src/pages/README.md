# frontend/src/pages

One file per screen. Pages own their layout + local UI state and pull server data
through the `api/queries` hooks. They enforce nothing — the demo's fake server (`api/fakeServer.ts`) is the gate.

| Page | Screen |
|---|---|
| `Home.tsx` | Landing / role-aware entry point (redirects to the first screen the user's roles allow). |
| `NoAccess.tsx` | **No access yet** — shown to a signed-in user with no role; explains how an admin assigns roles in the Azure portal. |
| `ConsultingEntry.tsx` | **Consulting · Data Entry.** Client → property drill-down, fast draft-line entry (hours, a **rate prefilled with the server default** — a changed rate is flagged as an override — a **GL dropdown**, tax), then one all-or-nothing Submit. Hosts the "New client" and "+ Add property" forms. Read-only when the period is locked. |
| `ConsultingReview.tsx` | **Consulting · Review.** The server's validation report, reviewer completion of missing Sage/Stripe IDs, per-line and period-level approve/edit/delete, rate-override flags, and the Sage/Stripe export (server-generated, repeatable) + Stripe property selection. Read-only (except export) when locked. |
| `ManageClients.tsx` | **Consulting · Clients.** A thin wrapper over the shared `ClientsManager`: client list → the client's billing **contacts** (≥1, one primary) + a per-property accounting card (Sage/Stripe IDs). |
| `PropertyReview.tsx` | **Property · Review.** The mirror of Consulting Review: the server's validation report, reviewer completion of billing IDs, approve/edit/delete per line (property reviewers included), per-line view of the attached PDF, and the property **Sage + Stripe** exports. Read-only (except export) when locked. |
| `PropertyReceipts.tsx` | **Property · Receipts & Merge.** The single property data-entry surface. Drill client → property; add billing lines by **Type** — qty × price types (Labor with a prefilled $55, Down Payments with a typed price) have no PDF; flat types (Lodging/Materials) are one amount with a required PDF (≤ 2 MB in the demo, checked before upload); a live **per-Type totals dashboard**; the Lines list is **sorted by Type**; **Submit for review**; and (Reviewer) a pre-build popup (invoice number, invoice/due dates, shipping) that builds the NHC-style invoice PDF with up to 25 receipts / 50 MB attached. Read-only when locked. |
| `PropertyClients.tsx` | **Property · Clients.** A thin wrapper over the shared `ClientsManager` — now a peer of the consulting page (billing contacts + per-property accounting cards; clicking a property opens its editable card). |
| `IndexReference.tsx` | **Consulting · Reference.** The Consulting GL account table (editable title↔code rows) + AR account + tax type + an **editable glossary**. |
| `PropertyReference.tsx` | **Property · Reference.** The Property GL "Type" table (title↔code rows + billing mode + default unit price + unit word) + Property AR + tax type + an **editable glossary**. |

There is no in-app user/role admin screen: roles are Entra app roles assigned in the Azure
portal. Admins lock/unlock periods from the period picker.

The consulting and property sides are fully separated — pages request only their own
side's clients/properties via `useClients(service)` / `useProperties(clientId, service)`,
and their own References via `useGlCodes(service)` / the per-service `ConfigEditor`.
