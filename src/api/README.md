# src/api

The demo's stand-in for the backend. Screens only use the hooks in `queries.ts`.

| File | Purpose |
|---|---|
| `queries.ts` | All TanStack Query hooks (same names and inputs as the real app). They call `fakeServer.ts` after a short pretend delay, and every change refreshes all cached data. |
| `fakeServer.ts` | One function per real API endpoint: role checks (from the "View as" roles), the admin lock, consulting months / property ranges, rates and overrides, property line Types, validation, exports, and the invoice PDF. Throws `ApiError` with the same status codes and messages as the real API. |
| `storage.ts` | The "database": one JSON object in `localStorage` (`nhc-demo-db`), started from `seed-data.json`. Uploaded PDFs are stored separately (`nhc-demo-file-<id>`). `resetDb()` restores the seed. |
| `seed-data.json` | The fictional starting data. Bump `version` when its shape changes so browsers reload it. |
| `csvExport.ts` | Sage (13 columns) and Stripe (18 columns) CSV builders — same rules as the real app. |
| `invoicePdf.ts` | The NHC-style invoice (multi-page, totals on the last page) + receipt merge, with `pdf-lib`. Also draws sample receipts for the seed data. |
| `errors.ts` | `ApiError` and small helpers (`badRequest`, `forbidden`, `notFound`, `conflict`). |
| `types.ts` | The data shapes the screens use (same as the real app's API contract). |
| `useSelectedPeriod.ts` | Remembers the chosen period per side. |
