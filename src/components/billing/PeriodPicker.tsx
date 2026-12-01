import { useMemo, useState } from 'react'
import { Banner, Button, Modal, Pill, QueryState, TextField } from '../ui'
import { cn } from '../ui/cn'
import {
  useCreatePropertyPeriod,
  useDeletePropertyPeriod,
  useOpenPeriod,
  usePeriods,
  useSetPeriodLock,
  useUpdatePropertyPeriod,
} from '../../api/queries'
import type { Period, PeriodType } from '../../api/types'
import { usePermissions } from '../../auth/usePermissions'
import { addDaysIso, daysBetweenIso as daysBetween, shortDate } from '../../lib/format'

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

/** Earliest date a period may start — mirrors the server's PeriodFactory.MinPeriodStart. */
const MIN_YEAR = 2026
const MIN_MONTH = 6 // June
const MIN_DATE = '2026-06-01'
/** Default property net term (due = invoice + 15). */
const PROPERTY_NET_DAYS = 15

function todayIso(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

interface PeriodPickerProps {
  type: PeriodType
  /** The id the page currently has selected (null → default to the latest). */
  selectedPeriodId: string | null
  onSelect: (periodId: string) => void
}

/**
 * Billing-period picker, reused on every side page via `type`.
 *
 * - Consulting opens calendar months (net-30).
 * - Property creates fully custom date ranges (From → To) with an invoice date and due
 *   date that default to To and To + 15. Ranges may overlap and cross months. An empty,
 *   unlocked range can be edited or deleted by a property reviewer or admin.
 * - An admin can Lock / Unlock the selected period. A lock stops entry and review users
 *   from changing its lines; export still works.
 *
 * The list shows the latest dates first. The server is the real gate for every action.
 */
export function PeriodPicker({ type, selectedPeriodId, onSelect }: PeriodPickerProps) {
  const perms = usePermissions()
  const periods = usePeriods(type)
  const setLock = useSetPeriodLock(type)
  const isProperty = type === 'property'

  const [open, setOpen] = useState(false)
  const [lockError, setLockError] = useState<string | null>(null)

  const list = periods.data ?? []
  // Fall back to the latest (the list is latest-first) when nothing is selected.
  const selected: Period | undefined = list.find((p) => p.id === selectedPeriodId) ?? list[0]

  async function toggleLock() {
    if (!selected) return
    const locking = !selected.locked
    const ok = window.confirm(
      locking
        ? `Lock ${selected.label}? Data entry and reviewers won't be able to add, edit, delete, submit or approve its lines. Export still works.`
        : `Unlock ${selected.label}?`,
    )
    if (!ok) return
    setLockError(null)
    try {
      await setLock.mutateAsync({ id: selected.id, locked: locking })
    } catch (e) {
      setLockError(e instanceof Error ? e.message : 'Could not change the lock.')
    }
  }

  const net = selected ? daysBetween(selected.invoiceDate, selected.dueDate) : 0

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="default" onClick={() => setOpen(true)}>
          <span className="text-muted">Period:</span>
          <span className="font-medium text-text">{selected?.label ?? (isProperty ? 'Create a period' : '—')}</span>
          <span className="text-muted">▾</span>
        </Button>
        {selected?.locked ? <Pill tone="locked">🔒 Locked</Pill> : null}
        {selected ? (
          <span className="text-xs text-muted">
            Invoice {shortDate(selected.invoiceDate)} · due {shortDate(selected.dueDate)} (Net {net})
          </span>
        ) : null}
        {perms.isAdmin && selected ? (
          <Button
            sm
            variant={selected.locked ? 'default' : 'danger'}
            disabled={setLock.isPending}
            onClick={() => void toggleLock()}
            title={selected.locked ? 'Allow changes to this period again' : 'Freeze this period for entry and review (export still works)'}
          >
            {setLock.isPending ? 'Saving…' : selected.locked ? 'Unlock period' : 'Lock period'}
          </Button>
        ) : null}
        {lockError ? <span className="text-xs text-danger">{lockError}</span> : null}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Billing period" className="max-w-2xl">
        <div className="space-y-4">
          {isProperty ? (
            <PropertyRangeForm
              onDone={(p) => {
                onSelect(p.id)
                setOpen(false)
              }}
            />
          ) : (
            <ConsultingMonthForm
              onDone={(p) => {
                onSelect(p.id)
                setOpen(false)
              }}
            />
          )}

          <QueryState
            isLoading={periods.isLoading}
            isError={periods.isError}
            error={periods.error}
            onRetry={() => periods.refetch()}
          >
            <div className="max-h-80 overflow-y-auto rounded-lg border border-border">
              {list.length === 0 ? (
                <p className="px-4 py-6 text-sm text-muted">
                  No periods yet — {isProperty ? 'create one above' : 'open one above'}.
                </p>
              ) : (
                list.map((p) => (
                  <PeriodRow
                    key={p.id}
                    period={p}
                    active={p.id === selected?.id}
                    canManage={isProperty && perms.canPropReview}
                    onPick={() => {
                      onSelect(p.id)
                      setOpen(false)
                    }}
                    onChanged={(updated) => onSelect(updated.id)}
                  />
                ))
              )}
            </div>
          </QueryState>
        </div>
      </Modal>
    </>
  )
}

/** One row in the period list; property rows can be edited/deleted while empty and unlocked. */
function PeriodRow({
  period,
  active,
  canManage,
  onPick,
  onChanged,
}: {
  period: Period
  active: boolean
  canManage: boolean
  onPick: () => void
  onChanged: (p: Period) => void
}) {
  const del = useDeletePropertyPeriod()
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Mirrors the server: only an empty, unlocked property period can be changed or deleted.
  const blockedReason = period.locked
    ? 'Locked — unlock it first'
    : period.lineCount > 0
      ? `Has ${period.lineCount} line${period.lineCount === 1 ? '' : 's'} — remove them first`
      : null

  async function remove() {
    if (!window.confirm(`Delete the empty period ${period.label}?`)) return
    setError(null)
    try {
      await del.mutateAsync(period.id)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not delete the period.')
    }
  }

  return (
    <div
      className={cn(
        'group border-b border-border last:border-b-0 hover:bg-surface-2/60',
        active && 'bg-primary-soft/60',
      )}
    >
      <div className="flex items-center gap-3 px-4 py-2.5">
        <button type="button" onClick={onPick} className="min-w-0 flex-1 text-left">
          <span className="block truncate font-medium text-text group-hover:text-primary">{period.label}</span>
          <span className="block font-mono text-xs text-muted">
            {period.lineCount} line{period.lineCount === 1 ? '' : 's'} · {period.state} · due {shortDate(period.dueDate)}
          </span>
        </button>
        {period.locked ? <Pill tone="locked">🔒 {period.lockedBy ? `by ${period.lockedBy}` : 'Locked'}</Pill> : null}
        {canManage ? (
          // Revealed on hover/keyboard focus (always shown while the edit form is open), on
          // every row. A period that can't be changed says why instead of hiding the buttons.
          <div
            className={cn(
              'flex items-center gap-2 transition',
              editing ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100',
            )}
          >
            {blockedReason ? <span className="text-xs text-muted">{blockedReason}</span> : null}
            <Button
              sm
              variant="default"
              disabled={Boolean(blockedReason)}
              onClick={() => setEditing((v) => !v)}
            >
              {editing ? 'Close' : 'Edit'}
            </Button>
            <Button
              sm
              variant="danger"
              disabled={Boolean(blockedReason) || del.isPending}
              onClick={() => void remove()}
            >
              Delete
            </Button>
          </div>
        ) : null}
      </div>
      {error ? <p className="px-4 pb-2 text-xs text-danger">{error}</p> : null}
      {editing ? (
        <div className="px-4 pb-3">
          <PropertyRangeForm
            existing={period}
            onDone={(p) => {
              setEditing(false)
              onChanged(p)
            }}
          />
        </div>
      ) : null}
    </div>
  )
}

/** Open (or go to) a consulting calendar month. */
function ConsultingMonthForm({ onDone }: { onDone: (p: Period) => void }) {
  const openPeriod = useOpenPeriod()
  const now = new Date()
  const [year, setYear] = useState(Math.max(MIN_YEAR, now.getFullYear()))
  const [month, setMonth] = useState(
    now.getFullYear() > MIN_YEAR || now.getMonth() + 1 >= MIN_MONTH ? now.getMonth() + 1 : MIN_MONTH,
  )
  const [error, setError] = useState<string | null>(null)

  const years = useMemo(() => {
    const end = Math.max(MIN_YEAR + 4, new Date().getFullYear() + 1)
    return Array.from({ length: end - MIN_YEAR + 1 }, (_, i) => MIN_YEAR + i)
  }, [])
  const tooEarly = year < MIN_YEAR || (year === MIN_YEAR && month < MIN_MONTH)

  async function go() {
    setError(null)
    try {
      onDone(await openPeriod.mutateAsync({ year, month }))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open that period.')
    }
  }

  return (
    <div className="rounded-lg border border-border bg-surface-2 p-3">
      <div className="mb-2 text-[0.65rem] font-semibold uppercase tracking-wide text-muted">Open a month</div>
      {error ? <Banner tone="warn" className="mb-2">{error}</Banner> : null}
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-xs text-muted">
          Month
          <select
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
            className="rounded border border-border bg-surface px-2 py-1 text-sm text-text"
          >
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted">
          Year
          <select
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="rounded border border-border bg-surface px-2 py-1 text-sm text-text"
          >
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
        <Button
          variant="accent"
          disabled={tooEarly || openPeriod.isPending}
          onClick={() => void go()}
          title={tooEarly ? 'Periods start from June 2026.' : undefined}
        >
          {openPeriod.isPending ? 'Opening…' : 'Open / go to'}
        </Button>
      </div>
      {tooEarly ? <p className="mt-2 text-xs text-danger">Periods start from June 2026.</p> : null}
    </div>
  )
}

/**
 * Create (or edit) a property period over a custom date range. The invoice date follows
 * the To date and the due date follows invoice + 15 until the user changes them.
 */
function PropertyRangeForm({ existing, onDone }: { existing?: Period; onDone: (p: Period) => void }) {
  const create = useCreatePropertyPeriod()
  const update = useUpdatePropertyPeriod()
  const start = existing?.periodStart ?? (todayIso() < MIN_DATE ? MIN_DATE : todayIso())
  const end = existing?.periodEnd ?? addDaysIso(start, 14)

  const [from, setFrom] = useState(start)
  const [to, setTo] = useState(end)
  const [invoice, setInvoice] = useState(existing?.invoiceDate ?? end)
  const [due, setDue] = useState(existing?.dueDate ?? addDaysIso(end, PROPERTY_NET_DAYS))
  // Once the user edits a derived date, stop auto-following.
  const [invoiceTouched, setInvoiceTouched] = useState(Boolean(existing))
  const [dueTouched, setDueTouched] = useState(Boolean(existing))
  const [error, setError] = useState<string | null>(null)

  function changeTo(value: string) {
    setTo(value)
    if (!invoiceTouched && value) {
      setInvoice(value)
      if (!dueTouched) setDue(addDaysIso(value, PROPERTY_NET_DAYS))
    }
  }

  function changeInvoice(value: string) {
    setInvoice(value)
    setInvoiceTouched(true)
    if (!dueTouched && value) setDue(addDaysIso(value, PROPERTY_NET_DAYS))
  }

  const problem =
    !from || !to || !invoice || !due
      ? 'Fill in all four dates.'
      : from < MIN_DATE
        ? 'Periods start from June 1, 2026.'
        : to < from
          ? 'The To date must be on or after the From date.'
          : due < invoice
            ? 'The due date must be on or after the invoice date.'
            : null

  const pending = create.isPending || update.isPending

  async function save() {
    if (problem) return
    setError(null)
    const input = { from, to, invoiceDate: invoice, dueDate: due }
    try {
      const p = existing
        ? await update.mutateAsync({ id: existing.id, input })
        : await create.mutateAsync(input)
      onDone(p)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the period.')
    }
  }

  return (
    <div className="rounded-lg border border-border bg-surface-2 p-3">
      <div className="mb-2 text-[0.65rem] font-semibold uppercase tracking-wide text-muted">
        {existing ? 'Change dates' : 'Create a billing period'}
      </div>
      {error ? <Banner tone="warn" className="mb-2">{error}</Banner> : null}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <TextField label="From" type="date" mono min={MIN_DATE} value={from} onChange={(e) => setFrom(e.target.value)} />
        <TextField label="To" type="date" mono min={from || MIN_DATE} value={to} onChange={(e) => changeTo(e.target.value)} />
        <TextField label="Invoice date" type="date" mono value={invoice} onChange={(e) => changeInvoice(e.target.value)} />
        <TextField
          label="Due date"
          type="date"
          mono
          min={invoice}
          value={due}
          onChange={(e) => {
            setDue(e.target.value)
            setDueTouched(true)
          }}
        />
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <p className={cn('text-xs', problem ? 'text-danger' : 'text-muted')}>
          {problem ??
            `Net ${daysBetween(invoice, due)} days. Ranges can cross months and may overlap other periods.`}
        </p>
        <Button variant="accent" disabled={Boolean(problem) || pending} onClick={() => void save()}>
          {pending ? 'Saving…' : existing ? 'Save dates' : 'Create period'}
        </Button>
      </div>
    </div>
  )
}
