import { useCallback, useState } from 'react'
import type { Period, PeriodType } from './types'

const KEY = (type: PeriodType) => `nhc.period.${type}`

function read(type: PeriodType): string | null {
  try {
    return localStorage.getItem(KEY(type))
  } catch {
    return null
  }
}

function write(type: PeriodType, id: string | null) {
  try {
    if (id === null) localStorage.removeItem(KEY(type))
    else localStorage.setItem(KEY(type), id)
  } catch {
    /* private mode / blocked storage — selection just won't persist */
  }
}

/**
 * Remembered period selection per side. The chosen period id is persisted in
 * localStorage so Data Entry and Review share it and it survives reloads. Falls
 * back gracefully when storage is unavailable.
 */
export function useSelectedPeriod(type: PeriodType): [string | null, (id: string) => void] {
  const [id, setId] = useState<string | null>(() => read(type))
  const select = useCallback(
    (next: string) => {
      setId(next)
      write(type, next)
    },
    [type],
  )
  return [id, select]
}

/** First day of the current month, as an ISO yyyy-MM-dd string, for comparison. */
function firstOfThisMonthIso(): string {
  const now = new Date()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  return `${now.getFullYear()}-${m}-01`
}

/**
 * Pick which period to show. Prefers the remembered id; otherwise the newest
 * period that is not in the future (so a stray future month isn't the default);
 * otherwise the newest overall. `periods` is expected newest-first.
 */
export function resolveSelectedPeriod(
  periods: Period[] | undefined,
  storedId: string | null,
): Period | undefined {
  if (!periods || periods.length === 0) return undefined
  const stored = storedId ? periods.find((p) => p.id === storedId) : undefined
  if (stored) return stored
  const cutoff = firstOfThisMonthIso()
  return periods.find((p) => p.periodStart <= cutoff) ?? periods[0]
}
