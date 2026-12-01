/**
 * Display formatting for numbers the API already computed. This is presentation
 * only — the frontend never performs billing math (spec §11).
 */

const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

/** Format a dollar amount, e.g. 1200 → "$1,200.00". */
export function money(amount: number): string {
  return usd.format(amount)
}

/** Format hours, trimming to at most one decimal, e.g. 2.5 → "2.5h". */
export function hours(value: number): string {
  return `${Number.isInteger(value) ? value : value.toFixed(1)}h`
}

/** Short date for tables, e.g. "2026-10-02" → "Oct 2". */
export function shortDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

/** Today's date as an ISO yyyy-mm-dd string (for prefilled entry dates). */
export function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

/** Add days to an ISO yyyy-MM-dd date (timezone-safe). */
export function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

/** Whole days from ISO date `a` to ISO date `b` (b − a). */
export function daysBetweenIso(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)
}
