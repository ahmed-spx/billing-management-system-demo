# frontend/src/components/property

Property-side receipt controls, extracted from the **Property · Receipts & Merge** page.
Presentational and self-contained (data in via props, events out via callbacks).

| File | What's inside |
|---|---|
| `ReceiptControls.tsx` | `NameOnlyCreate` — the name-only create form for adding a property under a client on the Receipts & Merge page (new clients, which need billing contacts, are created on the Clients page); and `UploadZone` — the drag/drop + file-picker that captures the chosen receipt PDF, rejecting a non-PDF or > 10 MB file with a message before upload (`lib/receiptFile`). |
