# frontend/src/components/billing

Billing-specific domain components (exported via `index.ts`).

| Component | Purpose |
|---|---|
| `ExportPreviewModal.tsx` | Tabbed preview of the CSV (monospace table; negative Sage amounts red, positive Stripe green) and a **Download** button. For the Sage tab a **"Last invoice number used"** input seeds the invoice sequence (numbering runs from that value + 1). Download asks the **server** to generate the file (it re-validates, records the export, and returns the CSV); a validation failure is listed in the modal. Exports can be repeated. Reused by both sides via a `kind` prop. |
| `ConfigEditor.tsx` | The per-service **References** editor used by both Reference pages. Edits the side's AR account + default tax type (PATCH `/api/config`) and its **GL account table** (title↔code rows via `/api/gl-codes`; property rows also carry Billing — "Qty × price" or "Flat amount (PDF)" — an optional default price, and a **unit word** such as "Hours"). Consulting and Property each edit their own set. |
| `GlossaryEditor.tsx` | The per-service **glossary** editor used by both Reference pages. Lists the side's notes and (for entry/review roles) adds/edits/removes term + definition rows via `/api/glossary`. |
| `PeriodPicker.tsx` | The billing-period picker, reused on every side page via a `type` prop. Lists periods latest-first (with line count and 🔒 lock state). Consulting opens a calendar **month**; property **creates a custom From → To range** with an invoice date and due date (defaults: To and +15; may cross months and overlap), and a property reviewer/admin can edit or delete an **empty**, unlocked range. Admins get **Lock / Unlock** next to the picker. The parent owns the selection. |
