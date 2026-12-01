# frontend/src/lib

Small, pure helper functions with no React or API dependencies.

| File | Purpose |
|---|---|
| `format.ts` | Display formatting: `money` (currency), `hours`, `shortDate` (ISO → readable), `todayIso`, plus ISO date math `addDaysIso` / `daysBetweenIso` (used for period and invoice dates). |
| `receiptFile.ts` | `checkReceiptFile` — rejects a non-PDF or > 10 MB receipt before it is uploaded (`MAX_RECEIPT_BYTES`). |
| `useTheme.ts` | Light/dark theme hook (reads/writes the document class + localStorage). |

Keep this for genuinely reusable, side-effect-free utilities. Anything that formats the
same value two different ways across screens belongs here so it stays consistent.

`format.ts` is pure and unit-tested (`format.test.ts`); see
[`../../../docs/TESTING.md`](../../../docs/TESTING.md).
