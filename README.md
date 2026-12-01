# NHC Billing — demo

A self-contained demo of the NHC Billing web app, published to GitHub Pages so anyone
with the link can try it.

**Live:** https://ahmed-spx.github.io/billing-management-system-demo/

## What this is

- The same screens as the real app (consulting entry and review, property receipts and
  review, clients, references), running **entirely in the browser** — no backend, no
  sign-in, nothing to install.
- All data is **fictional** (a cartoon cast, `.example` emails, 555-01xx phone numbers).
- Your changes are **saved in your browser** (localStorage), so they survive a reload.
  **Reset demo data** (top right) puts everything back to the starting data.
- A **"View as"** switcher lets you try each role: consulting entry/review, property
  entry/review, and admin (admins can lock a period).

What works, just like the real app:

- Consulting: monthly periods, rate prefilled per property with flagged overrides, one-shot
  submit, review/approve/edit/delete, validation, and the **Sage and Stripe CSV exports**.
- Property: custom From–To periods (create/edit/delete), Labor / Lodging / Materials /
  Down Payments lines, **PDF receipt upload**, review, exports, and the **invoice PDF**
  (cover sheet + the ticked receipts merged in).
- Admin period lock (export still works while locked).

Demo-only differences: receipts are limited to **2 MB** each (browser storage is small),
the starting receipts show a generated sample PDF, and the letterhead/consultant name are
made up.

## How the "backend" works

There is no server. The files in `src/api/` stand in for it:

| File | What it does |
|---|---|
| `seed-data.json` | The starting data (clients, properties, periods, lines, GL codes, glossary). |
| `storage.ts` | Loads/saves the whole database as one JSON object in `localStorage`; stores each uploaded PDF under its own key. |
| `fakeServer.ts` | One function per API endpoint — role checks, the lock, validation, rates, and every billing rule from the real backend. |
| `csvExport.ts` | Builds the Sage and Stripe CSV files (same columns and formats as the real app). |
| `invoicePdf.ts` | Draws the invoice PDF and merges receipts, using `pdf-lib`. |
| `queries.ts` | The React Query hooks the screens use (same names as the real app). |

## Tech stack

| Tool | Why it's here |
|---|---|
| **React 19** + **TypeScript** | Component UI with static types. |
| **Vite 8** | Dev server + optimized production build. |
| **Tailwind CSS v4** | Styling via utility classes; tokens live in `src/theme.css`. |
| **TanStack Query** | Loading/caching/refetch for the data hooks. |
| **React Router** | URL → screen mapping with per-route role guards. |
| **pdf-lib** | Builds and merges PDFs in the browser. |

## Run locally

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # type-check + production build
npm run preview    # preview the production build
```

## Deploy

Pushing to `main` builds and publishes to GitHub Pages via
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml). One-time setup:
**Settings → Pages → Source → GitHub Actions**.
